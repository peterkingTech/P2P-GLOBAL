# Zero Advertising Policy (permanent, owner 2026-12-12)

P2P Global contains **no advertising of any kind** — no third-party ads (AdMob, Meta Audience Network…), banners, interstitials, rewarded or video ads, sponsored posts or placements, promoted profiles, paid placement in search/discovery/feeds, affiliate advertising, advertorials, ad SDKs, advertising identifiers, behavioural advertising or ad-based tracking. Nobody can pay P2P to promote posts, profiles, music or activities. Ranking and discovery are organic only. A verified organisation profile or an ordinary mission update is not an advertisement. Only the owner can change this policy.

## Audit 2026-12-12
- `artifacts/mobile/package.json` + all imports: **no advertising, tracking or third-party analytics SDK** (no AdMob, Meta/Facebook SDK, Firebase Analytics, AppsFlyer, Adjust, Branch, Segment, Mixpanel, Amplitude, OneSignal, Sentry, Crashlytics).
- No IDFA / Android advertising ID, no App Tracking Transparency prompt, no ad placements, ad configuration, ad dashboards or ad APIs in the code or database.
- First-party only: `p2p_user_activity_events` (feature/growth events inside P2P) — never shared, never used for advertising or profiling.

## Guard rails for future work
- Any new dependency is checked against this policy and the privacy review (docs/privacy/data-inventory.md §7) before it is added.
- No "sponsored", "promoted" or paid-ranking fields in any feed, discovery or search schema (Missions migration 274 has none).
- Groups: advertising, sponsored posts, affiliate links and buy-and-sell are prohibited by the Community Policy (lib/communityPolicy.ts).
