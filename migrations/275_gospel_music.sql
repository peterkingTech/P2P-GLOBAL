-- APPLIED to production 2026-12-12 (owner: "apply all pending migrations"; guarded apply, all checks PASS, backup P2P-Backups/before-272-274-275-276-2026-12-12T20-08-24-497Z.json).
-- 275 — Gospel Music service records (owner brief 2026-12-12, parts 10–13).
-- No provider is connected and no music is licensed by this migration. Audit 2026-12-12: no music tables exist.
--
-- Only tracks a P2P admin has APPROVED under the P2P Gospel Music Policy can ever reach members; anything else
-- (pending, rejected, restricted, removed, or simply unknown to P2P) is refused by the API, whatever the request.
-- Provider-independent: tracks are keyed by (provider, provider_track_id). We store IDs and metadata P2P needs —
-- never audio files and never signed URLs (The Rights Foundry: "Store track IDs, not URLs"; no caching or storing
-- audio beyond a single in-app sync). Licence records stay linked to the content they were issued for, even if a
-- track later leaves the catalogue. API-ONLY tables (RLS on, no client grants), like 245 and 274.

begin;

create table if not exists public.p2p_music_providers (
  key text primary key,                                         -- e.g. 'rights_foundry'
  name text not null,
  status text not null default 'disabled' check (status in ('disabled', 'evaluation', 'development', 'live')),
  access_status text not null default 'not_requested' check (access_status in ('not_requested', 'requested', 'beta_invited', 'granted', 'suspended')),
  permitted_uses text[] not null default '{}',                  -- confirmed in writing only: 'stream','personal_sync','commercial_sync','portable_sync'
  notes text,
  updated_by uuid references public.p2p_profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.p2p_music_providers (key, name) values ('rights_foundry', 'The Rights Foundry') on conflict (key) do nothing;

create table if not exists public.p2p_music_tracks (
  id uuid primary key default gen_random_uuid(),
  provider text not null references public.p2p_music_providers(key),
  provider_track_id text not null,
  title text not null,
  artist text,
  album text,
  duration_seconds real,
  metadata jsonb not null default '{}'::jsonb,                  -- genres, moods, themes, vocals… as the provider describes them
  p2p_categories text[] not null default '{}',                  -- P2P discovery categories (Worship, Hymns, African Gospel…)
  language text,                                                -- set by the reviewer (provider has no language field)
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected', 'restricted', 'removed')),
  review_note text,
  reviewed_by uuid references public.p2p_profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_track_id)
);
create index if not exists p2p_music_tracks_approved_idx on public.p2p_music_tracks (review_status) where review_status = 'approved';

-- Every review decision, kept (who, what, why).
create table if not exists public.p2p_music_review_log (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.p2p_music_tracks(id) on delete cascade,
  from_status text, to_status text not null,
  note text,
  actor_id uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- One row per licensed use (e.g. one in-app sync for one published post). Never deleted when a track is removed.
create table if not exists public.p2p_music_licences (
  id uuid primary key default gen_random_uuid(),
  provider text not null references public.p2p_music_providers(key),
  track_id uuid not null references public.p2p_music_tracks(id) on delete restrict,
  post_id uuid references public.p2p_mission_posts(id) on delete set null,
  licensed_user_id uuid references public.p2p_profiles(id) on delete set null,
  account_type text not null check (account_type in ('personal', 'church', 'ministry', 'organisation')),
  licence_type text not null check (licence_type in ('stream', 'personal_sync', 'commercial_sync', 'export_sync', 'portable_sync')),
  provider_reference text,                                      -- the provider's id for the licensed use
  credits_charged numeric,
  status text not null default 'requested' check (status in ('requested', 'granted', 'failed', 'revoked')),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.p2p_music_usage_events (
  id bigint generated always as identity primary key,
  provider text not null references public.p2p_music_providers(key),
  kind text not null check (kind in ('search', 'deep_search', 'track_detail', 'preview', 'stream', 'sync', 'export_sync', 'error')),
  user_id uuid references public.p2p_profiles(id) on delete set null,
  track_id uuid references public.p2p_music_tracks(id) on delete set null,
  credits numeric,
  detail jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.p2p_music_artist_submissions (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid references public.p2p_profiles(id) on delete set null,
  artist_name text not null,
  contact_email text,
  track_title text not null,
  genre text, language text,
  artwork_path text, master_info text, composition_info text,
  rights_declaration text not null,
  documents text[] not null default '{}',                       -- private bucket paths
  status text not null default 'submitted' check (status in ('submitted', 'in_review', 'needs_info', 'agreement_pending', 'approved', 'declined', 'withdrawn')),
  reviewer_id uuid references public.p2p_profiles(id) on delete set null,
  reviewer_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.p2p_music_copyright_reports (
  id uuid primary key default gen_random_uuid(),
  track_id uuid references public.p2p_music_tracks(id) on delete set null,
  post_id uuid references public.p2p_mission_posts(id) on delete set null,
  reporter_id uuid references public.p2p_profiles(id) on delete set null,
  kind text not null check (kind in ('copyright', 'removal_request', 'dispute', 'provider_notice')),
  details text not null,
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'rejected')),
  resolution text,
  handled_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

do $$
declare t text;
begin
  foreach t in array array['p2p_music_providers', 'p2p_music_tracks', 'p2p_music_review_log', 'p2p_music_licences',
    'p2p_music_usage_events', 'p2p_music_artist_submissions', 'p2p_music_copyright_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;

commit;
