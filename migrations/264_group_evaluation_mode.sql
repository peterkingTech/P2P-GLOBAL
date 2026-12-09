-- 264 — Evaluation arrangement for private groups (owner brief 2026-12-08 "Study Together group creation").
--
-- Migration 262 gave Families, Churches and Circles their evaluation arrangement. Private groups (p2p_conversations
-- with conversation_type = 'private_group', migration 245) are the fourth kind of learning community — including the
-- groups created from a Learning Plan for Study Together — and get the same choice:
--   'leader' — LEADER-LED: the group's admins (its leaders) evaluate; ordinary members can't.
--   'peer'   — PEER: members may evaluate one another (never themselves; current members only).
--
-- Additive only: one column, default 'leader' (the same default as Families and Churches). Direct messages and other
-- conversation types keep the column at its default and never use it. Existing rows and evaluation history are
-- untouched; a change of arrangement applies to new evaluations only.

alter table public.p2p_conversations add column if not exists evaluation_mode text not null default 'leader';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'p2p_conversations_evaluation_mode_check') then
    alter table public.p2p_conversations add constraint p2p_conversations_evaluation_mode_check check (evaluation_mode in ('leader', 'peer'));
  end if;
end $$;

comment on column public.p2p_conversations.evaluation_mode is 'Private groups only: leader = the group''s admins evaluate; peer = members may evaluate one another (never themselves). Brief 2026-12-08.';
