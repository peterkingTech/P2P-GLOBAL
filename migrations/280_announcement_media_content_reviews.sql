-- 280 — Church Announcements media list + P2P Content Review Portal (owner brief 2026-12-14).
-- PROPOSED — not applied. Additive only: one new column on announcements (default empty list) and five new tables.
-- No existing row, permission, lesson, progress or lock is changed. New tables are API-only (RLS on, client grants
-- revoked) — every rule is enforced in the API. Rollback: drop the column and the five tables.

begin;

-- ── Announcements: several photos / videos per announcement (ordered). image_url / video_url keep the first ones. ──
alter table public.p2p_church_announcements
  add column if not exists media jsonb not null default '[]'::jsonb;

-- ── Content Review Portal ──
create table if not exists public.p2p_content_reviews (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  instructions text,
  status text not null default 'draft'
    check (status in ('draft', 'awaiting_review', 'in_review', 'feedback_submitted', 'changes_required', 'reviewed', 'closed', 'expired')),
  expires_at timestamptz,
  created_by uuid references public.p2p_profiles(id) on delete set null,
  closed_at timestamptz,
  closed_by uuid references public.p2p_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- What a package covers: references to existing content, never copies.
create table if not exists public.p2p_content_review_items (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.p2p_content_reviews(id) on delete cascade,
  item_type text not null check (item_type in ('category', 'curriculum', 'module', 'lesson')),
  item_id uuid not null,
  title text,                                   -- title when added (for the record; the live title is shown too)
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (review_id, item_type, item_id)
);

create table if not exists public.p2p_content_reviewers (
  review_id uuid not null references public.p2p_content_reviews(id) on delete cascade,
  user_id uuid not null references public.p2p_profiles(id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'accepted', 'declined', 'revoked', 'completed')),
  invited_by uuid references public.p2p_profiles(id) on delete set null,
  invited_at timestamptz not null default now(),
  invite_expires_at timestamptz,
  responded_at timestamptz,
  first_opened_at timestamptz,
  completed_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.p2p_profiles(id) on delete set null,
  primary key (review_id, user_id)
);
create index if not exists p2p_content_reviewers_user_idx on public.p2p_content_reviewers (user_id, status);

create table if not exists public.p2p_content_review_feedback (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.p2p_content_reviews(id) on delete cascade,
  reviewer_id uuid references public.p2p_profiles(id) on delete set null,
  level text not null check (level in ('category', 'curriculum', 'module', 'lesson', 'section')),
  target_id uuid,                               -- the category / curriculum / module / lesson the feedback is about
  lesson_id uuid,                               -- set for lesson and section feedback
  section_id uuid,                              -- a specific lesson section, when chosen
  quoted_text text,                             -- the passage the reviewer pointed at (kept even if the lesson changes)
  category text not null default 'other' check (category in ('spelling_grammar', 'scripture_accuracy', 'factual_accuracy', 'clarity',
    'missing_information', 'missing_scripture', 'context', 'structure', 'resources', 'improvement', 'other')),
  description text,
  suggestion text,
  comments text,
  content_version int,                          -- p2p_lessons.version when the feedback was written
  content_edited_at timestamptz,                -- p2p_lessons.last_edited_at then
  status text not null default 'open' check (status in ('open', 'addressed', 'not_applied', 'withdrawn')),
  admin_note text,                              -- private to administrators
  addressed_by uuid references public.p2p_profiles(id) on delete set null,
  addressed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists p2p_content_review_feedback_review_idx on public.p2p_content_review_feedback (review_id, created_at desc);

-- History: append-only (who created, included, invited, accepted, opened, submitted, revoked, closed, addressed).
create table if not exists public.p2p_content_review_events (
  id bigint generated always as identity primary key,
  review_id uuid not null references public.p2p_content_reviews(id) on delete cascade,
  actor_id uuid references public.p2p_profiles(id) on delete set null,
  action text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists p2p_content_review_events_review_idx on public.p2p_content_review_events (review_id, created_at);

create or replace function public.p2p_content_review_events_append_only() returns trigger language plpgsql as $$
begin
  -- The one allowed change: an account being removed clears its id from history (on delete set null), so history
  -- never blocks account deletion (lesson of migrations 268/269). Everything else is refused.
  if tg_op = 'UPDATE' and old.actor_id is not null and new.actor_id is null
     and new.review_id = old.review_id and new.action = old.action
     and new.detail is not distinct from old.detail and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'Content review history cannot be changed or deleted';
end $$;
drop trigger if exists p2p_content_review_events_no_change on public.p2p_content_review_events;
create trigger p2p_content_review_events_no_change before update or delete on public.p2p_content_review_events
  for each row execute function public.p2p_content_review_events_append_only();

do $$
declare t text;
begin
  foreach t in array array['p2p_content_reviews', 'p2p_content_review_items', 'p2p_content_reviewers', 'p2p_content_review_feedback', 'p2p_content_review_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;
revoke all on function public.p2p_content_review_events_append_only() from anon, authenticated, public;

commit;
