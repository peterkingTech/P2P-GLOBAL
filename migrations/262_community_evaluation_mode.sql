-- 262 — Evaluation arrangement per learning community (owner brief 2026-12-08 §2).
--
-- A community's leaders choose who evaluates participants' work:
--   'leader' — LEADER-LED: the designated leader(s) evaluate; ordinary peers cannot submit official evaluations.
--   'peer'   — PEER: other authorised members of the same community may also evaluate one another
--              (never themselves; current members only; the leader's review still counts).
--
-- Additive only. No new table: one column on each existing community table. The defaults keep TODAY's behaviour:
--   Families and Churches review group work through their leaders today  → default 'leader'
--   Circles let members vote, with the leader's word final, today        → default 'peer'
-- Existing evaluation records and history are untouched; a change of arrangement applies to new evaluations.
--
-- Engine (migration 240): Family / Church group-assignment evaluations are only queued for peers when the group is
-- in PEER mode (and the engine's own switches are on). In LEADER-LED mode the leader's review is the evaluation.
-- Evaluations already accepted by a peer can still be finished (p2p_eval_can_continue is unchanged), so a change
-- of arrangement never strands work in progress.

alter table public.p2p_families     add column if not exists evaluation_mode text not null default 'leader';
alter table public.p2p_churches     add column if not exists evaluation_mode text not null default 'leader';
alter table public.p2p_peer_circles add column if not exists evaluation_mode text not null default 'peer';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'p2p_families_evaluation_mode_check') then
    alter table public.p2p_families add constraint p2p_families_evaluation_mode_check check (evaluation_mode in ('leader', 'peer'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'p2p_churches_evaluation_mode_check') then
    alter table public.p2p_churches add constraint p2p_churches_evaluation_mode_check check (evaluation_mode in ('leader', 'peer'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'p2p_peer_circles_evaluation_mode_check') then
    alter table public.p2p_peer_circles add constraint p2p_peer_circles_evaluation_mode_check check (evaluation_mode in ('leader', 'peer'));
  end if;
end $$;

comment on column public.p2p_families.evaluation_mode is 'leader = the Shepherd/Co-Shepherds evaluate; peer = other active family members may also evaluate (never themselves). Brief 2026-12-08.';
comment on column public.p2p_churches.evaluation_mode is 'leader = church leadership evaluates; peer = other active members may also evaluate (never themselves). Brief 2026-12-08.';
comment on column public.p2p_peer_circles.evaluation_mode is 'leader = only the circle leader evaluates; peer = members vote, leader''s word final (the original circle rule). Brief 2026-12-08.';

-- The evaluation arrangement of the Family / Church a group assignment belongs to.
create or replace function public.p2p_group_assignment_evaluation_mode(p_assignment uuid) returns text
  language sql stable security definer set search_path = public as $$
  select coalesce(
    (select f.evaluation_mode from p2p_group_assignments a join p2p_families f on f.id = a.family_id where a.id = p_assignment),
    (select c.evaluation_mode from p2p_group_assignments a join p2p_churches c on c.id = a.church_id where a.id = p_assignment),
    'leader');
$$;
revoke execute on function public.p2p_group_assignment_evaluation_mode(uuid) from public, anon, authenticated;

-- Same as migration 240, plus: only PEER-mode groups queue their assignments for peer evaluators.
create or replace function public.p2p_eval_on_group_submission() returns trigger
  language plpgsql security definer set search_path = public as $$
declare s p2p_evaluation_settings := p2p_eval_settings(); v_eval uuid; v_ctx text; r record;
begin
  if not (s.engine_enabled and s.group_assignments_enabled) then return new; end if;
  -- LEADER-LED (brief 2026-12-08 §2): the group's leaders review this work themselves; no peer is invited.
  if p2p_group_assignment_evaluation_mode(new.assignment_id) <> 'peer' then return new; end if;
  perform set_config('p2p.eval_engine', 'on', true);
  -- A resubmission replaces any earlier attempt still waiting for an evaluator.
  for r in select e.id from p2p_lesson_evaluations e join p2p_group_assignment_submissions g on g.id = e.group_submission_id
            where g.assignment_id = new.assignment_id and g.user_id = new.user_id and g.id <> new.id
              and e.engine_state in ('queued', 'invited', 'in_progress') loop
    perform p2p_eval_cancel(r.id, 'resubmitted');
  end loop;
  select case when a.family_id is not null then 'family' else 'church' end into v_ctx from p2p_group_assignments a where a.id = new.assignment_id;
  insert into p2p_lesson_evaluations (resource_kind, resource_id, group_submission_id, context, submitter_id, evaluator_id, status, assigned_at, engine_state, queued_since)
  values ('group_assignment', new.assignment_id, new.id, v_ctx, new.user_id, null, 'pending', now(), 'queued', now())
  on conflict do nothing
  returning id into v_eval;
  if v_eval is not null then
    perform p2p_eval_event(v_eval, null, 'submitted', 'evaluatee', new.user_id, jsonb_build_object('groupSubmissionId', new.id), format('eval:%s:submitted', v_eval));
    perform p2p_eval_advance(v_eval, 'submitted', 'system', null);
  end if;
  return new;
exception when others then
  -- Never block the learner's submission; the group leader can still review it.
  raise warning 'P2P_EVAL: could not queue a group assignment evaluation: %', sqlerrm;
  return new;
end $$;

-- Circles: the circle rule (migration 044 / 196) reads evaluations; the API decides WHO may write one
-- (routes/circles.ts: identity, membership, never oneself, and this circle's evaluation_mode). No change here.
