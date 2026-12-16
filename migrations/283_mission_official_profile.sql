-- APPLIED to production 2026-12-16 (owner approval; guarded apply 5/5 PASS, backup P2P-Backups/before-283-2026-12-16T09-35-04-595Z.json).
-- 283 — The official "P2P Global Missions Team" mission profile, operated from the Admin Centre (owner 2026-12-16).
-- Additive only: one new column (default false) and a partial unique index so at most ONE
-- profile can be official. Every existing profile stays exactly as it is (is_official = false). Nothing is deleted.
--
-- Who operates it is decided by the API (lib/missionsOfficial.ts): super_admin (owner role on the profile) and the
-- admin_content / admin_marketing roles (administrator role) — through the normal Missions screens, so posts,
-- comments, projects and collaborations work exactly as for any other account.
-- Rollback: drop index p2p_mission_profiles_one_official; alter table … drop column is_official.

begin;
alter table public.p2p_mission_profiles add column if not exists is_official boolean not null default false;
create unique index if not exists p2p_mission_profiles_one_official on public.p2p_mission_profiles (is_official)
  where is_official and archived_at is null;
commit;
