# The Rights Foundry — Phase A (documentation and licence audit), 2026-12-12

Read: therightsfoundry.com (home, /for-builders, /licensing — last updated 26 Oct 2026, /calculator, /terms), docs.therightsfoundry.com (single OpenAPI page + openapi.json). **No account, no token, no API call was made. P2P has no access and no licence.**

## What the docs say
- **Access**: home/for-builders: self-serve, free "Foundation" tier (1,000 credits/month). Licensing page + terms: BETA access is **by invitation / BETA code**. Conflicting — must be confirmed with them.
- **Free tier carries no commercial licence** (terms: free access "carries no commercial license"; the licence applies to paid or BETA users). A live P2P product cannot rely on the free tier.
- **Auth**: HTTP Bearer token (128 hex chars) from their dashboard; server-side only. One environment documented: `https://api.therightsfoundry.com` (production).
- **Operations** (exact): `GET /v1/health` (no token), `GET /v1/credits` (free), `GET /v1/taxonomies` (free), `GET /v1/tracks` (search/filter: genre, mood, instrument, theme, artist, album, vocals, bpm, duration, search, page, limit ≤100), `POST /v1/tracks/deep-search`, `POST /v1/tracks/search` (acoustic, by file URL), `GET /v1/tracks/{id}`, `POST /v1/tracks/{id}/sync` (optional `{"external_export": true}`). Deep Search and Sync can be **disabled per token** ("contact support to enable").
- **Not documented**: licence-record listing endpoint, webhooks, SDK package names (SDKs "at launch" for JS/TS, Python, Swift), track language, ISRC, any Gospel/Christian/worship classification or coverage figure.
- **Licence types** (BETA): Stream (in-product playback), In-App Personal Sync (personal only, no commercial use), In-App Commercial Sync (business / promotional — i.e. churches, ministries, organisations), Portable Sync (sharing outside the product, e.g. social platforms) — **by request and approval only**. Worldwide, no per-play/territory fees; a sync stays licensed for the life of that content. Licence is held by P2P (non-transferable); end users get no licence of their own; P2P's terms must pass the rules on.
- **Not covered**: audio on its own (downloads, streaming releases), broadcast/film/TV, remixing, reselling, storing/reusing audio beyond a single in-app sync, content-ID, AI training. Docs and licence page describe sync scope slightly differently (in-product vs "online third-party platforms, without monetization") → **legal review**.
- **Storage**: store track IDs, not URLs; signed preview/WAV links expire in ~1 hour; `Cache-Control: private, no-store`; no bulk downloading/scraping.
- **Attribution**: not stated.
- **Credits**: searches, track detail, deep search and sync cost credits (rates read live from `/v1/credits`); **preview plays are metered and charging is an announced change**. Plans: Foundation $0, Starter $49/mo, Builder $149, Growth $499, Scale/Platform $1,499 (beta pricing, may change; credits expire after 12 months). No invoice or cost is estimated here.
- **Terms**: California law; may suspend accounts / revoke for misuse; proxying API access to third parties not allowed.

## What this means for P2P
1. Gospel coverage is **unknown** until a token exists: Phase B must call `GET /v1/taxonomies` and searches (credits) and produce a coverage report (Nigerian/Ghanaian/African/international Gospel, worship, hymns, independent artists). No language field → P2P reviewers set language.
2. Members are personal users (Personal Sync); churches/ministries/organisations need **Commercial Sync**; sharing Reels outside P2P needs **Portable Sync** approval. P2P will keep external sharing off for posts with licensed music until that is approved.
3. Previews may cost credits → previews play only on tap, never autoplay, and are logged.
4. Built now (switched off): provider adapter (`api-server/src/lib/music/`), P2P Music API (`/music`, approved tracks only; admin review super_admin/admin_content), records schema (migration 275).

## Questions to send The Rights Foundry (owner to approve sending)
Access route (BETA code vs Foundation) and whether a free/BETA account can be used for a non-commercial, ad-free ministry app; Gospel/Christian/worship coverage and how it is tagged; language metadata; attribution requirements; whether a church/ministry account counts as Commercial Sync; Portable Sync requirements; licence-record retrieval; stream charging start date and rate; data processing terms (what user data they receive — P2P sends none beyond track requests).

## Environment variables (names only)
`RIGHTS_FOUNDRY_API_TOKEN`, optional `RIGHTS_FOUNDRY_API_BASE`, `MUSIC_ENABLED`, `MUSIC_SYNC_ENABLED`. None are set. Setting any needs the owner's approval.
