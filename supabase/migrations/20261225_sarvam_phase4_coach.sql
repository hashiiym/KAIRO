-- KAIRO × Sarvam AI Phase 4 Migration (Review before applying to production)
-- Non-destructive additive schema for persistent Learning Profiles & Evidence-Based Quiz Attempts

-- 1. Phase 4 Learning Budget Cap (100 credits; cumulative 500 / 1,000 while protecting 400 reserve)
alter table public.sarvam_budget_state
  add column if not exists phase_4_limit numeric(12,4) not null default 100;

update public.sarvam_budget_state
set phase_limit = greatest(phase_limit, 500),
    updated_at = now()
where id = 'global';

-- 2. Persistent User Learning Profile & Identified Weak Concepts
create table if not exists public.skill_learning_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  subject text not null default '',
  level text not null default 'beginner' check (level in ('beginner', 'intermediate', 'advanced')),
  objective text not null default '',
  language text not null default 'en' check (language in ('en', 'ml', 'manglish')),
  daily_minutes integer not null default 45 check (daily_minutes >= 10 and daily_minutes <= 240),
  timezone text not null default 'Asia/Kolkata',
  weak_concepts jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.skill_learning_profiles enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'skill_learning_profiles' and policyname = 'skill_profiles_select_own') then
    create policy skill_profiles_select_own on public.skill_learning_profiles for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'skill_learning_profiles' and policyname = 'skill_profiles_upsert_own') then
    create policy skill_profiles_upsert_own on public.skill_learning_profiles for insert with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'skill_learning_profiles' and policyname = 'skill_profiles_update_own') then
    create policy skill_profiles_update_own on public.skill_learning_profiles for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end
$$;

-- 3. Evidence-Based Practice Quiz & Evaluation History
create table if not exists public.skill_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null default 'General',
  topic text not null default 'Practice Check',
  mode text not null default 'mock' check (mode in ('live', 'mock')),
  score_pct integer not null default 0,
  correct_count integer not null default 0,
  total_questions integer not null default 0,
  weak_concepts text[] not null default '{}'::text[],
  question_results jsonb not null default '[]'::jsonb,
  feedback text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists skill_quiz_attempts_user_created_idx
  on public.skill_quiz_attempts (user_id, created_at desc);

alter table public.skill_quiz_attempts enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'skill_quiz_attempts' and policyname = 'quiz_attempts_select_own') then
    create policy quiz_attempts_select_own on public.skill_quiz_attempts for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'skill_quiz_attempts' and policyname = 'quiz_attempts_insert_own') then
    create policy quiz_attempts_insert_own on public.skill_quiz_attempts for insert with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'skill_quiz_attempts' and policyname = 'quiz_attempts_delete_own') then
    create policy quiz_attempts_delete_own on public.skill_quiz_attempts for delete using (auth.uid() = user_id);
  end if;
end
$$;
