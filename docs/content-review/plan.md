# Church Announcements media + P2P Content Review Portal (brief 2026-12-14)

## Phase 1 — audit (read-only, 2026-12-14)

### Church Announcements
- Screens: `app/church/announcements.tsx` (members' list), `app/church/settings/announcements.tsx` (leadership composer + manage).
- API: `routes/churches.ts` — POST/PUT/GET `/churches/:id/announcements`, `/pin`. Writes need an active membership with a LEADERSHIP role (`senior_pastor`, `discipleship_pastor`, `small_group_leader`), checked on the server. Members see published, in-date rows only.
- Table `p2p_church_announcements` (migrations 072/073/176): one `image_url` and one `video_url` per announcement; status draft/scheduled/published/archived; featured, pinned, expiry. **0 rows in production** today.
- Media: uploaded from the app straight to the **public** bucket `church-media` at `<churchId>/announcements/...`; storage policy "Church leadership manage announcement media" (leadership only), 25 MB, images + mp4/mov. Members' list shows the image; video only as "Video attached".
- Notifications: `church_announcement` to active members on publish.
- Missions media to reuse: `components/missions/PostMedia.tsx` (InlineVideo autoplay/loop, MuteButton, FitImage fit-not-crop, Backdrop), `lib/missionsPlayback` (sound setting). Missions storage (`mission-media`, private) is NOT reused for files: announcements keep their own bucket + leadership policy, so nothing can become a Mission post.

### Learning + Admin
- Structure: `p2p_curriculums` (type core / plan / plan_category / kingdom_story; categories nest via `parent_category_id`) → `p2p_modules` → `p2p_lessons` → `p2p_lesson_sections`, scriptures, reflection questions. Lessons carry `version` + `last_edited_at`.
- Locks: computed from each learner's progress (plans: `unlock_after_plan_id`; lessons/modules: progress). Content admins (super_admin, admin_content) are never locked (`callerReviewsUnlocked`).
- **Leader Preview** (`lib/leaderPreview.ts`, `app/lesson/[id]?mode=leader`): READ-ONLY lesson view without locks, banner, nothing recorded (no answers, completion, study time, sharing). This is the presentation the Review Portal reuses.
- Pre-existing (not changed): `GET /lessons/:id` returns lesson content to anyone with the id; locks are applied from progress, not by hiding content. The Review Portal does not widen this.
- Admin: `app/admin/index.tsx` role dashboards (RoleQueueDashboard extra links), `requireAdmin` + `requireRole`, audit `lib/adminIdentity.audit()` → `p2p_admin_audit`.
- Notifications: `p2p_notifications` + push routing `lib/push.ts`.

## Phase 2 — design

### Announcements
- One additive column `media jsonb` (ordered list of {type, url, width, height, durationSeconds}); `image_url` / `video_url` still hold the first photo / video so older app builds keep working.
- Server validates every media URL is in `church-media/<thisChurch>/announcements/` (no outside links), max 10 items, still leadership-only.
- Composer: add several photos and videos, reorder (move up/down), remove, live preview card exactly as members will see it, then Publish / Cancel.
- Members' list: carousel; a video autoplays **muted** when it is the announcement on screen, pauses when scrolled away, one at a time; sound toggle, play/pause, replay at the end, full-screen viewer; with Reduce Motion on (or autoplay blocked) a play button shows instead. Photos fit without cropping (FitImage).

### Content Review Portal (migration 280, API-only tables)
- `p2p_content_reviews` (package: title, instructions, status, expiry, creator), `p2p_content_review_items` (references to curricula / categories / modules / lessons — never copies), `p2p_content_reviewers` (invitation per existing account: invited / accepted / declined / revoked / completed, invite expiry, first opened, completed), `p2p_content_review_feedback` (level, target, section id, quoted text, category, description, suggestion, comments, **lesson version + last_edited_at at the time**, status open / addressed / not_applied, private admin note), `p2p_content_review_events` (append-only history).
- Access: a reviewer may read a lesson only if it is inside an ACTIVE package (not draft/closed/expired) for which their invitation is ACCEPTED and not revoked/expired. Checked on the server for the package tree and each lesson; the app opens lessons in the existing read-only preview (`mode=review`) — nothing is recorded, no progress, no completion, no locks changed for anyone.
- Reviewers never touch content tables: the only write routes they have are accept/decline, feedback (create / edit / withdraw their own while the review is open) and "I've finished".
- Admin "Content Reviews" (super_admin, admin_content) in the existing Admin Dashboard: create package, pick content (lessons / modules / plans or courses / categories, mixed), instructions, expiry, invite existing accounts by username, statuses, progress, feedback with filters and private notes, mark addressed, reopen, close, revoke, history.
- Statuses: draft → awaiting_review (invited) → in_review (a reviewer accepted and opened it) → feedback_submitted (feedback exists) → changes_required / reviewed (admin) → closed; expired by date.
- Notifications: reviewer invited / package updated / closed / more feedback requested; admins: accepted, declined, feedback submitted, finished.
