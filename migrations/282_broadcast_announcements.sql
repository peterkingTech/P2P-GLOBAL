-- APPLIED to production 2026-12-15 (owner approval; guarded apply 6/6 PASS, backup P2P-Backups/before-282-2026-12-15T20-32-51-161Z.json).
-- PROPOSED — NOT APPLIED. Needs the owner's explicit approval before it runs on production.
-- 282 — Official P2P announcements & broadcasts with audience targeting (owner brief 2026-12-15).
-- Additive only: four new tables. Delivery reuses what exists — p2p_notifications (+ push dispatcher) for
-- notifications and the Official Mail conversations (p2p_conversations / p2p_messages, migrations 068/076) for
-- P2P Mail. Audiences are CRITERIA (categories + places), resolved on the server at send time; a recipient row per
-- person and broadcast makes delivery idempotent (never two copies) and gives the delivery report. API-only tables.
-- Rollback: drop the four tables (no existing data depends on them).

begin;

create table if not exists public.p2p_broadcasts (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'announcement' check (kind in ('announcement', 'service')),   -- service = necessary notice, can't be switched off
  title text not null check (length(trim(title)) between 3 and 160),
  body text not null default '' check (length(body) <= 20000),
  summary text check (summary is null or length(summary) <= 300),                        -- the notification preview line
  media jsonb not null default '[]'::jsonb,       -- [{type:image|video, path, width, height}] in mission-media (signed on read)
  links jsonb not null default '[]'::jsonb,       -- [{label, url}]
  channels text[] not null default '{notification}' check (channels <@ array['notification', 'mail']::text[] and cardinality(channels) > 0),
  audience jsonb not null default '[]'::jsonb,    -- [{category, scope, value}] criteria — never a list of people
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent', 'cancelled', 'withdrawn')),
  pinned boolean not null default false,
  important boolean not null default false,
  scheduled_at timestamptz,
  expires_at timestamptz,
  created_by uuid references public.p2p_profiles(id) on delete set null,
  published_by uuid references public.p2p_profiles(id) on delete set null,
  published_at timestamptz,
  withdrawn_by uuid references public.p2p_profiles(id) on delete set null,
  withdrawn_at timestamptz,
  withdraw_reason text check (withdraw_reason is null or length(withdraw_reason) <= 300),
  recipient_count integer,                        -- unique people at send time
  audience_snapshot jsonb,                        -- per-segment counts + overlap removed, at send time
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists p2p_broadcasts_due_idx on public.p2p_broadcasts (scheduled_at) where status = 'scheduled';
create index if not exists p2p_broadcasts_list_idx on public.p2p_broadcasts (status, published_at desc);

-- One row per person per broadcast: the dedupe + idempotency guarantee and the delivery report.
create table if not exists public.p2p_broadcast_recipients (
  broadcast_id uuid not null references public.p2p_broadcasts(id) on delete cascade,
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  notification_id uuid,                           -- p2p_notifications.id once created
  mail_message_id uuid,                           -- p2p_messages.id once created
  notification_status text not null default 'pending' check (notification_status in ('pending', 'created', 'skipped', 'failed')),
  mail_status text not null default 'pending' check (mail_status in ('pending', 'created', 'skipped', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  primary key (broadcast_id, user_id)
);
create index if not exists p2p_broadcast_recipients_pending_idx on public.p2p_broadcast_recipients (broadcast_id)
  where notification_status = 'pending' or mail_status = 'pending';

-- Reusable audiences: the criteria, evaluated fresh each time (newly eligible accounts are included automatically).
create table if not exists public.p2p_saved_audiences (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 80),
  criteria jsonb not null default '[]'::jsonb,
  created_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- History: who created, scheduled, published, edited, cancelled, withdrew (append-only; account removal still works).
create table if not exists public.p2p_broadcast_events (
  id bigint generated always as identity primary key,
  broadcast_id uuid not null references public.p2p_broadcasts(id) on delete cascade,
  actor_id uuid references public.p2p_profiles(id) on delete set null,
  action text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create or replace function public.p2p_broadcast_events_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.actor_id is not null and new.actor_id is null and new.broadcast_id = old.broadcast_id
     and new.action = old.action and new.detail is not distinct from old.detail and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'Broadcast history cannot be changed or deleted';
end $$;
drop trigger if exists p2p_broadcast_events_no_change on public.p2p_broadcast_events;
create trigger p2p_broadcast_events_no_change before update or delete on public.p2p_broadcast_events
  for each row execute function public.p2p_broadcast_events_append_only();

do $$
declare t text;
begin
  foreach t in array array['p2p_broadcasts', 'p2p_broadcast_recipients', 'p2p_saved_audiences', 'p2p_broadcast_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;
revoke all on function public.p2p_broadcast_events_append_only() from anon, authenticated, public;

commit;
