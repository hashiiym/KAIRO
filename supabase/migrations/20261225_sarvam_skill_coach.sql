-- KAIRO × Sarvam AI Phase 1 Migration (Review before applying to production)
-- Non-destructive schema for credit ledger, budget protection, and AI action idempotency

-- 1. Global Budget Guard State (protects final reserve atomically)
create table if not exists public.sarvam_budget_state (
  id text primary key default 'global',
  total_allocation numeric(12,4) not null default 1000,
  protected_reserve numeric(12,4) not null default 400,
  development_spent numeric(12,4) not null default 0,
  phase_limit numeric(12,4) not null default 100,
  kill_switch boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.sarvam_budget_state (id, total_allocation, protected_reserve, development_spent, phase_limit, kill_switch)
values ('global', 1000, 400, 0, 100, false)
on conflict (id) do nothing;

alter table public.sarvam_budget_state enable row level security;

-- Authenticated users can read aggregate reserve bounds only via server endpoints or read-only policy;
-- writes are strictly restricted to service role / security-definer RPCs.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sarvam_budget_state' and policyname = 'sarvam_budget_select_auth') then
    create policy sarvam_budget_select_auth on public.sarvam_budget_state
      for select using (auth.role() = 'authenticated');
  end if;
end
$$;

-- 2. Persistent Server-Side Usage Ledger
create table if not exists public.sarvam_usage_ledger (
  id uuid primary key default gen_random_uuid(),
  request_id text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  product text not null check (product in ('chat', 'stt', 'document_ai')),
  model text not null,
  mode text not null check (mode in ('live', 'mock')),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  audio_seconds numeric(10,2) not null default 0,
  document_pages integer not null default 0,
  estimated_credits numeric(10,4) not null default 0,
  confirmed_credits numeric(10,4),
  estimated_inr numeric(12,6) not null default 0,
  confirmed_inr numeric(12,6),
  status text not null check (status in ('reserved', 'completed', 'failed', 'blocked')),
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sarvam_usage_user_created_idx
  on public.sarvam_usage_ledger (user_id, created_at desc);

alter table public.sarvam_usage_ledger enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sarvam_usage_ledger' and policyname = 'sarvam_usage_select_own') then
    create policy sarvam_usage_select_own on public.sarvam_usage_ledger
      for select using (auth.uid() = user_id);
  end if;
end
$$;

-- 3. Validated AI Action Idempotency Registry (prevents duplicate confirmed task/topic writes)
create table if not exists public.ai_action_executions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id text not null,
  action_type text not null check (action_type in ('create_task', 'schedule_topic')),
  target_id text,
  executed_at timestamptz not null default now(),
  constraint ai_action_user_action_unique unique (user_id, action_id)
);

alter table public.ai_action_executions enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ai_action_executions' and policyname = 'ai_actions_select_own') then
    create policy ai_actions_select_own on public.ai_action_executions for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ai_action_executions' and policyname = 'ai_actions_insert_own') then
    create policy ai_actions_insert_own on public.ai_action_executions for insert with check (auth.uid() = user_id);
  end if;
end
$$;

-- 4. Atomic Credit Reservation RPC (safe against concurrent requests & reserve overshoot)
create or replace function public.reserve_sarvam_credits(
  p_request_id text,
  p_user_id uuid,
  p_product text,
  p_model text,
  p_mode text,
  p_estimated_credits numeric,
  p_estimated_inr numeric,
  p_daily_user_limit numeric default 40
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_budget public.sarvam_budget_state%rowtype;
  v_user_daily numeric;
  v_max_spendable numeric;
begin
  if p_user_id is null or coalesce(trim(p_request_id), '') = '' then
    return jsonb_build_object('allowed', false, 'reason', 'invalid_request');
  end if;

  -- Duplicate request check
  if exists (select 1 from public.sarvam_usage_ledger where request_id = p_request_id) then
    return jsonb_build_object('allowed', false, 'reason', 'duplicate_request');
  end if;

  -- Mock mode writes 0-credit trace without touching reserve
  if p_mode = 'mock' then
    insert into public.sarvam_usage_ledger (
      request_id, user_id, product, model, mode,
      estimated_credits, confirmed_credits, estimated_inr, confirmed_inr, status
    ) values (
      p_request_id, p_user_id, p_product, p_model, 'mock',
      0, 0, 0, 0, 'completed'
    );
    select * into v_budget from public.sarvam_budget_state where id = 'global';
    return jsonb_build_object(
      'allowed', true,
      'mode', 'mock',
      'development_spent', coalesce(v_budget.development_spent, 0),
      'remaining_spendable', greatest(0, coalesce(v_budget.total_allocation, 1000) - coalesce(v_budget.protected_reserve, 400) - coalesce(v_budget.development_spent, 0))
    );
  end if;

  select * into v_budget from public.sarvam_budget_state where id = 'global' for update;
  if v_budget.kill_switch then
    return jsonb_build_object('allowed', false, 'reason', 'kill_switch_active');
  end if;

  v_max_spendable := least(
    v_budget.total_allocation - v_budget.protected_reserve,
    coalesce(v_budget.phase_limit, 100)
  );

  if (v_budget.development_spent + p_estimated_credits) > v_max_spendable then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'protected_reserve_reached',
      'development_spent', v_budget.development_spent,
      'max_spendable', v_max_spendable
    );
  end if;

  select coalesce(sum(coalesce(confirmed_credits, estimated_credits)), 0)
  into v_user_daily
  from public.sarvam_usage_ledger
  where user_id = p_user_id
    and mode = 'live'
    and status in ('reserved', 'completed')
    and created_at >= now() - interval '24 hours';

  if (v_user_daily + p_estimated_credits) > p_daily_user_limit then
    return jsonb_build_object('allowed', false, 'reason', 'user_daily_limit_exceeded');
  end if;

  update public.sarvam_budget_state
  set development_spent = development_spent + p_estimated_credits,
      updated_at = now()
  where id = 'global';

  insert into public.sarvam_usage_ledger (
    request_id, user_id, product, model, mode,
    estimated_credits, estimated_inr, status
  ) values (
    p_request_id, p_user_id, p_product, p_model, 'live',
    p_estimated_credits, p_estimated_inr, 'reserved'
  );

  return jsonb_build_object(
    'allowed', true,
    'mode', 'live',
    'development_spent', v_budget.development_spent + p_estimated_credits,
    'remaining_spendable', greatest(0, v_max_spendable - (v_budget.development_spent + p_estimated_credits))
  );
end;
$$;

-- 5. Atomic Finalize / Release RPC after API Execution
create or replace function public.finalize_sarvam_credits(
  p_request_id text,
  p_status text,
  p_input_tokens integer default 0,
  p_output_tokens integer default 0,
  p_confirmed_credits numeric default null,
  p_confirmed_inr numeric default null,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sarvam_usage_ledger%rowtype;
  v_delta numeric;
begin
  select * into v_row from public.sarvam_usage_ledger where request_id = p_request_id for update;
  if not found or v_row.mode = 'mock' then
    return;
  end if;

  if p_status = 'failed' and v_row.status = 'reserved' then
    update public.sarvam_budget_state
    set development_spent = greatest(0, development_spent - v_row.estimated_credits),
        updated_at = now()
    where id = 'global';

    update public.sarvam_usage_ledger
    set status = 'failed',
        confirmed_credits = 0,
        confirmed_inr = 0,
        error_code = p_error_code,
        updated_at = now()
    where request_id = p_request_id;
    return;
  end if;

  v_delta := coalesce(p_confirmed_credits, v_row.estimated_credits) - v_row.estimated_credits;

  update public.sarvam_budget_state
  set development_spent = greatest(0, development_spent + v_delta),
      updated_at = now()
  where id = 'global';

  update public.sarvam_usage_ledger
  set status = p_status,
      input_tokens = coalesce(p_input_tokens, 0),
      output_tokens = coalesce(p_output_tokens, 0),
      confirmed_credits = coalesce(p_confirmed_credits, v_row.estimated_credits),
      confirmed_inr = coalesce(p_confirmed_inr, v_row.estimated_inr),
      error_code = p_error_code,
      updated_at = now()
  where request_id = p_request_id;
end;
$$;
