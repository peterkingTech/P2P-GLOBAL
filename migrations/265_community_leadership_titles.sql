-- 265 — Unified Community Leadership Titles (owner brief 2026-12-09 "Unified Community Leadership Titles and Role
-- Management"). PREPARED ONLY — apply with the owner's explicit approval.
--
-- ONE title system for every learning community: Families, Churches, Circles, private Groups and Communities.
--   • The STANDARD title library lives in code (api-server lib/communityLeadership.ts) — one central list, served to
--     the app by GET /leadership/titles. No table is needed for it, so it can never drift between community types.
--   • p2p_community_custom_titles — titles a community makes for itself (never global). Renamed or RETIRED, never
--     deleted; a retired title stays on the assignments that already use it.
--   • p2p_community_leaders — who holds which title in which community, plus the optional EXTRA permissions given with
--     that responsibility (a fixed, small list the API enforces). A person may hold several titles; several people may
--     hold the same title. Removing a title never removes membership. Rows are ended (removed_at), not deleted.
--
-- TITLES ARE NOT PERMISSIONS. The existing role columns stay exactly as they are and keep deciding ownership and
-- today's authority (Family shepherd / co_shepherd, Church roles, Circle leader, Group admin, Community owner/admin).
-- A title alone grants nothing; only the permissions explicitly listed on an assignment add anything, and only where
-- the API checks them.
--
-- History: the existing append-only audit table p2p_group_events (migration 245) is reused — its target_type is
-- widened to the other community kinds. Nothing is copied or rewritten.
--
-- Additive only: two new tables, one widened check. No existing row changes. API-only tables (RLS on, no client grants).
-- Rollback: drop the two tables; restore the p2p_group_events target_type check to ('group', 'community').

create table if not exists public.p2p_community_custom_titles (
  id uuid primary key default gen_random_uuid(),
  community_type text not null check (community_type in ('family', 'church', 'circle', 'private_group', 'community')),
  community_id uuid not null,
  title text not null check (char_length(title) between 2 and 60),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  retired_at timestamptz,
  retired_by uuid references auth.users(id) on delete set null
);
-- One active title of each name per community (case-insensitive).
create unique index if not exists uq_p2p_community_custom_titles_active
  on public.p2p_community_custom_titles (community_type, community_id, lower(title)) where retired_at is null;
create index if not exists idx_p2p_community_custom_titles_community on public.p2p_community_custom_titles (community_type, community_id);

create table if not exists public.p2p_community_leaders (
  id uuid primary key default gen_random_uuid(),
  community_type text not null check (community_type in ('family', 'church', 'circle', 'private_group', 'community')),
  community_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Exactly one of: a standard library title (its key) or one of this community's custom titles.
  title_key text check (title_key is null or title_key ~ '^[a-z0-9_]{2,60}$'),
  custom_title_id uuid references public.p2p_community_custom_titles(id) on delete restrict,
  -- The title as shown (kept with the assignment, so history reads correctly after a rename).
  title text not null check (char_length(title) between 2 and 60),
  permissions text[] not null default '{}' check (permissions <@ array[
    'members.invite', 'community.edit', 'learning.manage', 'learning.preview', 'evaluation.evaluate', 'leadership.manage'
  ]::text[]),
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete set null,
  constraint p2p_community_leaders_one_title check ((title_key is null) <> (custom_title_id is null))
);
-- The same person never holds the same title twice at once in one community.
create unique index if not exists uq_p2p_community_leaders_active
  on public.p2p_community_leaders (community_type, community_id, user_id, lower(title)) where removed_at is null;
create index if not exists idx_p2p_community_leaders_community on public.p2p_community_leaders (community_type, community_id) where removed_at is null;
create index if not exists idx_p2p_community_leaders_user on public.p2p_community_leaders (user_id) where removed_at is null;

-- History in the existing append-only audit table.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'p2p_group_events_target_type_check'
             and pg_get_constraintdef(oid) not like '%family%') then
    alter table public.p2p_group_events drop constraint p2p_group_events_target_type_check;
    alter table public.p2p_group_events add constraint p2p_group_events_target_type_check
      check (target_type in ('group', 'community', 'family', 'church', 'circle'));
  end if;
end $$;

-- API-only (the service role bypasses RLS; members never read or write these directly).
alter table public.p2p_community_custom_titles enable row level security;
alter table public.p2p_community_leaders enable row level security;
revoke all on public.p2p_community_custom_titles, public.p2p_community_leaders from anon, authenticated;

comment on table public.p2p_community_leaders is 'Leadership titles held in a community (display) + explicitly granted extra permissions. Titles never grant permissions by themselves. Brief 2026-12-09.';
comment on table public.p2p_community_custom_titles is 'A community''s own leadership titles (never global). Retired, never deleted. Brief 2026-12-09.';
