-- APPLIED to production 2026-12-12 (owner approved; guarded apply PASS, backup P2P-Backups/before-277-2026-12-12T20-37-05-596Z.json).
-- 277 — Missions: collaborative posts + shared account administration (owner brief 2026-12-12
-- "Collaborative Posts and Shared Account Administration"). Requires 274.
--
-- Additive only; nothing existing is changed or deleted.
--   • Post collaborators (Instagram-style): one post, several accounts. An invited account appears on the post only
--     after someone with authority over it (its owner or an account administrator) accepts. The original publisher
--     stays the primary creator. Removing a collaborator removes only the association, never the post.
--   • Account administrators: p2p_mission_profile_managers gains an invitation status. 'owner' = the account creator
--     (one per account, ownership actions only); 'admin' = Account Administrator (publish/manage content, never
--     delete or transfer the account, never remove the owner — enforced in the API); invited → active → revoked.
--   • Accounts choose whether they can receive collaboration invitations.
--   • Activity history per account (append-only): who published, edited, archived, invited, accepted, revoked.
--   • Posts can be archived (hidden from feeds, kept).
-- API-ONLY tables (RLS on, all client grants revoked), like 274.

begin;

alter table public.p2p_mission_profiles add column if not exists allow_collab_invites boolean not null default true;

alter table public.p2p_mission_profile_managers add column if not exists status text not null default 'active';
alter table public.p2p_mission_profile_managers drop constraint if exists p2p_mission_profile_managers_status_check;
alter table public.p2p_mission_profile_managers add constraint p2p_mission_profile_managers_status_check
  check (status in ('invited', 'active', 'declined', 'revoked'));
alter table public.p2p_mission_profile_managers add column if not exists revoked_at timestamptz;
alter table public.p2p_mission_profile_managers add column if not exists revoked_by uuid references public.p2p_profiles(id) on delete set null;
alter table public.p2p_mission_profile_managers add column if not exists updated_at timestamptz not null default now();
-- Exactly one owner per account.
create unique index if not exists p2p_mission_profile_managers_one_owner on public.p2p_mission_profile_managers (profile_id) where role = 'owner' and status = 'active';

alter table public.p2p_mission_posts drop constraint if exists p2p_mission_posts_status_check;
alter table public.p2p_mission_posts add constraint p2p_mission_posts_status_check
  check (status in ('draft', 'pending_review', 'published', 'archived', 'removed'));
alter table public.p2p_mission_posts add column if not exists edited_by uuid references public.p2p_profiles(id) on delete set null;

create table if not exists public.p2p_mission_post_collaborators (
  post_id uuid not null references public.p2p_mission_posts(id) on delete cascade,
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'accepted', 'declined', 'removed')),
  invited_by uuid references public.p2p_profiles(id) on delete set null,
  invited_at timestamptz not null default now(),
  decided_by uuid references public.p2p_profiles(id) on delete set null,
  decided_at timestamptz,
  removed_by uuid references public.p2p_profiles(id) on delete set null,
  removed_at timestamptz,
  primary key (post_id, profile_id)
);
create index if not exists p2p_mission_post_collaborators_profile_idx on public.p2p_mission_post_collaborators (profile_id, status);

create table if not exists public.p2p_mission_profile_activity (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  actor_id uuid references public.p2p_profiles(id) on delete set null,
  action text not null,          -- post_published, post_edited, post_archived, post_removed, draft_saved, collab_invited,
                                 -- collab_accepted, collab_declined, collab_removed, admin_invited, admin_accepted,
                                 -- admin_declined, admin_revoked, admin_left, profile_updated, project_created …
  post_id uuid references public.p2p_mission_posts(id) on delete set null,
  project_id uuid references public.p2p_mission_projects(id) on delete set null,
  subject_user_id uuid references public.p2p_profiles(id) on delete set null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists p2p_mission_profile_activity_idx on public.p2p_mission_profile_activity (profile_id, created_at desc);
create or replace function public.p2p_mission_profile_activity_append_only() returns trigger language plpgsql as $$
begin raise exception 'Account activity history cannot be changed or deleted'; end $$;
drop trigger if exists p2p_mission_profile_activity_no_change on public.p2p_mission_profile_activity;
create trigger p2p_mission_profile_activity_no_change before update or delete on public.p2p_mission_profile_activity
  for each row when (pg_trigger_depth() = 0) execute function public.p2p_mission_profile_activity_append_only();

do $$
declare t text;
begin
  foreach t in array array['p2p_mission_post_collaborators', 'p2p_mission_profile_activity'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;
revoke all on function public.p2p_mission_profile_activity_append_only() from public, anon, authenticated;

commit;
