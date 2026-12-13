-- Non-destructive migration for KAIRO Habit Desk (`habits` and `habit_logs`)
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category text not null default 'FOCUS',
  target_per_month integer not null default 25 check (target_per_month >= 1 and target_per_month <= 31),
  sort_order integer not null default 1,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id uuid not null references public.habits(id) on delete cascade,
  completed_date date not null,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'habit_logs_user_habit_date_unique'
  ) then
    alter table public.habit_logs
      add constraint habit_logs_user_habit_date_unique
      unique (user_id, habit_id, completed_date);
  end if;
end
$$;

create index if not exists habits_user_idx on public.habits (user_id, sort_order);
create index if not exists habit_logs_user_date_idx on public.habit_logs (user_id, completed_date);

alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'habits' and policyname = 'habits_select_own'
  ) then
    create policy habits_select_own on public.habits for select using (auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'habits' and policyname = 'habits_insert_own'
  ) then
    create policy habits_insert_own on public.habits for insert with check (auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'habits' and policyname = 'habits_update_own'
  ) then
    create policy habits_update_own on public.habits for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'habits' and policyname = 'habits_delete_own'
  ) then
    create policy habits_delete_own on public.habits for delete using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'habit_logs' and policyname = 'habit_logs_select_own'
  ) then
    create policy habit_logs_select_own on public.habit_logs for select using (auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'habit_logs' and policyname = 'habit_logs_insert_own'
  ) then
    create policy habit_logs_insert_own on public.habit_logs for insert with check (auth.uid() = user_id);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'habit_logs' and policyname = 'habit_logs_delete_own'
  ) then
    create policy habit_logs_delete_own on public.habit_logs for delete using (auth.uid() = user_id);
  end if;
end
$$;
