-- KAIRO × Sarvam AI Phase 2 Migration (Review before applying to production)
-- Non-destructive additive schema for Document AI jobs, extraction cache, and idempotent Classroom imports

-- 1. Track Phase 2 cumulative planning cap alongside protected 400-credit reserve
alter table public.sarvam_budget_state
  add column if not exists phase_2_limit numeric(12,4) not null default 150;

update public.sarvam_budget_state
set phase_limit = greatest(phase_limit, 250),
    updated_at = now()
where id = 'global';

-- 2. Private Per-User Document Extraction Jobs & Fingerprint Cache
-- Stores ONLY extracted page text, organized curriculum JSON & metadata (never stores raw PDF binaries)
create table if not exists public.sarvam_document_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sarvam_job_id text,
  request_id text,
  fingerprint text not null,
  filename text not null,
  file_size integer not null default 0,
  original_page_count integer not null default 1,
  selected_pages_label text not null default '1',
  processed_page_count integer not null default 0,
  language text not null default 'en-IN',
  output_format text not null default 'json',
  mode text not null default 'mock' check (mode in ('live', 'mock')),
  status text not null check (status in (
    'accepted', 'pending', 'running', 'completed', 'partially_completed', 'failed', 'rejected'
  )),
  warnings jsonb not null default '[]'::jsonb,
  page_texts jsonb not null default '[]'::jsonb,
  organized_curriculum jsonb,
  organization_request_id text,
  import_status text not null default 'pending' check (import_status in ('pending', 'imported', 'cancelled')),
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sarvam_doc_jobs_user_created_idx
  on public.sarvam_document_jobs (user_id, created_at desc);

create unique index if not exists sarvam_doc_jobs_user_fingerprint_completed_idx
  on public.sarvam_document_jobs (user_id, fingerprint)
  where status in ('completed', 'partially_completed');

alter table public.sarvam_document_jobs enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sarvam_document_jobs' and policyname = 'doc_jobs_select_own') then
    create policy doc_jobs_select_own on public.sarvam_document_jobs for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sarvam_document_jobs' and policyname = 'doc_jobs_insert_own') then
    create policy doc_jobs_insert_own on public.sarvam_document_jobs for insert with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sarvam_document_jobs' and policyname = 'doc_jobs_update_own') then
    create policy doc_jobs_update_own on public.sarvam_document_jobs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sarvam_document_jobs' and policyname = 'doc_jobs_delete_own') then
    create policy doc_jobs_delete_own on public.sarvam_document_jobs for delete using (auth.uid() = user_id);
  end if;
end
$$;

-- 3. Idempotent Classroom Document Import Batch Log
create table if not exists public.doc_import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid references public.sarvam_document_jobs(id) on delete set null,
  import_id text not null,
  inserted_count integer not null default 0,
  skipped_duplicates integer not null default 0,
  created_at timestamptz not null default now(),
  constraint doc_import_user_batch_unique unique (user_id, import_id)
);

alter table public.doc_import_batches enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'doc_import_batches' and policyname = 'doc_imports_select_own') then
    create policy doc_imports_select_own on public.doc_import_batches for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'doc_import_batches' and policyname = 'doc_imports_insert_own') then
    create policy doc_imports_insert_own on public.doc_import_batches for insert with check (auth.uid() = user_id);
  end if;
end
$$;

-- 4. Update finalize_sarvam_credits to optionally record document_pages when product = 'document_ai'
create or replace function public.finalize_sarvam_credits(
  p_request_id text,
  p_status text,
  p_input_tokens integer default 0,
  p_output_tokens integer default 0,
  p_confirmed_credits numeric default null,
  p_confirmed_inr numeric default null,
  p_error_code text default null,
  p_document_pages integer default 0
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
      document_pages = greatest(coalesce(p_document_pages, 0), document_pages),
      confirmed_credits = coalesce(p_confirmed_credits, v_row.estimated_credits),
      confirmed_inr = coalesce(p_confirmed_inr, v_row.estimated_inr),
      error_code = p_error_code,
      updated_at = now()
  where request_id = p_request_id;
end;
$$;
