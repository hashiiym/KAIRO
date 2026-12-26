-- KAIRO Google Calendar Reliable Two-Way Synchronization Schema
-- Non-destructive & idempotent. Safe to run after review.

-- 1. Track optional sync opt-in flag cleanly on tasks
alter table if exists public.tasks
  add column if not exists sync_to_google boolean not null default false;

-- 2. Private OAuth 2.0 Offline Connection State (AES-256-GCM encrypted tokens, service_role ONLY)
create table if not exists public.google_calendar_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  google_email text,
  calendar_id text not null default 'primary',
  encrypted_refresh_token text not null,
  encrypted_access_token text,
  access_token_expires_at timestamptz,
  scope text,
  sync_token text,
  channel_id text,
  channel_resource_id text,
  channel_token text,
  channel_expiration timestamptz,
  status text not null default 'connected'
    check (status in ('connected', 'reconnect_required', 'disconnected', 'error')),
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_calendar_connections enable row level security;
revoke all on table public.google_calendar_connections from public, anon, authenticated;
grant select, insert, update, delete on table public.google_calendar_connections to service_role;

create index if not exists idx_gcal_conn_channel
  on public.google_calendar_connections (channel_id)
  where channel_id is not null;

-- 3. Explicit Two-Way Sync Links (Google Event ID + ETag + Conflict Snapshots)
create table if not exists public.google_calendar_sync_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  calendar_id text not null default 'primary',
  task_id text references public.tasks(id) on delete set null,
  google_event_id text not null,
  google_etag text,
  sync_origin text not null default 'kairo' check (sync_origin in ('kairo', 'google')),
  is_kairo_managed boolean not null default false,
  sync_status text not null default 'synced'
    check (sync_status in ('synced', 'pending_push', 'conflict', 'deleted_remote', 'deleted_local')),
  last_synced_title text,
  last_synced_date date,
  last_synced_start_time text,
  last_synced_end_time text,
  last_synced_notes text,
  kairo_updated_at timestamptz,
  google_updated_at timestamptz,
  conflict_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, calendar_id, google_event_id)
);

alter table public.google_calendar_sync_links enable row level security;
revoke insert, update, delete on table public.google_calendar_sync_links from anon;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_sync_links' and policyname = 'gcal_links_select_own'
  ) then
    create policy gcal_links_select_own on public.google_calendar_sync_links
      for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_sync_links' and policyname = 'gcal_links_insert_own'
  ) then
    create policy gcal_links_insert_own on public.google_calendar_sync_links
      for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_sync_links' and policyname = 'gcal_links_update_own'
  ) then
    create policy gcal_links_update_own on public.google_calendar_sync_links
      for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_sync_links' and policyname = 'gcal_links_delete_own'
  ) then
    create policy gcal_links_delete_own on public.google_calendar_sync_links
      for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create index if not exists idx_gcal_links_user_task
  on public.google_calendar_sync_links (user_id, task_id)
  where task_id is not null;

-- 4. Cloud Cache of Authorized Google Calendar Events (cross-device persistence & incremental sync)
create table if not exists public.google_calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  calendar_id text not null default 'primary',
  google_event_id text not null,
  title text not null,
  event_date date not null,
  start_time text,
  end_time text,
  description text default '',
  location text default '',
  html_link text,
  etag text,
  status text not null default 'confirmed',
  is_kairo_managed boolean not null default false,
  google_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, calendar_id, google_event_id)
);

alter table public.google_calendar_events enable row level security;
revoke insert, update, delete on table public.google_calendar_events from anon;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_events' and policyname = 'gcal_events_select_own'
  ) then
    create policy gcal_events_select_own on public.google_calendar_events
      for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_events' and policyname = 'gcal_events_insert_own'
  ) then
    create policy gcal_events_insert_own on public.google_calendar_events
      for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_events' and policyname = 'gcal_events_update_own'
  ) then
    create policy gcal_events_update_own on public.google_calendar_events
      for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_events' and policyname = 'gcal_events_delete_own'
  ) then
    create policy gcal_events_delete_own on public.google_calendar_events
      for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create index if not exists idx_gcal_events_user_date
  on public.google_calendar_events (user_id, event_date);

-- 5. Persistent Outbox Retry Queue for Failed/Offline Outbound Sync
create table if not exists public.google_calendar_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id text,
  google_event_id text,
  operation text not null check (operation in ('upsert', 'delete')),
  payload jsonb not null default '{}'::jsonb,
  attempt_count integer not null default 0,
  next_retry_at timestamptz not null default now(),
  last_error text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'failed_permanent')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_calendar_outbox enable row level security;
revoke insert, update, delete on table public.google_calendar_outbox from anon;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_outbox' and policyname = 'gcal_outbox_all_own'
  ) then
    create policy gcal_outbox_all_own on public.google_calendar_outbox
      for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
end $$;

create index if not exists idx_gcal_outbox_pending
  on public.google_calendar_outbox (user_id, status, next_retry_at);
