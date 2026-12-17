-- 286: peer evaluation — the person closest ahead is the first choice; Peer Guides and admins evaluate first learners.
--
-- Owner decision 2026-12-17: "make the person closest ahead the first choice (also by location and language too is
-- important, if there are no options, move further too), for the first learners, the peer guide and admin should evaluate."
--
-- Who may evaluate is unchanged: only someone who passed THAT exact lesson (so always someone ahead), plus every safety
-- check in p2p_eval_can_evaluate (never the learner, blocks, minor-contact rules, capacity, availability).
--
-- Ranking (p2p_eval_candidates), highest score first:
--   Closeness  (replaces the old growth-stage bonus of 0.25–1.5): lessons passed by the evaluator minus lessons passed by
--              the learner — up to 3 ahead +10, 4–10 +7, 11–25 +4, 26–60 +2, further +0.5.
--   Language   unchanged: same content language +8, same app language +4.
--   Location   raised: within 50 km +6, same city +5.5, same region +4.5, same country +3, time zone within 3 h +1.5.
--   Workload, missed deadlines, fairness, variety and reciprocity penalties unchanged.
-- If nobody close is free, the next person further ahead is invited (the engine already walks down the list).
--
-- First learners (nobody has passed the lesson yet): bootstrap_roles = peer_guide, super_admin, admin_content,
-- regional_admin. System accounts (is_official_account) are never invited.
--
-- APPLIED to production 2026-12-17 with 284+285 (guarded apply 17/17 PASS; backup P2P-Backups/before-284-285-286-2026-12-17T16-11-21-281Z.json). No rows deleted.

begin;

update public.p2p_evaluation_settings
   set bootstrap_roles = array['peer_guide', 'super_admin', 'admin_content', 'regional_admin']::text[], updated_at = now();

CREATE OR REPLACE FUNCTION public.p2p_eval_candidates(p_eval uuid, p_limit integer DEFAULT 20)
 RETURNS TABLE(user_id uuid, score numeric, basis text, reasons jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  e record; s p2p_evaluation_settings := p2p_eval_settings();
  v_sub record; v_sub_stage int; v_sub_tz numeric; v_has_qualified boolean; v_sub_passed int;
begin
  select * into e from p2p_lesson_evaluations where id = p_eval;
  if e.id is null then return; end if;
  select p.content_language, p.app_language, p.country_code, p.timezone, lower(btrim(p.city)) as city, lower(btrim(p.region)) as region,
         p.latitude, p.longitude into v_sub from p2p_profiles p where p.id = e.submitter_id;
  v_sub_stage := coalesce((select stage from p2p_growth_status where p2p_growth_status.user_id = e.submitter_id), 1);
  v_sub_tz := p2p_eval_tz_offset_hours(v_sub.timezone);
  v_has_qualified := p2p_eval_resource_has_qualified(p_eval);
  -- How far along the learner is: distinct lessons they have passed through independent evaluation (286).
  v_sub_passed := (select count(distinct g.unit_key) from p2p_growth_evidence g where g.user_id = e.submitter_id
                     and g.evidence_type = 'learning.assessment_passed' and g.verification = 'verified' and g.voided_at is null);
  return query
  with pool as (
    select q.user_id as uid, 'passed_this_resource'::text as basis from p2p_eval_qualified_pool(e.resource_kind, e.resource_id) q
    union
    select p.id, 'bootstrap' from p2p_profiles p
     where not v_has_qualified and cardinality(s.bootstrap_roles) > 0 and p.role::text = any (s.bootstrap_roles)
       and not coalesce(p.is_official_account, false)   -- system accounts (P2P Official, …) can't sign in to evaluate
  ), eligible as (
    select distinct on (pool.uid) pool.uid, pool.basis from pool
     where pool.uid is distinct from e.submitter_id
       and not exists (select 1 from p2p_evaluation_assignments x where x.evaluation_id = p_eval and x.evaluator_id = pool.uid)
       and p2p_eval_can_evaluate(pool.uid, p_eval)
     order by pool.uid, pool.basis desc   -- 'passed_this_resource' before 'bootstrap'
  ), scored as (
    select el.uid, el.basis, p.content_language, p.app_language, p.country_code,
           coalesce(ep.capacity, s.default_capacity) as cap,
           coalesce((select count(*) from p2p_evaluation_assignments a where a.evaluator_id = el.uid and a.status in ('invited', 'accepted')), 0)::int as active,
           coalesce((select count(*) from p2p_evaluation_assignments a where a.evaluator_id = el.uid and a.invited_at >= now() - interval '7 days'), 0)::int as invited_week,
           coalesce((select count(*) from p2p_evaluation_assignments a where a.evaluator_id = el.uid and a.status = 'completed'
                       and a.ended_at >= now() - make_interval(days => s.recent_window_days)), 0)::int as recent,
           coalesce((select count(*) from p2p_evaluation_assignments a where a.evaluator_id = el.uid and a.status = 'overdue' and a.ended_at >= now() - interval '90 days'), 0)::int as missed,
           coalesce((select count(*) from p2p_evaluation_assignments a where a.evaluator_id = el.uid and a.status = 'expired' and a.ended_at >= now() - interval '30 days'), 0)::int as expired,
           (select max(a.invited_at) from p2p_evaluation_assignments a where a.evaluator_id = el.uid) as last_invited,
           coalesce((select stage from p2p_growth_status gs where gs.user_id = el.uid), 1) - v_sub_stage as stage_gap,
           (select count(distinct g.unit_key) from p2p_growth_evidence g where g.user_id = el.uid
              and g.evidence_type = 'learning.assessment_passed' and g.verification = 'verified' and g.voided_at is null)::int - v_sub_passed as lessons_ahead,
           p2p_eval_tz_offset_hours(p.timezone) as tz,
           p2p_eval_distance_km(p.latitude, p.longitude, v_sub.latitude, v_sub.longitude) as km,
           lower(btrim(p.city)) as city, lower(btrim(p.region)) as region,
           exists (select 1 from p2p_lesson_evaluations o where o.evaluator_id = el.uid and o.submitter_id = e.submitter_id
                     and o.id <> p_eval and o.created_at >= now() - interval '90 days') as recently_paired,
           -- Reciprocity: the learner recently evaluated this candidate (A↔B approving each other).
           exists (select 1 from p2p_lesson_evaluations o where o.evaluator_id = e.submitter_id and o.submitter_id = el.uid
                     and o.status = 'approved' and o.created_at >= now() - interval '90 days') as reciprocal
      from eligible el
      join p2p_profiles p on p.id = el.uid
      left join p2p_evaluator_profiles ep on ep.user_id = el.uid
     where coalesce(ep.available, true) and (ep.unavailable_until is null or ep.unavailable_until <= now())
  ), ranked as (
    select sc.*,
           case when sc.content_language is not null and sc.content_language = v_sub.content_language then 8
                when sc.app_language is not null and sc.app_language = v_sub.app_language then 4 else 0 end as lang_pts,
           case when sc.km is not null and sc.km <= 50 then 6
                when sc.city is not null and sc.city <> '' and sc.city = v_sub.city and sc.country_code is not distinct from v_sub.country_code then 5.5
                when sc.region is not null and sc.region <> '' and sc.region = v_sub.region and sc.country_code is not distinct from v_sub.country_code then 4.5
                when sc.country_code is not null and sc.country_code = v_sub.country_code then 3
                when sc.tz is not null and v_sub_tz is not null and abs(sc.tz - v_sub_tz) <= 3 then 1.5 else 0 end as near_pts,
           -- Owner 2026-12-17: the person closest ahead is the first choice; further ahead still qualifies when no one closer is free.
           case when sc.basis = 'bootstrap' then 0
                when sc.lessons_ahead <= 3 then 10 when sc.lessons_ahead <= 10 then 7
                when sc.lessons_ahead <= 25 then 4 when sc.lessons_ahead <= 60 then 2 else 0.5 end as stage_pts
      from scored sc where sc.active < sc.cap
  )
  select r.uid,
         (r.lang_pts + r.near_pts + r.stage_pts
          - 2 * r.active - 1 * r.invited_week - 0.5 * r.recent - 2 * r.missed - 0.5 * r.expired
          + case when r.last_invited is null then 0.5 else 0 end
          - case when r.recently_paired then 1 else 0 end - case when r.reciprocal then 3 else 0 end
          - case when r.basis = 'bootstrap' then 20 else 0 end)::numeric,
         r.basis,
         jsonb_build_object(
           'basis', r.basis,
           'language', case when r.lang_pts = 8 then 'same_content_language' when r.lang_pts = 4 then 'same_app_language' else 'different_or_unknown' end,
           'proximity', case when r.near_pts = 6 then 'nearby' when r.near_pts = 5.5 then 'same_city' when r.near_pts = 4.5 then 'same_region'
                             when r.near_pts = 3 then 'same_country' when r.near_pts = 1.5 then 'similar_time_zone' else 'international_or_unknown' end,
           'stagesAhead', r.stage_gap, 'lessonsAhead', r.lessons_ahead,
           'closeness', case when r.basis = 'bootstrap' then 'first_learner_fallback' when r.stage_pts = 10 then 'just_ahead' when r.stage_pts = 7 then 'a_little_ahead'
                             when r.stage_pts = 4 then 'further_ahead' else 'far_ahead' end,
           'activeEvaluations', r.active, 'invitedThisWeek', r.invited_week, 'completedRecently', r.recent,
           'missedDeadlines90d', r.missed, 'expiredInvitations30d', r.expired, 'newlyQualified', r.last_invited is null,
           'recentlyEvaluatedThisLearner', r.recently_paired, 'reciprocalWithLearner', r.reciprocal)
    from ranked r
   order by 2 desc, r.last_invited asc nulls first, md5(r.uid::text || p_eval::text)
   limit greatest(p_limit, 1);
end $function$;

commit;
