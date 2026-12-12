-- 273 — Anonymous prayer requests: hide the author column from direct table reads (owner brief 2026-12-12, part 8:
-- "Anonymous requests must not expose the author's identity through API responses").
-- PROPOSED — not applied (HELD 2026-12-12 when 272/274/275/276 were applied: older app builds read user_id directly). Apply only AFTER migration 272 and once the app build with the redesigned Prayer tab is
-- widely installed: app builds older than the redesign read p2p_prayer_wall_posts.user_id directly (select * with
-- the author's name joined), so applying this earlier would leave the Prayer Wall empty in those builds.
--
-- After 272 the app reads requests only through p2p_prayer_requests_list() / p2p_prayer_request_comments(), which
-- never return the author of an anonymous request. This migration removes the remaining direct path: signed-in users
-- may read every column of a post EXCEPT user_id. Row-level rules are unchanged; owners still edit and delete their
-- own requests (policies check user_id on the server, which needs no column privilege); the service role (API,
-- moderation tools) is unaffected. Nothing is deleted or rewritten.

begin;
revoke select on public.p2p_prayer_wall_posts from anon, authenticated;
grant select (id, post_type, nation_code, body, is_anonymous, visibility, answered_from_post_id, status, created_at,
              title, progress_note, progress_updated_at, updated_at, notify_praying, notify_comments)
  on public.p2p_prayer_wall_posts to authenticated;
commit;

-- Rollback (restores today's access exactly):
--   grant select on public.p2p_prayer_wall_posts to authenticated;
