-- APPLIED TO PRODUCTION 2026-12-10 21:42 UTC (guarded apply; all behaviour checks PASS; backup P2P-Backups/before-268-*.json).
-- 268 — Group history (p2p_group_events) must not block removing an account. Owner 2026-12-10: "fix the group
-- history fault with migration".
--
-- The fault (found during the 2026-12-10 test-account clean-up): migration 245 created p2p_group_events with
--   actor_id   uuid references auth.users(id) on delete set null
--   subject_id uuid references auth.users(id) on delete set null
-- so removing a person should simply blank their id on the history rows — but its append-only trigger refuses EVERY
-- update, including that one. Result: no account that ever took part in a private group or community (created,
-- joined, was added, left…) can be deleted — the account-deletion flow (migration 175) fails for them too.
--
-- The fix: the trigger now allows exactly one kind of change — actor_id and/or subject_id going from a person to
-- empty, with every other column unchanged (what ON DELETE SET NULL does). Any other edit, and any delete, is still
-- refused, so the history stays append-only. Additive; no data changes.
-- Rollback: re-run the original function body from migration 245 (it is saved in the apply backup).

create or replace function public.p2p_group_events_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE'
     and new.id = old.id
     and new.target_type = old.target_type
     and new.target_id = old.target_id
     and new.event = old.event
     and new.detail = old.detail
     and new.created_at = old.created_at
     -- each person column either stays the same or is blanked (a removed account) — never set or changed
     and (new.actor_id is not distinct from old.actor_id or (new.actor_id is null and old.actor_id is not null))
     and (new.subject_id is not distinct from old.subject_id or (new.subject_id is null and old.subject_id is not null))
     -- and something did change (a no-op "update" is still refused, as before)
     and (new.actor_id is distinct from old.actor_id or new.subject_id is distinct from old.subject_id)
  then
    return new;
  end if;
  raise exception 'p2p_group_events is append-only' using errcode = '42501';
end $$;
