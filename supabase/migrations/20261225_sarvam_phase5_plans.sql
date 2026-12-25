-- KAIRO × Sarvam AI Phase 5 Migration (Review before applying to production)
-- Non-destructive additive schema for Personalized Learning Plans,
-- atomic Task Series creation, cross-table ownership integrity & Quiz score integrity.

-- 1. Phase 5 Learning Budget Cap (100 credits; cumulative 600 / 1,000 protecting 400 reserve)
alter table public.sarvam_budget_state
  add column if not exists phase_5_limit numeric(12,4) not null default 100;

update public.sarvam_budget_state
set phase_limit = greatest(phase_limit, 600),
    updated_at = now()
where id = 'global';

-- 2. Extend AI Action Idempotency Types to cover Learning Plans & Rescheduling
alter table public.ai_action_executions
  drop constraint if exists ai_action_executions_action_type_check;

alter table public.ai_action_executions
  add constraint ai_action_executions_action_type_check
  check (
    action_type in (
      'create_task',
      'schedule_topic',
      'create_learning_plan',
      'reschedule_learning_plan'
    )
  );

-- 3. Ownership Consistency Trigger on `tasks.series_id` & `tasks.source_note_id`
-- Foreign keys alone only verify row existence; this enforces same-owner isolation.
create or replace function public.enforce_task_link_ownership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_series_owner uuid;
  v_note_owner uuid;
begin
  if new.series_id is not null then
    select user_id into v_series_owner from public.task_series where id = new.series_id;
    if v_series_owner is null or (new.user_id is not null and v_series_owner <> new.user_id) then
      raise exception 'Ownership mismatch on tasks.series_id (%).', new.series_id
        using errcode = '42501';
    end if;
  end if;

  if new.source_note_id is not null then
    select user_id into v_note_owner from public.notes where id = new.source_note_id;
    if v_note_owner is null or (new.user_id is not null and v_note_owner <> new.user_id) then
      raise exception 'Ownership mismatch on tasks.source_note_id (%).', new.source_note_id
        using errcode = '42501';
    end if;
  end if;

  return new;
end
$$;

drop trigger if exists trg_tasks_ownership_consistency on public.tasks;
create trigger trg_tasks_ownership_consistency
  before insert or update on public.tasks
  for each row
  execute function public.enforce_task_link_ownership();

-- 4. Quiz Attempt Score Integrity Hardening
-- Prevents browser clients from fabricating arbitrary quiz mastery percentages directly.
-- Authenticated quiz results are inserted server-side via `/api/skill-coach` after HMAC answer verification.
alter table public.skill_quiz_attempts
  add column if not exists integrity_verified boolean not null default false;

drop policy if exists quiz_attempts_insert_own on public.skill_quiz_attempts;

-- 5. Atomic Sequential Learning Plan Confirmation RPC
-- Creates `ai_action_executions` idempotency guard, `task_series` header, and child `tasks` in one transaction.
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

  -- Idempotent execution guard (raises 23505 on repeat clicks/retries)
  insert into public.ai_action_executions (user_id, action_id, action_type, target_id)
  values (v_uid, trim(p_action_id), 'create_learning_plan', coalesce((p_series->>'id'), null));

  v_series_id := coalesce(nullif(p_series->>'id', '')::uuid, gen_random_uuid());

  insert into public.task_series (
    id,
    user_id,
    name,
    description,
    series_type,
    start_date,
    end_date,
    scheduling_config,
    timezone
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
      id,
      user_id,
      title,
      date,
      "time",
      priority,
      tag,
      notes,
      reminder,
      completed,
      "createdAt",
      series_id,
      sequence_order,
      occurrence_key,
      original_scheduled_at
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

  return jsonb_build_object(
    'series_id', v_series_id,
    'inserted_count', v_inserted_count
  );
end
$$;
