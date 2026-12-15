-- APPLIED to production 2026-12-15 (owner approval; guarded apply 8/8 PASS, backup P2P-Backups/before-281-2026-12-15T20-12-26-115Z.json).
-- 281 — Mission Spotlights (owner brief 2026-12-14 "Mission Spotlight Account Creation"). Requires 274 + 277.
--
-- Audit (2026-12-14, code): a Mission Spotlight is NOT a new account system. It is a p2p_mission_profiles row with
-- is_spotlight = true, so posts, media, Reels, projects (many per profile), collections, followers, collaborations,
-- account administrators (invited → accept with their own login, 277) and the append-only activity history are all
-- reused unchanged. No organisation/ministry account table exists outside Missions — organisation accounts ARE
-- mission profiles — and churches stay in p2p_churches (linked by church_id, pastors only, as in 274).
--
-- Additive only. Nothing existing is changed or deleted:
--   • every existing profile keeps is_spotlight = false and management = 'owner_managed' → looks exactly as before;
--   • the kind check is WIDENED (adds 'ministry', 'movement'); every current value stays valid;
--   • the identity check is RELAXED only for Spotlights: an individual Spotlight for someone who is not a P2P member has
--     no owner_user_id (curated, or managed by their approved representative). Every other individual profile still
--     needs its person, as before.
--
--   management       'owner_managed' (an owner manages it with their own login) | 'p2p_curated' (P2P administrators
--                    maintain it; nobody owns it until a claim is approved). Never implies verification.
--   spotlight_status 'draft' (managers only) | 'published' (in Mission Spotlights) | 'hidden' (P2P removed it from view;
--                    only a P2P admin can undo).
--   verification     unchanged (274): verified only through the existing P2P verification process.
--   contact_*        private by default; shown publicly only when contact_public = true.
--
-- New API-ONLY tables (RLS on, all client grants revoked), like 274/277/279:
--   p2p_mission_spotlight_claims  — "this is me / we represent them": evidence, admin review, decision, history.
--   p2p_mission_spotlight_reports — inaccurate / unauthorised / copyright / impersonation reports.

begin;

-- 1. Profile types (widened, never narrowed).
alter table public.p2p_mission_profiles drop constraint if exists p2p_mission_profiles_kind_check;
alter table public.p2p_mission_profiles add constraint p2p_mission_profiles_kind_check
  check (kind in ('individual', 'church', 'organisation', 'other', 'ministry', 'movement'));

-- 2. Spotlight + management columns.
alter table public.p2p_mission_profiles add column if not exists is_spotlight boolean not null default false;
alter table public.p2p_mission_profiles add column if not exists management text not null default 'owner_managed';
alter table public.p2p_mission_profiles drop constraint if exists p2p_mission_profiles_management_check;
alter table public.p2p_mission_profiles add constraint p2p_mission_profiles_management_check
  check (management in ('owner_managed', 'p2p_curated'));
alter table public.p2p_mission_profiles add column if not exists spotlight_status text not null default 'draft';
alter table public.p2p_mission_profiles drop constraint if exists p2p_mission_profiles_spotlight_status_check;
alter table public.p2p_mission_profiles add constraint p2p_mission_profiles_spotlight_status_check
  check (spotlight_status in ('draft', 'published', 'hidden'));
alter table public.p2p_mission_profiles add column if not exists spotlight_published_at timestamptz;
alter table public.p2p_mission_profiles add column if not exists hidden_reason text;
alter table public.p2p_mission_profiles add column if not exists cover_path text;                           -- mission-media bucket
alter table public.p2p_mission_profiles add column if not exists biography text;
alter table public.p2p_mission_profiles add column if not exists vision text;
alter table public.p2p_mission_profiles add column if not exists year_established integer;
alter table public.p2p_mission_profiles add column if not exists social_links jsonb not null default '{}'::jsonb;
alter table public.p2p_mission_profiles add column if not exists areas text[] not null default '{}';
alter table public.p2p_mission_profiles add column if not exists contact_email text;
alter table public.p2p_mission_profiles add column if not exists contact_phone text;
alter table public.p2p_mission_profiles add column if not exists contact_public boolean not null default false;
alter table public.p2p_mission_profiles add column if not exists attribution text;                          -- curated: where the information comes from
alter table public.p2p_mission_profiles drop constraint if exists p2p_mission_profiles_spotlight_lengths;
alter table public.p2p_mission_profiles add constraint p2p_mission_profiles_spotlight_lengths check (
  (biography is null or length(biography) <= 6000) and (vision is null or length(vision) <= 2000)
  and (attribution is null or length(attribution) <= 500) and (hidden_reason is null or length(hidden_reason) <= 300)
  and (year_established is null or year_established between 30 and 2100)
  and (contact_email is null or length(contact_email) <= 200) and (contact_phone is null or length(contact_phone) <= 40));

-- 3. Identity: an ordinary individual mission profile still needs its person (owner_user_id), exactly as in 274. Only an
--    individual SPOTLIGHT may have none: while P2P curates it (the person may not be on P2P), or after P2P approved a
--    claim from the person's authorised representative (e.g. their ministry office) — then that representative manages
--    it through an owner row in p2p_mission_profile_managers, without the profile becoming "their" personal profile.
alter table public.p2p_mission_profiles drop constraint if exists p2p_mission_profiles_identity;
alter table public.p2p_mission_profiles add constraint p2p_mission_profiles_identity check (
  (kind <> 'individual') or (owner_user_id is not null) or is_spotlight);

create index if not exists p2p_mission_profiles_spotlight_idx on public.p2p_mission_profiles (spotlight_status, kind, country_code)
  where is_spotlight and archived_at is null;

-- 4. Claims.
create table if not exists public.p2p_mission_spotlight_claims (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  claimant_user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  on_behalf text not null check (on_behalf in ('self', 'church', 'organisation')),
  church_id uuid references public.p2p_churches(id) on delete set null,          -- when claiming for a P2P church
  relationship text not null check (length(trim(relationship)) between 2 and 200),
  evidence text check (evidence is null or length(evidence) <= 3000),
  contact_email text check (contact_email is null or length(contact_email) <= 200),
  contact_phone text check (contact_phone is null or length(contact_phone) <= 40),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by uuid references public.p2p_profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 1000),
  created_at timestamptz not null default now()
);
-- One open claim per person per Spotlight.
create unique index if not exists p2p_mission_spotlight_claims_open_uq on public.p2p_mission_spotlight_claims (profile_id, claimant_user_id) where status = 'pending';
create index if not exists p2p_mission_spotlight_claims_status_idx on public.p2p_mission_spotlight_claims (status, created_at);

-- 5. Reports.
create table if not exists public.p2p_mission_spotlight_reports (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  reporter_id uuid references public.p2p_profiles(id) on delete set null,
  reason text not null check (reason in ('inaccurate', 'impersonation', 'unauthorised', 'copyright', 'endorsement', 'inappropriate', 'other')),
  details text check (details is null or length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  handled_by uuid references public.p2p_profiles(id) on delete set null,
  handled_at timestamptz,
  resolution text check (resolution is null or length(resolution) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists p2p_mission_spotlight_reports_status_idx on public.p2p_mission_spotlight_reports (status, created_at);

-- 6. API-only (Supabase default privileges grant anon/authenticated ALL on new tables — always revoke).
-- Editorial featuring (owner 2026-12-15): only P2P admins choose which Spotlights are Featured — never automatic,
-- never by popularity. featured_order lets editors order the Featured row.
alter table public.p2p_mission_profiles add column if not exists is_featured boolean not null default false;
alter table public.p2p_mission_profiles add column if not exists featured_at timestamptz;
alter table public.p2p_mission_profiles add column if not exists featured_order integer;

-- Spotlight Mission Journey (owner 2026-12-15): dated milestones of the person's / organisation's mission. Belongs to
-- the Spotlight, so it survives management changes (claims) unchanged. Removed entries are hidden, never deleted.
create table if not exists public.p2p_mission_spotlight_journey (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.p2p_mission_profiles(id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 160),
  body text check (body is null or length(body) <= 4000),
  happened_on date,
  happened_until date,
  place_label text check (place_label is null or length(place_label) <= 120),   -- approximate place only, never an address
  source text check (source is null or length(source) <= 300),                  -- attribution / where this comes from
  photo_path text,                                                              -- mission-media bucket (uploader's folder)
  post_id uuid references public.p2p_mission_posts(id) on delete set null,      -- an existing Mission post, never a copy
  created_by uuid references public.p2p_profiles(id) on delete set null,
  updated_by uuid references public.p2p_profiles(id) on delete set null,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (happened_until is null or happened_on is null or happened_until >= happened_on)
);
create index if not exists p2p_mission_spotlight_journey_profile_idx on public.p2p_mission_spotlight_journey (profile_id, happened_on) where removed_at is null;

do $$
declare t text;
begin
  foreach t in array array['p2p_mission_spotlight_claims', 'p2p_mission_spotlight_reports', 'p2p_mission_spotlight_journey'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;

commit;

-- Rollback (only if nothing has used it yet): drop the two tables; drop the added columns; restore the 274 kind and
-- identity checks. Only safe while no row has kind ministry/movement or a curated individual without an owner.
