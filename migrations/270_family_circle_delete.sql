-- APPLIED TO PRODUCTION 2026-12-10 22:12 UTC (guarded apply; checks PASS; backup P2P-Backups/before-270-*.json).
-- 270 — Delete a Family Circle (owner 2026-12-10: "do the Delete for Family Circles").
--
-- The Family Shepherd (its creator) can delete the Family Circle. Like groups, circles and communities, it is a soft
-- delete: the family is marked deleted, every member (the Shepherd too) is marked "removed" — which takes them out of
-- the family chat through the existing membership trigger — and it disappears for everyone. Worship sessions,
-- prayers, studies and messages stay stored, so an administrator can restore it.
--
-- Additive only: two new empty columns; no existing row changes. Rollback: drop the two columns.

alter table public.p2p_families add column if not exists deleted_at timestamptz;
alter table public.p2p_families add column if not exists deleted_by uuid references public.p2p_profiles(id) on delete set null;

comment on column public.p2p_families.deleted_at is 'Set when the Family Shepherd deleted this Family Circle (soft delete, restorable); NULL = active.';
comment on column public.p2p_families.deleted_by is 'Who deleted it (the Family Shepherd).';
