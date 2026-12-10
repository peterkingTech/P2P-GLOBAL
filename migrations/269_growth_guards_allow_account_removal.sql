-- APPLIED TO PRODUCTION 2026-12-10 21:44 UTC (guarded apply; 10/10 behaviour checks PASS; backup P2P-Backups/before-269-*.json).
-- 269 — Growth records must not block removing an account. Owner 2026-12-10: "yes, fix it" (same fault as 268).
--
-- The fault: migrations 239/240 link growth records to people with ON DELETE SET NULL —
--   p2p_growth_evidence.verified_by, .voided_by  → p2p_profiles(id) on delete set null
--   p2p_growth_evidence_reviews.actor_id         → p2p_profiles(id) on delete set null
-- but both append-only triggers refuse that blanking (evidence: "append-only — use a review" unless the review switch
-- is on; reviews: every update refused). So a person who ever verified, voided or reviewed someone else's growth can
-- never be deleted. (The 2026-12-10 clean-up had to switch the review setting on inside its transaction.)
--
-- The fix: each trigger now also allows exactly that change — those person columns going from a person to empty,
-- with every other column unchanged. Everything else stays as before: evidence changes only through a review (only
-- its verification), reviews are permanent, deletions only with the person's own account. No data changes.
-- Rollback: re-run the original function bodies (saved in the apply backup).

create or replace function public.p2p_growth_evidence_append_only() returns trigger
  language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from p2p_profiles where id = old.user_id) then
      raise exception 'P2P_GROWTH: evidence is never deleted — void it with a reason instead' using errcode = '42501';
    end if;
    return old;
  end if;
  -- A removed account (ON DELETE SET NULL): its id is blanked from verified_by / voided_by, nothing else changes.
  if (to_jsonb(new) - 'verified_by' - 'voided_by') = (to_jsonb(old) - 'verified_by' - 'voided_by')
     and (new.verified_by is not distinct from old.verified_by or (new.verified_by is null and old.verified_by is not null))
     and (new.voided_by is not distinct from old.voided_by or (new.voided_by is null and old.voided_by is not null))
     and (new.verified_by is distinct from old.verified_by or new.voided_by is distinct from old.voided_by) then
    return new;
  end if;
  if coalesce(current_setting('p2p.growth_review', true), '') <> 'on' then
    raise exception 'P2P_GROWTH: evidence is append-only — use a review' using errcode = '42501';
  end if;
  if (new.id, new.user_id, new.evidence_type, new.dimension, new.credit, new.counts_for_activity, new.source_resource, new.source_table,
      new.source_id, new.dedup_key, new.unit_key, new.occurred_at, new.local_date, new.time_zone, new.verification_method, new.detail,
      new.calc_version, new.created_at)
     is distinct from
     (old.id, old.user_id, old.evidence_type, old.dimension, old.credit, old.counts_for_activity, old.source_resource, old.source_table,
      old.source_id, old.dedup_key, old.unit_key, old.occurred_at, old.local_date, old.time_zone, old.verification_method, old.detail,
      old.calc_version, old.created_at) then
    raise exception 'P2P_GROWTH: only the verification of evidence can change' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.p2p_growth_reviews_append_only() returns trigger
  language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from p2p_growth_evidence where id = old.evidence_id) then return old; end if;
  -- A removed reviewer (ON DELETE SET NULL): only actor_id is blanked, nothing else changes.
  if tg_op = 'UPDATE' and old.actor_id is not null and new.actor_id is null
     and (to_jsonb(new) - 'actor_id') = (to_jsonb(old) - 'actor_id') then
    return new;
  end if;
  raise exception 'P2P_GROWTH: evidence reviews are permanent' using errcode = '42501';
end $$;
