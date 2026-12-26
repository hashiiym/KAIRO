-- KAIRO Mandatory Authentication & RLS Hardening Migration
-- Non-destructive and idempotent. Safe to run after reviewing live database state.
-- Guarantees `anon` cannot insert/update/delete user records directly via PostgREST
-- and ensures baseline tables (`tasks`, `syllabus`, `classroom`) enforce owner-only RLS.

-- 1. Ensure Row Level Security is enabled on all baseline and additive user tables
alter table if exists public.tasks enable row level security;
alter table if exists public.syllabus enable row level security;
alter table if exists public.classroom enable row level security;
alter table if exists public.module_notes enable row level security;
alter table if exists public.notes enable row level security;
alter table if exists public.habits enable row level security;
alter table if exists public.habit_logs enable row level security;
alter table if exists public.task_series enable row level security;
alter table if exists public.sarvam_document_jobs enable row level security;
alter table if exists public.doc_import_batches enable row level security;
alter table if exists public.skill_learning_profiles enable row level security;
alter table if exists public.skill_quiz_attempts enable row level security;
alter table if exists public.ai_action_executions enable row level security;

-- 2. Revoke anonymous write privileges explicitly across all application tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'tasks',
    'syllabus',
    'classroom',
    'module_notes',
    'notes',
    'habits',
    'habit_logs',
    'task_series',
    'sarvam_document_jobs',
    'doc_import_batches',
    'skill_learning_profiles',
    'skill_quiz_attempts',
    'ai_action_executions',
    'sarvam_budget_state',
    'sarvam_usage_ledger'
  ]
  loop
    if to_regclass('public.' || tbl) is not null then
      execute format('revoke insert, update, delete on table public.%I from anon', tbl);
    end if;
  end loop;
end $$;

-- 3. Ensure baseline owner-scoped RLS policies exist on `tasks`, `syllabus`, `classroom`
--    Uses clean, idempotent CREATE POLICY creation if missing.
do $$
declare
  tbl text;
begin
  foreach tbl in array array['tasks', 'syllabus', 'classroom']
  loop
    if to_regclass('public.' || tbl) is not null then
      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = tbl and cmd = 'SELECT'
      ) then
        execute format(
          'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
          tbl || '_select_own_strict',
          tbl
        );
      end if;

      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = tbl and cmd = 'INSERT'
      ) then
        execute format(
          'create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
          tbl || '_insert_own_strict',
          tbl
        );
      end if;

      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = tbl and cmd = 'UPDATE'
      ) then
        execute format(
          'create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
          tbl || '_update_own_strict',
          tbl
        );
      end if;

      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = tbl and cmd = 'DELETE'
      ) then
        execute format(
          'create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
          tbl || '_delete_own_strict',
          tbl
        );
      end if;
    end if;
  end loop;
end $$;
