-- 279 — Missions Discovery Map: optional, privacy-controlled locations on posts and projects (owner brief 2026-12-14).
-- PROPOSED — not applied. Additive only: new nullable columns, one new table, indexes. Nothing existing changes;
-- every current post/project simply has no chosen location (visibility NULL = not set). Posts that already
-- name a place in public text may appear at about 10 km accuracy (server-side); 'hidden' always means no marker.
--
-- Privacy: geo_lat/geo_lng is the point the member chose; it is NEVER returned by public endpoints. public_lat/
-- public_lng is what the map shows, computed by the server from the visibility (exact / ~1 km / ~10 km / country /
-- hidden). Tables stay API-only (RLS on, client grants revoked in 274/277; the new table revokes its own).
-- Rollback: drop the new columns, indexes and table (no other data depends on them).

begin;

do $$
declare t text;
begin
  foreach t in array array['p2p_mission_posts', 'p2p_mission_projects'] loop
    execute format('alter table public.%I add column if not exists geo_lat double precision', t);
    execute format('alter table public.%I add column if not exists geo_lng double precision', t);
    execute format('alter table public.%I add column if not exists public_lat double precision', t);
    execute format('alter table public.%I add column if not exists public_lng double precision', t);
    execute format('alter table public.%I add column if not exists location_label text', t);
    execute format('alter table public.%I add column if not exists location_visibility text', t);
    execute format('alter table public.%I add column if not exists map_hidden_at timestamptz', t);
    execute format('alter table public.%I add column if not exists map_hidden_by uuid references public.p2p_profiles(id) on delete set null', t);
    execute format('alter table public.%I add column if not exists map_hidden_reason text', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_location_visibility_check');
    execute format('alter table public.%I add constraint %I check (location_visibility is null or location_visibility in (''exact'', ''general'', ''city'', ''country'', ''hidden''))', t, t || '_location_visibility_check');
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_geo_range_check');
    execute format('alter table public.%I add constraint %I check ((geo_lat is null or geo_lat between -90 and 90) and (geo_lng is null or geo_lng between -180 and 180) and (public_lat is null or public_lat between -90 and 90) and (public_lng is null or public_lng between -180 and 180))', t, t || '_geo_range_check');
    -- Viewport (bounding-box) queries on what the public may see.
    execute format('create index if not exists %I on public.%I (public_lat, public_lng) where public_lat is not null and map_hidden_at is null', t || '_public_geo_idx', t);
  end loop;
end $$;

create table if not exists public.p2p_mission_location_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.p2p_mission_posts(id) on delete cascade,
  project_id uuid references public.p2p_mission_projects(id) on delete cascade,
  reporter_id uuid references public.p2p_profiles(id) on delete set null,
  reason text not null check (reason in ('inaccurate', 'sensitive', 'privacy', 'misleading', 'inappropriate', 'fraudulent', 'other')),
  details text,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  handled_by uuid references public.p2p_profiles(id) on delete set null,
  handled_at timestamptz,
  resolution text,
  created_at timestamptz not null default now(),
  check (post_id is not null or project_id is not null)
);
create index if not exists p2p_mission_location_reports_open_idx on public.p2p_mission_location_reports (created_at desc) where status = 'open';

alter table public.p2p_mission_location_reports enable row level security;
revoke all on public.p2p_mission_location_reports from anon, authenticated, public;

commit;
