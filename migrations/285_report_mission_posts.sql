-- 285: Report mission posts, Reels and mission comments (App Store guideline 1.2: user-generated content must be reportable).
--
-- APPLIED to production 2026-12-17 (owner: "Apply all pending migrations"), guarded apply 17/17 PASS with 284+285+286 in one
-- transaction; backup P2P-Backups/before-284-285-286-2026-12-17T16-11-21-281Z.json
--
-- Adds two content types to the existing moderation queue (p2p_content_flags, Admin Centre → Moderation):
--   mission_post    — a Missions network post or Reel (p2p_mission_posts); "Remove" marks it removed (soft, restorable)
--   mission_comment — a comment on one (p2p_mission_comments); "Remove" marks it removed (soft)
-- Both functions are re-created from their live definitions with only these branches added.
-- Nothing is deleted; existing flags are untouched.

begin;

alter table public.p2p_content_flags drop constraint if exists p2p_content_flags_content_type_check;
alter table public.p2p_content_flags add constraint p2p_content_flags_content_type_check
  check (content_type = any (array['prayer_post','prayer_comment','message','profile','prayer_testimony','mission_story','kingdom_win','mission_post','mission_comment']));

CREATE OR REPLACE FUNCTION public.p2p_report_content(p_content_type text, p_content_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid();
  v_author_id uuid;
  v_snapshot text;
  v_flag_id uuid;
  v_conversation_id uuid;
begin
  if me is null then
    raise exception 'not authenticated';
  end if;
  if p_content_type not in ('prayer_post', 'prayer_comment', 'message', 'profile', 'prayer_testimony', 'mission_story', 'kingdom_win', 'mission_post', 'mission_comment') then
    raise exception 'invalid content type';
  end if;

  if p_content_type = 'prayer_post' then
    select user_id, body into v_author_id, v_snapshot from p2p_prayer_wall_posts where id = p_content_id;
  elsif p_content_type = 'prayer_comment' then
    select user_id, body into v_author_id, v_snapshot from p2p_prayer_wall_comments where id = p_content_id;
  elsif p_content_type = 'message' then
    select sender_id, body, conversation_id into v_author_id, v_snapshot, v_conversation_id
      from p2p_messages where id = p_content_id;
    if v_author_id is not null and not p2p_is_conversation_member(v_conversation_id, me) then
      raise exception 'not permitted to report this message';
    end if;
  elsif p_content_type = 'prayer_testimony' then
    select user_id, testimony_text into v_author_id, v_snapshot from p2p_prayer_testimonies where id = p_content_id;
  elsif p_content_type = 'mission_story' then
    select author_id, body into v_author_id, v_snapshot from p2p_mission_stories where id = p_content_id;
  elsif p_content_type = 'mission_post' then
    -- Missions network posts and Reels (migration 274). Only published, non-private posts can be reported by others.
    select author_user_id, coalesce(caption, '') || coalesce(' [' || kind || ']', '') into v_author_id, v_snapshot
      from p2p_mission_posts where id = p_content_id and status = 'published' and visibility <> 'private';
  elsif p_content_type = 'mission_comment' then
    select user_id, body into v_author_id, v_snapshot from p2p_mission_comments where id = p_content_id and removed_at is null;
  elsif p_content_type = 'kingdom_win' then
    select author_id, body || coalesce(E'\n\n[English translation]\n' || (screening->'translation'->>'text'), '')
      into v_author_id, v_snapshot from p2p_kingdom_wins where id = p_content_id;
  else -- 'profile'
    if p_content_id = me then
      raise exception 'cannot report your own profile';
    end if;
    select id, bio into v_author_id, v_snapshot from p2p_profiles where id = p_content_id;
  end if;

  if v_author_id is null then
    raise exception 'content not found';
  end if;

  insert into p2p_content_flags (content_type, content_id, author_id, reporter_id, reason, content_snapshot)
  values (p_content_type, p_content_id, v_author_id, me, p_reason, v_snapshot)
  returning id into v_flag_id;

  return v_flag_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.p2p_moderate_flag(p_flag_id uuid, p_action text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_flag p2p_content_flags%rowtype;
  v_help_request_id uuid;
  v_new_status text;
begin
  if not (p2p_current_role()::text in ('moderator', 'church_leader', 'regional_admin', 'super_admin', 'admin_moderation')
          or public.p2p_is_wins_moderator()) then
    raise exception 'not permitted';
  end if;
  if p_action not in ('dismiss', 'warn', 'remove', 'escalate') then
    raise exception 'invalid action';
  end if;

  select * into v_flag from p2p_content_flags where id = p_flag_id;
  if v_flag.id is null then
    raise exception 'flag not found';
  end if;
  if v_flag.content_type = 'kingdom_win' then
    if not public.p2p_is_wins_moderator() then raise exception 'not permitted'; end if;
  elsif p2p_current_role()::text not in ('moderator', 'church_leader', 'regional_admin', 'super_admin', 'admin_moderation') then
    raise exception 'not permitted';
  end if;
  if v_flag.author_id = auth.uid() then
    raise exception 'not permitted: a report about your own content must be resolved by another moderator';
  end if;

  if p_action = 'remove' then
    if v_flag.content_type = 'prayer_post' then
      delete from p2p_prayer_wall_posts where id = v_flag.content_id;
    elsif v_flag.content_type = 'prayer_comment' then
      delete from p2p_prayer_wall_comments where id = v_flag.content_id;
    elsif v_flag.content_type = 'message' then
      delete from p2p_messages where id = v_flag.content_id;
    elsif v_flag.content_type = 'prayer_testimony' then
      update p2p_prayer_testimonies set moderation_status = 'removed', updated_at = now() where id = v_flag.content_id;
    elsif v_flag.content_type = 'mission_story' then
      update p2p_mission_stories set status = 'removed', updated_at = now() where id = v_flag.content_id;
    elsif v_flag.content_type = 'mission_post' then
      update p2p_mission_posts set status = 'removed', removed_at = now(), removed_by = auth.uid(), updated_at = now()
       where id = v_flag.content_id and status <> 'removed';
    elsif v_flag.content_type = 'mission_comment' then
      update p2p_mission_comments set removed_at = now(), removed_by = auth.uid() where id = v_flag.content_id and removed_at is null;
    elsif v_flag.content_type = 'kingdom_win' then
      update p2p_kingdom_wins set status = 'removed' where id = v_flag.content_id;
    else -- 'profile'
      update p2p_profiles set avatar_url = null, bio = null where id = v_flag.content_id;
    end if;
    v_new_status := 'removed';
  elsif p_action = 'escalate' then
    insert into p2p_help_requests (user_id, tier, category, note, status)
    values (
      v_flag.author_id,
      'struggling',
      'Moderation Escalation',
      coalesce(p_note, 'Escalated from content flag: ' || coalesce(v_flag.content_snapshot, '')),
      'open'
    )
    returning id into v_help_request_id;
    v_new_status := 'escalated';
  elsif p_action = 'warn' then
    v_new_status := 'warned';
  else
    v_new_status := 'dismissed';
  end if;

  update p2p_content_flags
  set status = v_new_status,
      resolved_by = auth.uid(),
      resolved_at = now(),
      resolution_note = p_note,
      escalation_help_request_id = v_help_request_id
  where id = p_flag_id;

  perform public.p2p_wins_log_admin_action('moderation.flag_' || v_new_status, v_flag.author_id, v_flag.id, 'content_flag',
    jsonb_build_object('content_type', v_flag.content_type, 'content_id', v_flag.content_id, 'note', p_note));
end;
$function$;

commit;
