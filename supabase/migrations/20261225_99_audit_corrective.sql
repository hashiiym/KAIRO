-- KAIRO × Sarvam AI — Consolidated Non-Destructive Corrective & Hardening Migration
-- FOR REVIEW BEFORE EXECUTION (Do NOT blindly run without verifying live state).
-- Safe to run multiple times (idempotent); preserves all user data and keeps RLS enabled.

-- 1. Resolve live PostgreSQL function overload conflict (PostgREST PGRST203)
-- Drops older 7-arg (Phase 1) and 8-arg (Phase 2) signatures of `finalize_sarvam_credits`,
-- keeping ONLY the canonical 9-arg (Phase 3+) signature.
drop function if exists public.finalize_sarvam_credits(
  text, text, integer, integer, numeric, numeric, text
);
drop function if exists public.finalize_sarvam_credits(
  text, text, integer, integer, numeric, numeric, text, integer
);

-- 2. Enforce principle of least privilege on Credit & Plan RPCs
-- `reserve_sarvam_credits` and `finalize_sarvam_credits` are SECURITY DEFINER server-only RPCs
-- and must never be callable directly by `anon` or `authenticated` browser JWTs.
revoke all on function public.reserve_sarvam_credits(
  text, uuid, text, text, text, numeric, numeric, numeric
) from public, anon, authenticated;
grant execute on function public.reserve_sarvam_credits(
  text, uuid, text, text, text, numeric, numeric, numeric
) to service_role;

revoke all on function public.finalize_sarvam_credits(
  text, text, integer, integer, numeric, numeric, text, integer, numeric
) from public, anon, authenticated;
grant execute on function public.finalize_sarvam_credits(
  text, text, integer, integer, numeric, numeric, text, integer, numeric
) to service_role;

-- Learning plan creation RPC (fixes missing `::date` cast on tasks.date, runs as SECURITY INVOKER)
create or replace function public.create_sarvam_learning_plan(
  p_action_id text,
  p_series jsonb,
  p_tasks jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_series_id uuid;
  v_task jsonb;
  v_inserted_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required to create learning plan.' using errcode = '42501';
  end if;

  if coalesce(trim(p_action_id), '') = '' or jsonb_array_length(coalesce(p_tasks, '[]'::jsonb)) = 0 then
    raise exception 'Action ID and at least one milestone task are required.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_tasks) > 40 then
    raise exception 'Learning plan exceeds bounded 40-session limit per batch.' using errcode = '22023';
  end if;

  insert into public.ai_action_executions (user_id, action_id, action_type, target_id)
  values (v_uid, trim(p_action_id), 'create_learning_plan', coalesce((p_series->>'id'), null));

  v_series_id := coalesce(nullif(p_series->>'id', '')::uuid, gen_random_uuid());

  insert into public.task_series (
    id, user_id, name, description, series_type,
    start_date, end_date, scheduling_config, timezone
  )
  values (
    v_series_id,
    v_uid,
    coalesce(nullif(trim(p_series->>'name'), ''), 'Learning Plan'),
    coalesce(p_series->>'description', ''),
    'sequence',
    (p_series->>'start_date')::date,
    nullif(p_series->>'end_date', '')::date,
    coalesce(p_series->'scheduling_config', '{}'::jsonb),
    coalesce(nullif(trim(p_series->>'timezone'), ''), 'Asia/Kolkata')
  );

  for v_task in select * from jsonb_array_elements(p_tasks)
  loop
    insert into public.tasks (
      id, user_id, title, date, "time", priority, tag,
      notes, reminder, completed, "createdAt",
      series_id, sequence_order, occurrence_key, original_scheduled_at
    )
    values (
      coalesce(nullif(v_task->>'id', ''), gen_random_uuid()::text),
      v_uid,
      coalesce(nullif(trim(v_task->>'title'), ''), 'Study Milestone'),
      nullif(v_task->>'date', '')::date,
      coalesce(nullif(v_task->>'time', ''), '19:00'),
      coalesce(nullif(v_task->>'priority', ''), 'MEDIUM'),
      coalesce(nullif(v_task->>'tag', ''), '#LEARN'),
      coalesce(v_task->>'notes', ''),
      coalesce(nullif(v_task->>'reminder', ''), '15m'),
      false,
      coalesce((v_task->>'createdAt')::bigint, (extract(epoch from now()) * 1000)::bigint + v_inserted_count),
      v_series_id,
      coalesce((v_task->>'sequence_order')::integer, v_inserted_count + 1),
      nullif(v_task->>'occurrence_key', ''),
      coalesce(nullif(v_task->>'original_scheduled_at', ''), (v_task->>'date') || 'T' || coalesce(nullif(v_task->>'time', ''), '19:00'))
    );
    v_inserted_count := v_inserted_count + 1;
  end loop;

  return jsonb_build_object('series_id', v_series_id, 'inserted_count', v_inserted_count);
end
$$;

revoke all on function public.create_sarvam_learning_plan(
  text, jsonb, jsonb
) from public, anon;
grant execute on function public.create_sarvam_learning_plan(
  text, jsonb, jsonb
) to authenticated, service_role;

-- 3. Enforce same-owner consistency on `doc_import_batches.job_id`
create or replace function public.enforce_doc_import_ownership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job_owner uuid;
begin
  if new.job_id is not null then
    select user_id into v_job_owner from public.sarvam_document_jobs where id = new.job_id;
    if v_job_owner is null or v_job_owner <> new.user_id then
      raise exception 'Ownership mismatch on doc_import_batches.job_id (%).', new.job_id
        using errcode = '42501';
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists trg_doc_import_ownership on public.doc_import_batches;
create trigger trg_doc_import_ownership
  before insert or update on public.doc_import_batches
  for each row
  execute function public.enforce_doc_import_ownership();

-- 4. Re-verify global budget bounds non-destructively (never resets development_spent)
update public.sarvam_budget_state
set total_allocation = coalesce(total_allocation, 1000),
    protected_reserve = greatest(coalesce(protected_reserve, 400), 400),
    phase_limit = greatest(coalesce(phase_limit, 600), 600),
    phase_2_limit = coalesce(phase_2_limit, 150),
    phase_3_limit = coalesce(phase_3_limit, 150),
    phase_4_limit = coalesce(phase_4_limit, 100),
    phase_5_limit = coalesce(phase_5_limit, 100),
    updated_at = now()
where id = 'global';
