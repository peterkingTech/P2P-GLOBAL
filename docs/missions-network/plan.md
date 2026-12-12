# P2P Missions Network — audit, architecture and status (2026-12-12)

Owner brief: "Missions Network Redesign, Gospel Music Platform & The Rights Foundry API Integration" + "Mission profile creation and account linking". Nothing here is committed, migrated or deployed.

## 1. Audit (live, read-only, 2026-12-12)

| Area | What exists |
|---|---|
| Navigation | Missions was a card in More → Discover, opening `/missions` (one long screen). Now: More tab switch **Prayer · Discover · Missions**; About P2P moved to the Discover card it replaced (`/about-p2p`, Settings and `?section=about` still open it full screen). `/missions` redirects to the new home. |
| Screens kept | `/missions/story/[id]`, `/missions/field/[slug]`, `/missions/focus/[focus]`, `/missions/learn`, `/missions/go`, `/missions/create` (admin story authoring), Kingdom Wins. |
| Data | `p2p_mission_stories` 6 (admin-authored), `p2p_mission_fields` 4, `p2p_mission_prayer_points` 5, `p2p_missions` 4 (legacy, unused), `p2p_saved_mission_stories` 0. Nothing changed or deleted. |
| Accounts | `p2p_profiles` (individuals, identity verification via `p2p_verification_applications`, 0 rows), `p2p_churches` 0 (has `is_verified`, `verified_by`, `location_hidden`), `p2p_church_members` 0 (roles), `p2p_communities` 0. **No organisation / ministry account exists** in P2P. |
| Storage | `mission-media` (private, signed links) — reused for all new mission media. |
| Permissions | Story authoring is admin-only (`requireAdmin`). **Note:** `requireAdmin` also admits `peer_guide`; every new Missions/Music admin route uses `requireRole("super_admin", …)` so Peer Guides never get admin rights. |
| Overlap | Prayer (requests), Messages, Groups, Kingdom Wins/testimonies — reused by link, never duplicated. Mission Impact Stories: not built (future, per brief). |
| Music | None existed. |
| Map | No map library in the app. |

## 2. Architecture

- **Mission Profile** (who): individual (linked to the member's own account, one each), church (linked to an existing P2P church only through a link request approved by that church's admins or P2P admins — or a new church mission profile shown as *unverified*), organisation / ministry (new, *unverified* until P2P verification), other approved entity. Managers table (owner / admin / editor) — creating a profile never grants rights over an existing church. Verification is never automatic.
- **Mission Project** (what): owned by a profile; members with roles owner / project admin / contributor / viewer and a `can_publish` flag; status; visibility public / members / private; `show_on_map` off by default; region only (never an address).
- **Mission Journey**: append-only project events (created, preparation, outreach, milestone, update, post, member invited/joined/removed, role/info/status changed) — chronological, survives people leaving.
- **Posts**: reel / photo(s) / update (no audio posts — owner 2026-12-12), under a profile, optional project; draft → published (drafts private to the author); optional Gospel music with original-audio and music volume. **Interactions (owner 2026-12-12): only Like, Comment (each comment can be liked) and Share** — inside P2P to a chat, or outside with the phone share sheet. Pray / Pray With Me / Kingdom School buttons and Prayer Points lists were removed from Missions screens (data kept). Likes/comments work on existing stories too (routes/missionsSocial.ts, needs 274). No popularity ranking, no follower counts as competition, no ads.
- **Collections**: curated sets of posts with an owner and permitted contributors.
- **Feed**: For You (recent relevant public posts), Following (profiles you follow), Discover. **Discover**: search, categories, fields, map. **Create**. **My Missions**: My Posts, My Projects, Collaborations, Saved (one place), Drafts.
- **Map**: public projects/profiles/fields that opted in, at country/region level only; no live location ever.
- **Categories**: `lib/missionCategories.ts` (10 categories; the 16 existing focus tags map onto them — no data rewritten).
- **Security**: migration 274 tables are API-only (RLS on, all client grants revoked); every rule is enforced in the API.
- **Admin-only Missions dashboard**: inside Admin (super_admin / admin_moderation / admin_content): approvals, reports, profile verification, link requests, map safety, categories, project oversight, music & licensing (routes/music.ts admin endpoints).

## 3. Status

| Built locally now (works on today's data) | Waits for approval |
|---|---|
| More tab switch + Missions home (Feed / Discover / Create / My Missions) | Migration **274** (profiles, projects, members, posts, media, follows, saves, encouragement, comments, collections, journey) — proposed, not rehearsed |
| Feed of published stories (photo / video / written), For You / Discover | Member posting, Following, projects, collaborations, collections, journey, profiles + account linking, drafts — API routes + screens after 274 |
| Full-screen vertical **Reels** (`/missions/reels`): paging, only visible video plays, tap pause/play, mute, caption/creator/category, save, original audio | Recording/trimming/music in Reels (needs 274 + music phases) |
| **Map** first version (`/missions/map`): public fields by region → country, category filter, privacy notice | Interactive world map: needs a map library (react-native-maps or a web map), possibly a provider key and an app build — owner decision |
| Saved (existing saved stories) in My Missions | Admin Missions dashboard screens (routes partly exist: music admin) |
| Category config; `/missions` redirect | Translations of new labels (English only for now) |
