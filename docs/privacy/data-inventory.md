# P2P Global — data inventory, processors, App Store / Play mappings (internal, 2026-12-12)

Internal technical document (not user-facing). Built from the code, database and server configuration on 2026-12-12. Items marked **[confirm]** could not be verified from code and need the owner or a lawyer. **Not legal advice; P2P is not claimed to be GDPR-compliant by this document.**

## 1. Who and where
- Operator: P2P Global (Amen Kingdom Tech Ministry), Germany **[confirm legal entity, address, contact / DPO]**.
- Database, sign-in, file storage: Supabase (Postgres, Auth, Storage) — EU region (Paris) **[confirm in Supabase dashboard + DPA]**.
- API server: Railway, EU West (since 2026-11-01).
- Films (public, no personal data): Cloudflare R2. Share/QR website: Netlify.

## 2. Data collected (by feature)
| Data | Required? | Why | Stored | Who can see | Leaves P2P to | Sensitive |
|---|---|---|---|---|---|---|
| Email, password (hashed by Supabase Auth) | Required | Account, sign-in | Supabase Auth | Member; admins (email) | — | No |
| Name, username, photo, country, language, bio, church | Name/username required; rest optional | Profile, community | `p2p_profiles`, `avatars` (public bucket) | Per profile privacy settings | — | No |
| Identity verification photo/selfie | Optional | Verified badge | `verification-submissions` (private), deleted after review (`delete_after`) | Verification admins | — | **Yes (biometric-like image)** |
| Approximate location (one-off, foreground, "Balanced") | Optional | Country verification | Result only **[confirm]** | — | Device OS | No |
| Messages, P2P Mail, voice notes, group chat media | Optional | Communication | Supabase (voice-messages bucket is **public** **[review]**) | Participants; crisis/safeguarding staff where a support thread | Push providers (notification text previews per privacy setting) | Can be |
| Prayer requests, journal, confessions, reflections | Optional | Prayer & growth | Supabase | Private by default; requests per visibility (migration 272) | — (no AI) | **Yes (religious beliefs, Art. 9 GDPR)** |
| Learning progress, submissions, evaluations | Optional | Learning, peer evaluation | Supabase, `submissions`, `learning-work` (private) | Member, assigned evaluators/guides | — | Religious context |
| Groups, families, churches, communities | Optional | Community | Supabase | Members of each | — | Religious context |
| Kingdom Wins / testimonies, mission content | Optional | Sharing | Supabase + private media buckets | Per visibility | **AI translation (Anthropic / Gemini)** for Kingdom Wins | Can be |
| Calls (audio/video) | Optional | Calls | Not recorded **[confirm]** | Participants | **Agora** (real-time media) | — |
| Push token, device id (install id), platform | Required for notifications | Notifications | `push tokens` table | — | **Expo push → Apple APNs / Google FCM** | No |
| Usage events (`p2p_user_activity_events`), app version, errors | Automatic | Growth features, support | Supabase | Admins | — (no third-party analytics) | No |
| Text sent to read-aloud voices | When member uses "Listen" | Speech | Not stored (P2P Voices cached audio for public texts) | — | **Azure Speech, Google TTS, ElevenLabs, Naija Speech, Giggy, Spitch** (Bible/lesson text; not private content **[confirm]**) | No |
| Bible requests | When reading | Bible text | Cache of licensed text | — | API.Bible, YouVersion, HelloAO (passage requests, no personal data) | No |
| Music (future) | — | Gospel music | Track ids, licence records (275) | — | The Rights Foundry: track requests only — **no user data** | No |

## 3. Third-party processors / SDKs
No advertising, tracking or third-party analytics SDK is installed (audit of package.json + imports 2026-12-12: no AdMob, Meta, Firebase Analytics, AppsFlyer, Adjust, Branch, Segment, Mixpanel, Amplitude, Sentry, Crashlytics, OneSignal). No IDFA / AD_ID use, no `NSUserTrackingUsageDescription`.
Processors: Supabase, Railway, Expo (EAS + push), Apple (APNs, Sign-in **[confirm]**), Google (FCM, Google TTS), Agora, Microsoft Azure (Speech, Translator), Anthropic, Google Gemini, ElevenLabs, Naija Speech, Giggy, Spitch, API.Bible, YouVersion, HelloAO, Cloudflare R2, Netlify, The Rights Foundry (future). **Each needs a DPA / terms check and international-transfer basis (US providers) [legal].**

## 4. Retention and deletion (current)
- In-app "Delete account" screen exists; server switch `ACCOUNT_DELETION_ENABLED` is **off** for real users (open legal items L1–L9 + Shepherd-transfer gap). **Required by Apple and Google**: in-app deletion + a web deletion request URL — **not yet live**.
- Verification images: deleted after review (`delete_after`). Other data: kept until account deletion **[define a written retention schedule]**.

## 5. Apple App Privacy (draft mapping — nothing "used for tracking")
| Apple category | Collected | Linked to user | Purpose |
|---|---|---|---|
| Contact Info — Email, Name | Yes | Yes | App functionality |
| User Content — Messages, Photos/Videos, Audio, Other (prayers, journal, posts) | Yes | Yes | App functionality |
| Identifiers — User ID, Device ID (install id) | Yes | Yes | App functionality |
| Location — Coarse | Yes (optional, one-off) | Yes | App functionality |
| Usage Data — Product Interaction | Yes | Yes | App functionality, analytics (first-party) |
| Diagnostics | **[confirm: crash data?]** | — | — |
| Sensitive Info (religious beliefs) | Yes (prayers, confessions, faith data) | Yes | App functionality |
| Tracking | **No** | — | — |

## 6. Google Play Data Safety (draft mapping)
Collected (not sold, not used for ads): Personal info (name, email, user IDs), Photos & videos, Audio (voice notes), Messages (in-app), Approximate location, App activity (interactions, in-app search), App info & performance **[confirm]**, Device IDs (install id / push token). "Shared": data sent to processors acting for P2P is not "sharing" under Play's definition; AI translation and TTS providers should be reviewed **[confirm]**. Encrypted in transit: yes (HTTPS/TLS). Deletion request: **must be available before submission**.

## 7. Gaps to close (priority)
1. Publish an accurate privacy policy (draft: `privacy-policy-DRAFT.md`) — needs legal review; stable public URL on the website; link in Settings, sign-up and consent screens.
2. Account deletion live in-app + web request route (Apple/Google requirement).
3. Anonymous prayer requests: apply 272, then 273 after the build (author was readable through the API).
4. `voice-messages` bucket is public — move to signed links **[review, needs migration + app change]**.
5. Processor DPAs + transfer impact assessments (US AI/voice providers).
6. Written retention schedule; incident/breach procedure; privacy review step before any new provider (Rights Foundry included).
