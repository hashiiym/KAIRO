-- KAIRO Smart Scheduling, Unified Notes Desk & Echo Hardware Integration
-- Non-destructive additive SQL migration with strict user-owned RLS policies

-- 1. Task Series (Recurring Schedules & Sequential Task Plans)
create table if not exists public.task_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text not null default '',
  series_type text not null check (series_type in ('recurring', 'sequence')),
  start_date date not null,
  end_date date,
  scheduling_config jsonb not null default '{}'::jsonb,
  timezone text not null default 'UTC',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists task_series_user_idx
  on public.task_series (user_id, created_at desc);

alter table public.task_series enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'task_series' and policyname = 'task_series_select_own') then
    create policy task_series_select_own on public.task_series for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'task_series' and policyname = 'task_series_insert_own') then
    create policy task_series_insert_own on public.task_series for insert with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'task_series' and policyname = 'task_series_update_own') then
    create policy task_series_update_own on public.task_series for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'task_series' and policyname = 'task_series_delete_own') then
    create policy task_series_delete_own on public.task_series for delete using (auth.uid() = user_id);
  end if;
end
$$;

-- 2. Unified Notes Table (Manual Text Notes, Quick Notes, KAIRO Echo Transcripts)
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  content text not null default '',
  original_transcript text,
  source text not null default 'manual' check (source in ('manual', 'echo')),
  device_id uuid,
  capture_id text,
  language text,
  category text not null default 'GENERAL',
  tags text[] not null default '{}'::text[],
  is_pinned boolean not null default false,
  archived_at timestamptz,
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists notes_user_updated_idx
  on public.notes (user_id, is_pinned desc, updated_at desc);

create unique index if not exists notes_user_capture_unique
  on public.notes (user_id, capture_id)
  where capture_id is not null;

alter table public.notes enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes' and policyname = 'notes_select_own') then
    create policy notes_select_own on public.notes for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes' and policyname = 'notes_insert_own') then
    create policy notes_insert_own on public.notes for insert with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes' and policyname = 'notes_update_own') then
    create policy notes_update_own on public.notes for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes' and policyname = 'notes_delete_own') then
    create policy notes_delete_own on public.notes for delete using (auth.uid() = user_id);
  end if;
end
$$;

-- 3. KAIRO Echo Devices (Safe metadata visible to owner via RLS; NO credential hash exposed here)
create table if not exists public.echo_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null,
  device_identifier text not null,
  is_active boolean not null default true,
  received_count integer not null default 0,
  last_seen_at timestamptz,
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create unique index if not exists echo_devices_user_identifier_unique
  on public.echo_devices (user_id, device_identifier);

alter table public.echo_devices enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'echo_devices' and policyname = 'echo_devices_select_own') then
    create policy echo_devices_select_own on public.echo_devices for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'echo_devices' and policyname = 'echo_devices_update_own') then
    create policy echo_devices_update_own on public.echo_devices for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'echo_devices' and policyname = 'echo_devices_delete_own') then
    create policy echo_devices_delete_own on public.echo_devices for delete using (auth.uid() = user_id);
  end if;
end
$$;

-- Link notes.device_id cleanly to echo_devices (non-destructive)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'notes_device_id_fkey') then
    alter table public.notes
      add constraint notes_device_id_fkey
      foreign key (device_id) references public.echo_devices(id) on delete set null;
  end if;
end
$$;

-- 4. Protected Server-Only Echo Credentials & Idempotent Capture Log
-- RLS enabled with NO client policies: accessible exclusively via server service role.
create table if not exists public.echo_device_credentials (
  device_id uuid primary key references public.echo_devices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  token_prefix text not null,
  credential_hash text not null unique,
  rotated_at timestamptz not null default now()
);

alter table public.echo_device_credentials enable row level security;

create table if not exists public.echo_ingestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.echo_devices(id) on delete cascade,
  capture_id text not null,
  status text not null check (status in ('processing', 'saved', 'failed')),
  note_id uuid references public.notes(id) on delete set null,
  attempts integer not null default 1,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint echo_ingestions_user_capture_unique unique (user_id, capture_id)
);

alter table public.echo_ingestions enable row level security;

-- 5. Non-destructive Extensions to Existing `tasks` Table
alter table public.tasks
  add column if not exists series_id uuid references public.task_series(id) on delete set null,
  add column if not exists sequence_order integer,
  add column if not exists occurrence_key text,
  add column if not exists completed_at timestamptz,
  add column if not exists original_scheduled_at text,
  add column if not exists source_note_id uuid references public.notes(id) on delete set null,
  add column if not exists scheduling_history jsonb not null default '[]'::jsonb;

create index if not exists tasks_series_idx
  on public.tasks (user_id, series_id)
  where series_id is not null;

create unique index if not exists tasks_user_occurrence_unique
  on public.tasks (user_id, occurrence_key)
  where occurrence_key is not null;
