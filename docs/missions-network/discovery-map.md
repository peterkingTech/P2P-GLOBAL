# P2P Missions — Mission Discovery Map (brief 2026-12-14)

## Phase 1 — audit (what exists, 2026-12-14)

| Area | What exists | Reuse / change |
|---|---|---|
| Navigation | More → Missions (MissionsHome: Feed / Discover / Create / My Missions); `/missions/map` first version (lists mission *fields* by country) | Map screen rebuilt as the full-screen Discovery Map; Discover keeps its "Missions map" entry |
| Content | `p2p_mission_posts` (reel / photo / update, music), `p2p_mission_post_media`, `p2p_mission_projects` (region, country_code, `show_on_map` default off, status, visibility), profiles, collaborators, collections, Mission Journey | The map references these rows — no copies |
| Location data | posts: `place_label` (free text) + `country_code`; projects: `region` + `country_code` + `show_on_map`; profiles: region + country. **No coordinates anywhere.** | Migration 279 adds coordinates + a visibility setting (below) |
| Old mission fields | `p2p_mission_fields` (curated) — removed from view 2026-12-14 (categories replace them); data kept | Not used by the map |
| Categories | `lib/missionCategories.ts` (38 + custom) | Marker colours/icons per category |
| Permissions | API-only tables; `canViewPost` / `canViewProject` in `lib/missionsNet.ts`; account roles owner/admin/editor | The map returns only what anyone may see: published + public posts, public projects |
| Packages | `react-native-webview` 13.16 and `expo-location` 57 already installed; no map library | Map drawn with MapLibre GL JS inside a WebView (phones) / iframe (web) → **no new native module, no app build needed for the map itself** |
| Notifications / links | `p2p_notifications` + push routing (`lib/push.ts`), deep links `p2p://missions/...` | `/missions/map?lat=&lng=&zoom=&focus=post:<id>` opens a place / a mission on the map |
| Admin | `requireAdmin` + roles; music admin pattern | Map moderation: hide from map (keeps the post), location reports, all logged |

## Provider decision (recommendation — owner to confirm)

- **Map tiles: OpenFreeMap** (openfreemap.org) — free, no key, no view limits, commercial use allowed (home page FAQ "Is commercial usage allowed? Yes."). Light style `liberty`, dark style `dark`. Attribution is added automatically by MapLibre ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap"). No SLA and may be discontinued → fallback: self-host the same tiles (PMTiles on P2P's R2 storage) or MapTiler/Mapbox with a key.
- **Map library: MapLibre GL JS** (open source), loaded inside the map page; clustering built in.
- **Place search: Photon** (photon.komoot.io), called only through the P2P server (debounced, cached 24 h, never from the phone directly). Policy: "please be fair — extensive usage will be throttled", no SLA → when usage grows, self-host Photon (open source) or switch to a paid geocoder (needs owner approval).
- Mapbox / Google Maps were not chosen: both need a key and billing, Google needs a native SDK (app build) and has no web parity in Expo; Snap-Map-like vector maps are available free through MapLibre.
- Cost today: **0**. Nothing is purchased.

## Location privacy model (migration 279)

Each post/project may carry an optional location with a **visibility**:

| visibility | public marker |
|---|---|
| `exact` | the chosen point (only when the account deliberately chooses it; refused for sensitive categories unless confirmed) |
| `general` | snapped to a ~1 km grid (neighbourhood) |
| `city` | snapped to a ~10 km grid |
| `country` | the country's centre |
| `hidden` | no marker |

The chosen point (`geo_lat/geo_lng`) is stored once and **never returned by any public endpoint**; only the server-computed `public_lat/public_lng` is. Sensitive categories (refugees and migrants, persecuted church, orphans and widows, children's missions, prison) default to `city` and need an explicit confirmation for `exact`. The device's GPS is never attached automatically — members choose a point by search or by tapping the map. The viewer's own location is used only on the server for one distance calculation and is not stored or logged.

Moderation: admins (super_admin / admin_moderation / admin_content) can hide a post or project from the map (`map_hidden_at`, reason, who) without touching the post; members can report a location; every action is logged.

## Activity labels (from real data only)

- **Ongoing** — a project whose status is active.
- **Recently documented** — a post published in the last 30 days.
- **Past** — older posts, completed projects.

No counts or activity are invented; empty areas say so.

## Built 2026-12-14 (localhost, uncommitted)

- API: `routes/missionsMap.ts` at `/missions/map` — `/points` (bbox + filters), `/nearby` (distance only), `/search` (places / missions / accounts kept apart), `/places`, `/reverse`, `/status`, `/report`, admin `/admin/reports`, `/admin/visibility` (hide/unhide, audit-logged), `/admin/reports/:id/dismiss`. `lib/missionsGeo.ts` — privacy snapping, sensitive categories, Photon proxy (24 h cache), country centres, precision.
- Posts / projects accept an optional `location` (create + edit; visibility-only edits reuse the chosen point). Hydrated posts carry only the public point.
- App: full-screen `app/missions/map.tsx` (Nearby / This City / This Country / Worldwide, search, filters, preview card, list with distance filters, report location, deep link `?lat&lng&zoom&focus=post:<id>`), `components/missions/map/MissionMapView.{native,web}.tsx` + `lib/missionMapHtml.ts` (MapLibre + OpenFreeMap, clustering, light/dark), `components/missions/LocationPicker.tsx` (search or tap, visibility, sensitive warning + confirmation) in Create Post, Edit Post and New Project, "See on the Missions map" on posts, `app/admin/mission-map.tsx` (linked from the Moderation and Content admin dashboards).
- Before migration 279: the map already works from the place/country text posts carry (approximate, honest zoom); the location field is hidden until 279 is applied.
- Not built: privacy-respecting analytics (none added — nothing is tracked), translations beyond English for the new screens, offline map downloads.
