-- APPLIED to production 2026-12-12 (owner: "apply all pending migrations"; guarded apply, all checks PASS, backup P2P-Backups/before-272-274-275-276-2026-12-12T20-08-24-497Z.json).
-- 274 — Missions network (owner brief 2026-12-12 "Missions Network Redesign", parts 2–9, 15, 17, 19 + "Mission
-- profile creation and account linking").
-- runs without a request) — a rolled-back rehearsal on production is the next step once the owner asks for it.
--
-- Audit (2026-12-12, live): p2p_mission_stories 6 (admin-authored), p2p_mission_fields 4, p2p_missions 4 (legacy),
-- p2p_mission_prayer_points 5, p2p_saved_mission_stories 0, p2p_churches 0, p2p_church_members 0, p2p_communities 0,
-- no organisation/ministry account table exists. Storage bucket 'mission-media' (private) exists.
-- Nothing here changes or deletes any of those rows; stories, fields and saved stories keep working as they are.
--
-- Pattern: like 245 (groups), every new table is API-ONLY — RLS on, no client policies, all grants revoked — so every
-- rule (who may see, post, edit, invite, publish, appear on the map) is enforced by the P2P API on the server.
--
--   Mission PROFILE  = who is behind the work: an individual (linked to their own P2P account), a church (linked to an
--                      existing P2P church the person manages, or a new church mission profile awaiting verification),
--                      an organisation / ministry, or another approved mission entity. Never auto-verified.
--   Mission PROJECT  = one initiative; a profile owns many. Has members with roles (owner / admin / contributor /
--                      viewer) and a Mission Journey (append-only, chronological).
--   Mission POST     = a Reel, photo(s) or update (no audio posts — owner 2026-12-12), published by a person under a profile, optionally in a
--                      project. Drafts stay private to their author.
--   COLLECTION       = a curated set of posts (owner + permitted contributors).

begin;

create table if not exists public.p2p_mission_profiles (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('individual', 'church', 'organisation', 'other')),
  owner_user_id uuid references public.p2p_profiles(id) on delete set null,      -- individual profiles
  church_id uuid references public.p2p_churches(id) on delete set null,          -- linked existing P2P church
  name text not null check (length(trim(name)) between 2 and 120),
  description text check (description is null or length(description) <= 2000),
  logo_path text,                                                                -- mission-media bucket
  focus text[] not null default '{}',
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  region text,
  website text,
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  verified_by uuid references public.p2p_profiles(id) on delete set null,
  verified_at timestamptz,
  show_on_map boolean not null default false,                                    -- off until the owner chooses
  created_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint p2p_mission_profiles_identity check (
    (kind = 'individual' and owner_user_id is not null) or (kind <> 'individual'))
);
-- One individual mission profile per person; one mission profile per linked church.
create unique index if not exists p2p_mission_profiles_individual_uq on public.p2p_mission_profiles (owner_user_id) where kind = 'individual' and archived_at is null;
create unique index if not exists p2p_mission_profiles_church_uq on public.p2p_mission_profiles (church_id) where church_id is not null and archived_at is null;

-- Who may act for a church / organisation profile. Creating a profile never grants rights over an existing church:
-- linking to a church needs a link request approved by that church's own admins (or a P2P admin).
create table if not exists public.p2p_mission_profile_managers (
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor')),
  added_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (profile_id, user_id)
);

create table if not exists public.p2p_mission_profile_link_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  church_id uuid not null references public.p2p_churches(id) on delete cascade,
  requested_by uuid references public.p2p_profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  decided_by uuid references public.p2p_profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.p2p_mission_projects (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete restrict,
  title text not null check (length(trim(title)) between 2 and 140),
  description text check (description is null or length(description) <= 4000),
  category text,                                                                 -- lib/missionCategories.ts keys
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  region text,                                                                   -- approximate only, never an address
  visibility text not null default 'private' check (visibility in ('public', 'members', 'private')),
  show_on_map boolean not null default false,
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  created_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.p2p_mission_project_members (
  project_id uuid not null references public.p2p_mission_projects(id) on delete cascade,
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'contributor', 'viewer')),
  status text not null default 'invited' check (status in ('invited', 'active', 'removed', 'declined')),
  can_publish boolean not null default false,
  invited_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists public.p2p_mission_posts (
  id uuid primary key default gen_random_uuid(),
  author_user_id uuid references public.p2p_profiles(id) on delete set null,
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete restrict,
  project_id uuid references public.p2p_mission_projects(id) on delete set null,
  kind text not null check (kind in ('reel', 'photo', 'update')),
  caption text check (caption is null or length(caption) <= 2200),
  category text,
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  place_label text check (place_label is null or length(place_label) <= 80),     -- optional, approximate, chosen by the author
  visibility text not null default 'public' check (visibility in ('public', 'followers', 'project', 'private')),
  status text not null default 'draft' check (status in ('draft', 'pending_review', 'published', 'removed')),
  comments_enabled boolean not null default true,
  music jsonb,                                                                   -- {trackId, title, artist, licenceId} — Gospel music (275), null = original audio only
  original_audio_volume real not null default 1 check (original_audio_volume between 0 and 1),
  music_volume real not null default 0 check (music_volume between 0 and 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references public.p2p_profiles(id) on delete set null
);
create index if not exists p2p_mission_posts_feed_idx on public.p2p_mission_posts (status, visibility, published_at desc);
create index if not exists p2p_mission_posts_profile_idx on public.p2p_mission_posts (profile_id, published_at desc);
create index if not exists p2p_mission_posts_project_idx on public.p2p_mission_posts (project_id, published_at desc);

create table if not exists public.p2p_mission_post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.p2p_mission_posts(id) on delete cascade,
  position int not null default 0,
  media_type text not null check (media_type in ('image', 'video')),
  storage_path text not null,                                                    -- private 'mission-media' bucket, signed links only
  duration_seconds real,
  width int, height int,
  trim_start_seconds real, trim_end_seconds real,
  created_at timestamptz not null default now()
);

create table if not exists public.p2p_mission_follows (
  follower_id uuid not null references public.p2p_profiles(id) on delete cascade,
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, profile_id)
);
-- One saved list for everything in Missions (posts here; existing saved stories stay in p2p_saved_mission_stories).
create table if not exists public.p2p_mission_post_saves (
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  post_id uuid not null references public.p2p_mission_posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
-- Owner 2026-12-12: Missions interactions are only LIKE, COMMENT (comments can be liked) and SHARE — no Pray / Pray
-- With Me / Kingdom School buttons. Likes and comments work on the existing mission stories AND on new posts.
-- One like per person per item; counts are never ranked or used as a leaderboard.
create table if not exists public.p2p_mission_likes (
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  story_id uuid references public.p2p_mission_stories(id) on delete cascade,
  post_id uuid references public.p2p_mission_posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint p2p_mission_likes_one_target check ((story_id is null) <> (post_id is null))
);
create unique index if not exists p2p_mission_likes_story_uq on public.p2p_mission_likes (user_id, story_id) where story_id is not null;
create unique index if not exists p2p_mission_likes_post_uq on public.p2p_mission_likes (user_id, post_id) where post_id is not null;
create table if not exists public.p2p_mission_comments (
  id uuid primary key default gen_random_uuid(),
  story_id uuid references public.p2p_mission_stories(id) on delete cascade,
  post_id uuid references public.p2p_mission_posts(id) on delete cascade,
  user_id uuid references public.p2p_profiles(id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.p2p_profiles(id) on delete set null,
  constraint p2p_mission_comments_one_target check ((story_id is null) <> (post_id is null))
);
create index if not exists p2p_mission_comments_story_idx on public.p2p_mission_comments (story_id, created_at) where story_id is not null;
create index if not exists p2p_mission_comments_post_idx on public.p2p_mission_comments (post_id, created_at) where post_id is not null;
create table if not exists public.p2p_mission_comment_likes (
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  comment_id uuid not null references public.p2p_mission_comments(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, comment_id)
);

create table if not exists public.p2p_mission_collections (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete restrict,
  project_id uuid references public.p2p_mission_projects(id) on delete set null,
  title text not null check (length(trim(title)) between 2 and 140),
  description text,
  visibility text not null default 'private' check (visibility in ('public', 'members', 'private')),
  created_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.p2p_mission_collection_items (
  collection_id uuid not null references public.p2p_mission_collections(id) on delete cascade,
  post_id uuid not null references public.p2p_mission_posts(id) on delete cascade,
  position int not null default 0,
  added_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (collection_id, post_id)
);

-- Mission Journey + record of important project changes. Append-only: the API never updates or deletes rows, so
-- history survives when people join or leave.
create table if not exists public.p2p_mission_project_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.p2p_mission_projects(id) on delete cascade,
  kind text not null check (kind in ('created', 'preparation', 'outreach', 'milestone', 'update', 'post',
                                     'member_invited', 'member_joined', 'member_removed', 'role_changed', 'info_changed', 'status_changed')),
  actor_id uuid references public.p2p_profiles(id) on delete set null,
  post_id uuid references public.p2p_mission_posts(id) on delete set null,
  title text,
  body text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists p2p_mission_project_events_idx on public.p2p_mission_project_events (project_id, occurred_at);
create or replace function public.p2p_mission_project_events_append_only() returns trigger language plpgsql as $$
begin raise exception 'Mission Journey entries cannot be changed or deleted'; end $$;
drop trigger if exists p2p_mission_project_events_no_change on public.p2p_mission_project_events;
create trigger p2p_mission_project_events_no_change before update or delete on public.p2p_mission_project_events
  for each row when (pg_trigger_depth() = 0 and current_setting('p2p.allow_journey_cascade', true) is distinct from 'on')
  execute function public.p2p_mission_project_events_append_only();

-- ── Lock every new table to the API (service role) only ────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['p2p_mission_profiles', 'p2p_mission_profile_managers', 'p2p_mission_profile_link_requests',
    'p2p_mission_projects', 'p2p_mission_project_members', 'p2p_mission_posts', 'p2p_mission_post_media',
    'p2p_mission_follows', 'p2p_mission_post_saves', 'p2p_mission_likes', 'p2p_mission_comments', 'p2p_mission_comment_likes',
    'p2p_mission_collections', 'p2p_mission_collection_items', 'p2p_mission_project_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;

commit;
