-- 284: account deletion — let ordinary members delete their account (Apple 5.1.1(v), Google Play).
--
-- APPLIED to production 2026-12-17 (owner: "Apply all pending migrations"), guarded apply 17/17 PASS with 284+285+286 in one
-- transaction; backup P2P-Backups/before-284-285-286-2026-12-17T16-11-21-281Z.json
--
-- Why: migration 175 blocked deletion for anyone with shared history (peer evaluations, mentoring links,
-- study sessions, prayer coordination, content edits, safeguarding flags). Almost every active member has
-- some, so almost nobody could delete their account. Three newer links (P2P Mail messages, P2P Mail
-- threads, community creator) were also RESTRICT, so a deletion would fail outright.
--
-- What changes (no rows are deleted or changed by this migration itself):
--   1. Foreign keys that blocked deletion now say what happens when an account is deleted:
--      - records other people rely on are KEPT with the person removed (ON DELETE SET NULL, NOT NULL dropped);
--      - the person's own attendance / participation / mentoring-link rows go with the account (CASCADE).
--   2. p2p_account_deletion_blockers() keeps only real blockers:
--      - staff_account  (admins and official accounts)
--      - leads_family   (Shepherd of a live Family Circle with other active members — hand over first)
--      - leads_circle   (leader of a live circle with other active members — transfer leadership first)
--      Deleted families (deleted_at) and deleted circles (status 'deleted') no longer block.
--   p2p_purge_account() is unchanged; it re-checks the blockers in the same transaction.
--
-- Rollback: re-create the 175 versions of the function and constraints (see 175_account_deletion.sql).

begin;

create or replace function pg_temp.p2p_284_refk(p_table regclass, p_col text, p_action text)
returns void language plpgsql as $$
declare
  v_con text; v_ref regclass;
begin
  select c.conname, c.confrelid::regclass into v_con, v_ref
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
   where c.contype = 'f' and c.conrelid = p_table and array_length(c.conkey, 1) = 1 and a.attname = p_col
     and c.confrelid in ('auth.users'::regclass, 'public.p2p_profiles'::regclass);
  if v_con is null then
    raise notice '284: no user FK on %.% — skipped', p_table, p_col;
    return;
  end if;
  if p_action = 'set null' then
    execute format('alter table %s alter column %I drop not null', p_table, p_col);
  end if;
  execute format('alter table %s drop constraint %I', p_table, v_con);
  execute format('alter table %s add constraint %I foreign key (%I) references %s(id) on delete %s',
                 p_table, v_con, p_col, v_ref, p_action);
end $$;

-- Kept for others, person removed
select pg_temp.p2p_284_refk('public.p2p_churches', 'created_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_communities', 'created_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_completion_letters', 'peer_guide_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_content_approvals', 'reviewed_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_content_approvals', 'submitted_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_content_status_log', 'changed_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_discipleship_links', 'assigned_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_evaluation_reassignments', 'new_evaluator_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_evaluation_reassignments', 'previous_evaluator_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_intro_video_asset_events', 'actor', 'set null');
select pg_temp.p2p_284_refk('public.p2p_intro_video_assets', 'reviewed_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_languages', 'ui_reviewed_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_lesson_blocks', 'created_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_lesson_evaluations', 'reassigned_from', 'set null');
select pg_temp.p2p_284_refk('public.p2p_lessons', 'last_edited_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_mail_messages', 'sender_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_mail_threads', 'created_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_peer_circle_join_requests', 'responded_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_peer_circle_sessions', 'created_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_peer_confirmation_audit', 'performed_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_regions', 'regional_leader_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_session_notes', 'author_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_sessions', 'mentor_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_sessions', 'participant_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_study_sessions', 'created_by', 'set null');
select pg_temp.p2p_284_refk('public.p2p_study_sessions', 'leader_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_user_flags', 'user_id', 'set null');
select pg_temp.p2p_284_refk('public.p2p_user_fruits', 'awarded_by_user_id', 'set null');

-- The person's own rows go with the account
select pg_temp.p2p_284_refk('public.p2p_admin_roles', 'user_id', 'cascade');
select pg_temp.p2p_284_refk('public.p2p_completion_letters', 'learner_id', 'cascade');
select pg_temp.p2p_284_refk('public.p2p_discipleship_links', 'mentor_id', 'cascade');
select pg_temp.p2p_284_refk('public.p2p_discipleship_links', 'disciple_id', 'cascade');
select pg_temp.p2p_284_refk('public.p2p_session_attendance', 'user_id', 'cascade');
select pg_temp.p2p_284_refk('public.p2p_study_session_participants', 'user_id', 'cascade');

create or replace function public.p2p_account_deletion_blockers(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(reason order by reason), '{}') from (
    select 'staff_account' as reason where exists (
      select 1 from p2p_profiles p where p.id = p_user and (
        p.is_official_account or p.role::text in ('super_admin', 'regional_admin', 'moderator')
        or p.role::text like 'admin\_%'))
      or exists (select 1 from p2p_admin_roles where user_id = p_user)
    union all
    select 'leads_family' where exists (
      select 1 from p2p_families f join p2p_family_members m on m.family_id = f.id
      where f.shepherd_id = p_user and f.deleted_at is null and m.user_id <> p_user and m.status = 'active')
    union all
    select 'leads_circle' where exists (
      select 1 from p2p_peer_circles c join p2p_peer_circle_members m on m.circle_id = c.id
      where c.leader_id = p_user and coalesce(c.status, '') <> 'deleted' and m.user_id <> p_user and m.status = 'active')
  ) r;
$$;

revoke all on function public.p2p_account_deletion_blockers(uuid) from public, anon, authenticated;
grant execute on function public.p2p_account_deletion_blockers(uuid) to service_role;

commit;
