-- APPLIED to production 2026-12-12 (owner: "apply all pending migrations"; guarded apply, all checks PASS, backup P2P-Backups/before-272-274-275-276-2026-12-12T20-08-24-497Z.json).
-- 272 — Prayer Requests: Private / Selected peers / Global, enforced on the server (owner brief 2026-12-12
-- "Complete Prayer Tab Redesign", parts 2, 3, 7 and 8).
--
-- ONE request system: the existing Prayer Wall tables (p2p_prayer_wall_posts / _comments / _reactions) keep every
-- row, comment and "praying" response. Nothing is deleted, renamed or rewritten. Additive only:
--   • posts: optional title, a progress / testimony update by the owner, updated_at, and the owner's own
--     notification choices (someone is praying / new encouragement). Defaults keep today's behaviour.
--   • visibility gains 'private' (only the owner) and 'selected' (only chosen peers and/or chosen groups).
--     'global' and the older 'peer_group' keep working exactly as before.
--   • p2p_prayer_wall_audience: who a 'selected' request is shared with (people or the user's own groups).
--   • One visibility rule, p2p_can_see_prayer_post(), used by every read policy (posts, comments, reactions) and
--     by every function below. Private requests are never visible to anyone else — moderators included — and
--     selected requests only to the chosen audience. Moderators keep access to Global and older peer-group
--     posts, and to a selected request only after someone in its audience reported it (safeguarding).
--   • Comments and "I'm praying" can only be added to a request the person can see.
--   • Read functions (feed, one request, comments) never return the author of an anonymous request to anyone
--     but the author. (Hiding the raw column from direct table reads as well is migration 273, kept separate
--     because app builds older than this redesign still read the table directly.)
--   • Notifications: "someone is praying" respects the owner's choice and is sent once per person per request
--     (undo and re-pray does not send it again); a new comment sends one notice (never the comment text)
--     unless one for the same request is still unread. No notification is sent to anyone but the owner.

begin;

-- ── Columns ─────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.p2p_prayer_wall_posts add column if not exists title text;
alter table public.p2p_prayer_wall_posts add column if not exists progress_note text;
alter table public.p2p_prayer_wall_posts add column if not exists progress_updated_at timestamptz;
alter table public.p2p_prayer_wall_posts add column if not exists updated_at timestamptz;
alter table public.p2p_prayer_wall_posts add column if not exists notify_praying boolean not null default true;
alter table public.p2p_prayer_wall_posts add column if not exists notify_comments boolean not null default true;

alter table public.p2p_prayer_wall_posts drop constraint if exists p2p_prayer_wall_posts_visibility_check;
alter table public.p2p_prayer_wall_posts add constraint p2p_prayer_wall_posts_visibility_check
  check (visibility in ('global', 'peer_group', 'selected', 'private'));

-- ── Audience of a 'selected' request ────────────────────────────────────────────────────────────────────────
create table if not exists public.p2p_prayer_wall_audience (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.p2p_prayer_wall_posts(id) on delete cascade,
  member_id uuid references public.p2p_profiles(id) on delete cascade,
  group_id uuid references public.p2p_conversations(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint p2p_prayer_wall_audience_one_target check ((member_id is null) <> (group_id is null))
);
create unique index if not exists p2p_prayer_wall_audience_member_uq on public.p2p_prayer_wall_audience (post_id, member_id) where member_id is not null;
create unique index if not exists p2p_prayer_wall_audience_group_uq on public.p2p_prayer_wall_audience (post_id, group_id) where group_id is not null;
create index if not exists p2p_prayer_wall_audience_member_idx on public.p2p_prayer_wall_audience (member_id) where member_id is not null;
create index if not exists p2p_prayer_wall_audience_group_idx on public.p2p_prayer_wall_audience (group_id) where group_id is not null;
create index if not exists p2p_prayer_wall_posts_visibility_created_idx on public.p2p_prayer_wall_posts (visibility, created_at desc);

alter table public.p2p_prayer_wall_audience enable row level security;
-- Supabase's default privileges grant anon/authenticated everything on new tables — take that back.
revoke all on public.p2p_prayer_wall_audience from anon, authenticated, public;
grant select on public.p2p_prayer_wall_audience to authenticated;
drop policy if exists "Owner sees the audience of own requests" on public.p2p_prayer_wall_audience;
create policy "Owner sees the audience of own requests" on public.p2p_prayer_wall_audience for select to authenticated
  using (exists (select 1 from public.p2p_prayer_wall_posts p where p.id = post_id and p.user_id = (select auth.uid())));
-- No insert/update/delete policies: the audience is written only by p2p_prayer_request_save() below.

-- ── The one visibility rule ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.p2p_can_see_prayer_post(p_post uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_user is not null and exists (
    select 1 from p2p_prayer_wall_posts p
    where p.id = p_post and (
      p.user_id = p_user
      or p.visibility = 'global'
      or (p.visibility = 'peer_group' and p.user_id is not null and p2p_is_peer(p_user, p.user_id))
      or (p.visibility = 'selected' and exists (
            select 1 from p2p_prayer_wall_audience a
            where a.post_id = p.id and (
              a.member_id = p_user
              or exists (select 1 from p2p_conversation_members m join p2p_conversations c on c.id = m.conversation_id
                         where m.conversation_id = a.group_id and m.user_id = p_user and c.archived_at is null))))
    ));
$$;

-- Moderators (p2p_is_prayer_moderator: moderator / church_leader / regional_admin / super_admin): Global and older
-- peer-group posts as before; a selected request only once it has been reported; a private request never.
create or replace function public.p2p_can_moderate_prayer_post(p_post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p2p_is_prayer_moderator() and exists (
    select 1 from p2p_prayer_wall_posts p
    where p.id = p_post and p.visibility <> 'private' and (
      p.visibility in ('global', 'peer_group')
      or exists (select 1 from p2p_content_flags f where f.content_type = 'prayer_post' and f.content_id = p.id)));
$$;

revoke all on function public.p2p_can_see_prayer_post(uuid, uuid) from public, anon;
revoke all on function public.p2p_can_moderate_prayer_post(uuid) from public, anon;
grant execute on function public.p2p_can_see_prayer_post(uuid, uuid) to authenticated;
grant execute on function public.p2p_can_moderate_prayer_post(uuid) to authenticated;

-- ── Policies (replace the read/write rules; same names where they existed) ──────────────────────────────────
drop policy if exists "View visible prayer wall posts" on public.p2p_prayer_wall_posts;
create policy "View visible prayer wall posts" on public.p2p_prayer_wall_posts for select
  using (p2p_can_see_prayer_post(id, (select auth.uid())) or p2p_can_moderate_prayer_post(id));
drop policy if exists "Update own prayer wall posts" on public.p2p_prayer_wall_posts;
create policy "Update own prayer wall posts" on public.p2p_prayer_wall_posts for update
  using (user_id = (select auth.uid()) or p2p_can_moderate_prayer_post(id))
  with check (user_id = (select auth.uid()) or p2p_can_moderate_prayer_post(id));
drop policy if exists "Delete own prayer wall posts" on public.p2p_prayer_wall_posts;
create policy "Delete own prayer wall posts" on public.p2p_prayer_wall_posts for delete
  using (user_id = (select auth.uid()) or p2p_can_moderate_prayer_post(id));

drop policy if exists "View comments on visible posts" on public.p2p_prayer_wall_comments;
create policy "View comments on visible posts" on public.p2p_prayer_wall_comments for select
  using (p2p_can_see_prayer_post(post_id, (select auth.uid())) or p2p_can_moderate_prayer_post(post_id));
drop policy if exists "Insert own comments" on public.p2p_prayer_wall_comments;
create policy "Insert own comments" on public.p2p_prayer_wall_comments for insert
  with check (user_id = (select auth.uid()) and p2p_can_see_prayer_post(post_id, (select auth.uid())));
drop policy if exists "Delete own comments" on public.p2p_prayer_wall_comments;
create policy "Delete own comments" on public.p2p_prayer_wall_comments for delete
  using (user_id = (select auth.uid()) or p2p_can_moderate_prayer_post(post_id));

drop policy if exists "View reactions on visible posts" on public.p2p_prayer_wall_reactions;
create policy "View reactions on visible posts" on public.p2p_prayer_wall_reactions for select
  using (p2p_can_see_prayer_post(post_id, (select auth.uid())) or p2p_can_moderate_prayer_post(post_id));
drop policy if exists "Insert own reactions" on public.p2p_prayer_wall_reactions;
create policy "Insert own reactions" on public.p2p_prayer_wall_reactions for insert
  with check (user_id = (select auth.uid()) and p2p_can_see_prayer_post(post_id, (select auth.uid())));

-- ── People and groups a request can be shared with ─────────────────────────────────────────────────────────
-- People: anyone the user already shares a direct chat, private group or family with, plus active Peer Guide /
-- disciple links. Groups: the user's own private groups and family (not archived). Nothing else is offered.
create or replace function public.p2p_prayer_audience_candidates()
returns table (kind text, id uuid, name text, photo_url text)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid),
  my_convs as (
    select c.id, c.conversation_type, c.name, c.photo_url from p2p_conversations c
    join p2p_conversation_members m on m.conversation_id = c.id, me
    where m.user_id = me.uid and c.archived_at is null and c.conversation_type in ('direct', 'private_group', 'family')),
  people as (
    select m.user_id from p2p_conversation_members m join my_convs c on c.id = m.conversation_id
    union
    select case when l.mentor_id = me.uid then l.disciple_id else l.mentor_id end
    from p2p_discipleship_links l, me where l.active = true and (l.mentor_id = me.uid or l.disciple_id = me.uid))
  select 'person'::text, p.id, coalesce(nullif(trim(p.full_name), ''), 'A believer'), p.photo_url
  from people x join p2p_profiles p on p.id = x.user_id, me where x.user_id <> me.uid and me.uid is not null
  union all
  select 'group'::text, c.id, coalesce(nullif(trim(c.name), ''), case when c.conversation_type = 'family' then 'My family' else 'My group' end), c.photo_url
  from my_convs c where c.conversation_type in ('private_group', 'family');
$$;

-- ── Create or edit my own request ───────────────────────────────────────────────────────────────────────────
create or replace function public.p2p_prayer_request_save(
  p_id uuid, p_title text, p_body text, p_visibility text, p_is_anonymous boolean,
  p_member_ids uuid[], p_group_ids uuid[], p_notify_praying boolean, p_notify_comments boolean, p_nation_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_id uuid := p_id;
  v_title text := nullif(trim(coalesce(p_title, '')), '');
  v_body text := trim(coalesce(p_body, ''));
  v_members uuid[] := coalesce(p_member_ids, '{}');
  v_groups uuid[] := coalesce(p_group_ids, '{}');
  v_bad int;
begin
  if me is null then raise exception 'not signed in'; end if;
  if v_body = '' then raise exception 'Please write your prayer request.'; end if;
  if length(v_body) > 2000 then raise exception 'Please keep the request under 2000 characters.'; end if;
  if v_title is not null and length(v_title) > 120 then raise exception 'Please keep the title under 120 characters.'; end if;
  if p_visibility not in ('private', 'selected', 'global') then raise exception 'Choose who can see this request.'; end if;
  if p_visibility = 'selected' and cardinality(v_members) + cardinality(v_groups) = 0 then
    raise exception 'Choose at least one person or group.';
  end if;
  if p_visibility <> 'selected' then v_members := '{}'; v_groups := '{}'; end if;
  -- Only people and groups the user is really connected to (same list the form shows).
  select count(*) into v_bad from unnest(v_members) as x(id)
   where not exists (select 1 from p2p_prayer_audience_candidates() c where c.kind = 'person' and c.id = x.id);
  if v_bad > 0 then raise exception 'You can only share with people you are connected to.'; end if;
  select count(*) into v_bad from unnest(v_groups) as x(id)
   where not exists (select 1 from p2p_prayer_audience_candidates() c where c.kind = 'group' and c.id = x.id);
  if v_bad > 0 then raise exception 'You can only share with groups you belong to.'; end if;

  if v_id is null then
    insert into p2p_prayer_wall_posts (user_id, post_type, nation_code, body, title, is_anonymous, visibility, status,
                                       notify_praying, notify_comments, updated_at)
    values (me, 'request', nullif(upper(trim(coalesce(p_nation_code, ''))), ''), v_body, v_title,
            coalesce(p_is_anonymous, false) and p_visibility = 'global', p_visibility, 'open',
            coalesce(p_notify_praying, true), coalesce(p_notify_comments, true), now())
    returning id into v_id;
  else
    update p2p_prayer_wall_posts set
      body = v_body, title = v_title, visibility = p_visibility,
      is_anonymous = coalesce(p_is_anonymous, false) and p_visibility = 'global',
      notify_praying = coalesce(p_notify_praying, notify_praying), notify_comments = coalesce(p_notify_comments, notify_comments),
      updated_at = now()
    where id = v_id and user_id = me;
    if not found then raise exception 'You can only edit your own requests.'; end if;
    delete from p2p_prayer_wall_audience where post_id = v_id;
  end if;
  insert into p2p_prayer_wall_audience (post_id, member_id) select distinct v_id, x from unnest(v_members) x;
  insert into p2p_prayer_wall_audience (post_id, group_id) select distinct v_id, x from unnest(v_groups) x;
  return v_id;
end $$;

-- A progress note or testimony on my own request (never marks it "answered"); empty text clears it.
create or replace function public.p2p_prayer_request_progress(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_note is not null and length(v_note) > 2000 then raise exception 'Please keep the update under 2000 characters.'; end if;
  update p2p_prayer_wall_posts set progress_note = v_note, progress_updated_at = case when v_note is null then null else now() end, updated_at = now()
  where id = p_id and user_id = auth.uid();
  if not found then raise exception 'You can only update your own requests.'; end if;
end $$;

-- ── Reading requests (author hidden on anonymous requests, praying count only for the owner) ───────────────
create or replace function public.p2p_prayer_requests_list(p_scope text, p_post uuid default null, p_limit int default 100)
returns table (
  id uuid, post_type text, title text, body text, visibility text, is_anonymous boolean, is_mine boolean,
  author_id uuid, author_name text, author_photo text, nation_code text, status text,
  created_at timestamptz, updated_at timestamptz, progress_note text, progress_updated_at timestamptz,
  praying_count int, i_am_praying boolean, comment_count int,
  notify_praying boolean, notify_comments boolean, audience jsonb, shared_groups jsonb)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid)
  select p.id, p.post_type, p.title, p.body, p.visibility, p.is_anonymous, (p.user_id = me.uid),
    case when p.is_anonymous and p.user_id is distinct from me.uid then null else p.user_id end,
    case when p.is_anonymous then 'Anonymous' else coalesce(nullif(trim(pr.full_name), ''), 'A believer') end,
    case when p.is_anonymous then null else pr.photo_url end,
    p.nation_code, p.status, p.created_at, p.updated_at, p.progress_note, p.progress_updated_at,
    case when p.user_id = me.uid then (select count(*)::int from p2p_prayer_wall_reactions r where r.post_id = p.id and r.reaction_type = 'praying') end,
    exists (select 1 from p2p_prayer_wall_reactions r where r.post_id = p.id and r.user_id = me.uid and r.reaction_type = 'praying'),
    (select count(*)::int from p2p_prayer_wall_comments c where c.post_id = p.id),
    case when p.user_id = me.uid then p.notify_praying end,
    case when p.user_id = me.uid then p.notify_comments end,
    -- Who can see it: only for the owner.
    case when p.user_id = me.uid then coalesce((
      select jsonb_agg(jsonb_build_object('kind', case when a.member_id is not null then 'person' else 'group' end,
        'id', coalesce(a.member_id, a.group_id),
        'name', coalesce(nullif(trim(coalesce(ap.full_name, ac.name)), ''), case when a.member_id is not null then 'A believer' else 'A group' end)))
      from p2p_prayer_wall_audience a left join p2p_profiles ap on ap.id = a.member_id left join p2p_conversations ac on ac.id = a.group_id
      where a.post_id = p.id), '[]'::jsonb) end,
    -- Group context for someone in the audience: only the groups they belong to themselves.
    case when p.visibility = 'selected' and p.user_id is distinct from me.uid then coalesce((
      select jsonb_agg(coalesce(nullif(trim(c.name), ''), 'Your group'))
      from p2p_prayer_wall_audience a join p2p_conversations c on c.id = a.group_id
      join p2p_conversation_members m on m.conversation_id = c.id and m.user_id = me.uid
      where a.post_id = p.id), '[]'::jsonb) end
  from p2p_prayer_wall_posts p cross join me
  left join p2p_profiles pr on pr.id = p.user_id
  where me.uid is not null
    and p2p_can_see_prayer_post(p.id, me.uid)
    and case
      when p_post is not null then p.id = p_post
      when p_scope = 'mine' then p.user_id = me.uid
      when p_scope = 'global' then p.visibility = 'global'
      when p_scope = 'peer' then p.visibility in ('selected', 'peer_group')
      else false end
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 200);
$$;

create or replace function public.p2p_prayer_request_comments(p_post uuid)
returns table (id uuid, body text, created_at timestamptz, author_id uuid, author_name text, is_mine boolean, by_requester boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.body, c.created_at,
    case when p.is_anonymous and c.user_id = p.user_id and c.user_id is distinct from auth.uid() then null else c.user_id end,
    case when p.is_anonymous and c.user_id = p.user_id then 'The person who asked'
         else coalesce(nullif(trim(pr.full_name), ''), 'A believer') end,
    c.user_id = auth.uid(), c.user_id = p.user_id
  from p2p_prayer_wall_comments c join p2p_prayer_wall_posts p on p.id = c.post_id
  left join p2p_profiles pr on pr.id = c.user_id
  where c.post_id = p_post and p2p_can_see_prayer_post(p_post, auth.uid())
  order by c.created_at asc;
$$;

revoke all on function public.p2p_prayer_audience_candidates() from public, anon;
revoke all on function public.p2p_prayer_request_save(uuid, text, text, text, boolean, uuid[], uuid[], boolean, boolean, text) from public, anon;
revoke all on function public.p2p_prayer_request_progress(uuid, text) from public, anon;
revoke all on function public.p2p_prayer_requests_list(text, uuid, int) from public, anon;
revoke all on function public.p2p_prayer_request_comments(uuid) from public, anon;
grant execute on function public.p2p_prayer_audience_candidates() to authenticated;
grant execute on function public.p2p_prayer_request_save(uuid, text, text, text, boolean, uuid[], uuid[], boolean, boolean, text) to authenticated;
grant execute on function public.p2p_prayer_request_progress(uuid, text) to authenticated;
grant execute on function public.p2p_prayer_requests_list(text, uuid, int) to authenticated;
grant execute on function public.p2p_prayer_request_comments(uuid) to authenticated;

-- ── Notifications ───────────────────────────────────────────────────────────────────────────────────────────
-- "Someone is praying": the owner's choice, once per person per request, never for one's own request.
create or replace function public.p2p_create_compassion_confirmation()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_post p2p_prayer_wall_posts%rowtype;
  v_expires timestamptz := now() + interval '14 days';
begin
  if new.reaction_type <> 'praying' then return new; end if;
  select * into v_post from p2p_prayer_wall_posts where id = new.post_id;
  if v_post.user_id is null or v_post.user_id = new.user_id then return new; end if;
  -- Already told about this person on this request (an undo and re-pray must not notify again).
  if exists (select 1 from p2p_notifications n where n.user_id = v_post.user_id and n.notification_type = 'prayer_confirmation_request'
             and n.data ->> 'postId' = new.post_id::text and n.data ->> 'actorId' = new.user_id::text) then
    return new;
  end if;
  insert into p2p_peer_confirmations (confirmation_type, actor_user_id, confirmer_user_id, source_type, source_id, expires_at)
  values ('compassion', new.user_id, v_post.user_id, 'prayer', new.id, v_expires)
  on conflict (confirmation_type, actor_user_id, confirmer_user_id, source_id) do nothing;
  if v_post.notify_praying then
    insert into p2p_notifications (user_id, title, message, notification_type, data)
    values (v_post.user_id, 'Someone prayed for you 🙏', 'Did you feel supported? Tap to confirm.', 'prayer_confirmation_request',
            jsonb_build_object('postId', new.post_id, 'actorId', new.user_id));
  end if;
  return new;
end $$;

-- New encouragement on my request: one notice (no comment text) unless an unread one for this request exists.
create or replace function public.p2p_notify_prayer_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_post p2p_prayer_wall_posts%rowtype;
begin
  select * into v_post from p2p_prayer_wall_posts where id = new.post_id;
  if v_post.user_id is null or v_post.user_id = new.user_id or not v_post.notify_comments then return new; end if;
  if exists (select 1 from p2p_notifications n where n.user_id = v_post.user_id and n.notification_type = 'prayer_request_comment'
             and n.data ->> 'postId' = new.post_id::text and n.read = false) then
    return new;
  end if;
  insert into p2p_notifications (user_id, title, message, notification_type, data)
  values (v_post.user_id, 'New encouragement 🤍', 'Someone wrote on your prayer request.', 'prayer_request_comment',
          jsonb_build_object('postId', new.post_id));
  return new;
end $$;
drop trigger if exists trg_notify_prayer_comment on public.p2p_prayer_wall_comments;
create trigger trg_notify_prayer_comment after insert on public.p2p_prayer_wall_comments
  for each row execute function public.p2p_notify_prayer_comment();
revoke all on function public.p2p_notify_prayer_comment() from public, anon, authenticated;

commit;
