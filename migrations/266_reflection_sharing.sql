-- 266 — Reflection sharing for Learning Plan sessions and Kingdom Stories (owner 2026-12-09: "add the sharing choice in
-- Learning Plan sessions and Kingdom Stories"). PREPARED ONLY — apply with the owner's explicit approval.
--
-- Owner rule: reflections are PRIVATE to their writer. Others see one only when the WRITER chooses to share it —
-- the same three choices custom family / church lessons already have (migration 201):
--   private  only the writer (default — no share row)
--   leaders  the leaders of ONE group the writer belongs to
--   group    the members of that group
-- Reflections stay where they are; sharing is a separate, revocable record:
--   • Kingdom Stories reflections are lesson submissions (p2p_submissions with reflection_question_id) — unchanged.
--     Evaluation never reads reflections and never reads this table.
--   • Learning Plan session reflections are personal journal entries (p2p_journal_reflections) — this adds the link
--     to the plan session they answer, so they appear in the Journal like every other reflection.
-- Shared reflections are read ONLY through the API, which checks at read time that the writer is still a member of
-- the group and that the reader is a member (and a leader, for 'leaders'). Stopping sharing ends the row (revoked_at);
-- nothing is deleted.
--
-- Additive only. API-only table (RLS on, no client grants). Rollback: drop p2p_reflection_shares and the two columns.

alter table public.p2p_journal_reflections
  add column if not exists plan_session_id uuid references public.p2p_study_plan_sessions(id) on delete set null,
  add column if not exists plan_id uuid references public.p2p_study_plans(id) on delete set null;
create index if not exists idx_p2p_journal_reflections_plan_session on public.p2p_journal_reflections (user_id, plan_session_id) where plan_session_id is not null;

create table if not exists public.p2p_reflection_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  -- 'submission' = p2p_submissions.id (a Kingdom Stories / lesson reflection), 'journal' = p2p_journal_reflections.id
  source_kind text not null check (source_kind in ('submission', 'journal')),
  source_id uuid not null,
  audience text not null check (audience in ('leaders', 'group')),
  group_type text not null check (group_type in ('family', 'church', 'circle', 'private_group')),
  group_id uuid not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
-- One active share per reflection.
create unique index if not exists uq_p2p_reflection_shares_active on public.p2p_reflection_shares (source_kind, source_id) where revoked_at is null;
create index if not exists idx_p2p_reflection_shares_group on public.p2p_reflection_shares (group_type, group_id, created_at desc) where revoked_at is null;
create index if not exists idx_p2p_reflection_shares_owner on public.p2p_reflection_shares (owner_id) where revoked_at is null;

alter table public.p2p_reflection_shares enable row level security;
revoke all on public.p2p_reflection_shares from anon, authenticated;

comment on table public.p2p_reflection_shares is 'A reflection its WRITER chose to share with one group (leaders or members). Revocable; read only through the API. Owner rule 2026-12-09.';
