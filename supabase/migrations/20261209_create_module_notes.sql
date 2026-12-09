-- Non-destructive migration for KAIRO module-wise PDF notes links (`module_notes`)
create table if not exists public.module_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  module_name text not null,
  notes_url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'module_notes_user_subject_module_unique'
  ) then
    alter table public.module_notes
      add constraint module_notes_user_subject_module_unique
      unique (user_id, subject, module_name);
  end if;
end
$$;

create index if not exists module_notes_user_idx
  on public.module_notes (user_id);

alter table public.module_notes enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'module_notes' and policyname = 'module_notes_select_own'
  ) then
    create policy module_notes_select_own
      on public.module_notes for select
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'module_notes' and policyname = 'module_notes_insert_own'
  ) then
    create policy module_notes_insert_own
      on public.module_notes for insert
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'module_notes' and policyname = 'module_notes_update_own'
  ) then
    create policy module_notes_update_own
      on public.module_notes for update
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'module_notes' and policyname = 'module_notes_delete_own'
  ) then
    create policy module_notes_delete_own
      on public.module_notes for delete
      using (auth.uid() = user_id);
  end if;
end
$$;
