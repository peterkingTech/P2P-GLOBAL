-- 278 — Missions: "Turn on post notifications" for an account you follow (owner 2026-12-14, like Instagram).
-- Additive only: one boolean column on the existing follows table, default OFF, so nobody starts receiving
-- notifications they didn't ask for. No data is changed or removed. The table stays API-only (RLS on, client grants
-- revoked in 274); this column inherits that.

begin;

alter table public.p2p_mission_follows
  add column if not exists notify_posts boolean not null default false;

create index if not exists p2p_mission_follows_notify_idx
  on public.p2p_mission_follows (profile_id) where notify_posts;

commit;
