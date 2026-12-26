-- KAIRO Google Calendar Reliable Two-Way Synchronization Schema (Hardened)
-- Non-destructive & idempotent. Safe to run after review.

-- 1. Task columns for two-way Google sync & revision tracking (monotone conflict/retry safety)
alter table if exists public.tasks
  add column if not exists sync_to_google boolean not null default false;
alter table if exists public.tasks
  add column if not exists sync_revision bigint not null default 1;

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

-- 3. Explicit Two-Way Sync Links (Backend-Write-Only: authenticated SELECT only, unique per task & event)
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
    check (sync_status in ('synced', 'pending_push', 'pending_delete', 'conflict', 'deleted_remote', 'deleted_local')),
  sync_revision bigint not null default 1,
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
revoke insert, update, delete on table public.google_calendar_sync_links from public, anon, authenticated;
grant select on table public.google_calendar_sync_links to authenticated;
grant select, insert, update, delete on table public.google_calendar_sync_links to service_role;

create unique index if not exists idx_gcal_links_unique_task
  on public.google_calendar_sync_links (user_id, task_id)
  where task_id is not null;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_sync_links' and policyname = 'gcal_links_select_own'
  ) then
    create policy gcal_links_select_own on public.google_calendar_sync_links
      for select to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

-- 4. Cloud Cache of Authorized Google Calendar Events (Backend-Write-Only: authenticated SELECT only for Realtime)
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
revoke insert, update, delete on table public.google_calendar_events from public, anon, authenticated;
grant select on table public.google_calendar_events to authenticated;
grant select, insert, update, delete on table public.google_calendar_events to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_events' and policyname = 'gcal_events_select_own'
  ) then
    create policy gcal_events_select_own on public.google_calendar_events
      for select to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create index if not exists idx_gcal_events_user_date
  on public.google_calendar_events (user_id, event_date);

-- 5. Persistent Outbox Retry Queue (Backend-Write-Only; unique latest pending item per task)
create table if not exists public.google_calendar_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id text not null,
  google_event_id text,
  calendar_id text not null default 'primary',
  is_kairo_managed boolean not null default false,
  operation text not null check (operation in ('upsert', 'delete')),
  task_revision bigint not null default 1,
  payload jsonb not null default '{}'::jsonb,
  attempt_count integer not null default 0,
  next_retry_at timestamptz not null default now(),
  last_error text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'failed_permanent')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, task_id)
);

alter table public.google_calendar_outbox enable row level security;
revoke insert, update, delete on table public.google_calendar_outbox from public, anon, authenticated;
grant select on table public.google_calendar_outbox to authenticated;
grant select, insert, update, delete on table public.google_calendar_outbox to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'google_calendar_outbox' and policyname = 'gcal_outbox_select_own'
  ) then
    create policy gcal_outbox_select_own on public.google_calendar_outbox
      for select to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create index if not exists idx_gcal_outbox_pending
  on public.google_calendar_outbox (user_id, status, next_retry_at);

-- 6. BEFORE DELETE Trigger on `tasks`: Durably queues outbound Google Calendar deletion BEFORE local FK becomes NULL!
create or replace function public.capture_gcal_task_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link record;
begin
  select * into v_link
  from public.google_calendar_sync_links
  where user_id = old.user_id and task_id = old.id
  limit 1;

  if found and v_link.google_event_id is not null then
    -- Preserve mapping & queue durable deletion in outbox BEFORE task row disappears
    update public.google_calendar_sync_links
    set sync_status = 'pending_delete',
        updated_at = now()
    where id = v_link.id;

    insert into public.google_calendar_outbox (
      user_id, task_id, google_event_id, calendar_id, is_kairo_managed,
      operation, task_revision, payload, status, attempt_count, next_retry_at, updated_at
    )
    values (
      old.user_id, old.id, v_link.google_event_id, v_link.calendar_id, v_link.is_kairo_managed,
      'delete', coalesce(old.sync_revision, 1) + 1,
      jsonb_build_object(
        'google_event_id', v_link.google_event_id,
        'calendar_id', v_link.calendar_id,
        'is_kairo_managed', v_link.is_kairo_managed
      ),
      'pending', 0, now(), now()
    )
    on conflict (user_id, task_id) do update set
      google_event_id = excluded.google_event_id,
      calendar_id = excluded.calendar_id,
      is_kairo_managed = excluded.is_kairo_managed,
      operation = 'delete',
      task_revision = greatest(public.google_calendar_outbox.task_revision + 1, excluded.task_revision),
      payload = excluded.payload,
      status = 'pending',
      attempt_count = 0,
      next_retry_at = now(),
      updated_at = now();
  end if;

  return old;
end
$$;

drop trigger if exists trg_capture_gcal_task_delete on public.tasks;
create trigger trg_capture_gcal_task_delete
  before delete on public.tasks
  for each row
  execute function public.capture_gcal_task_delete();
