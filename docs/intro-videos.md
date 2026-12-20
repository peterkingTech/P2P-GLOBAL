# About P2P — in-app introduction videos (2026-11-26)

Owner brief: "P2P Global — In-app video experience, About P2P library & multilingual video system", built on the owner's
instruction to use these recommendations and report afterwards, then extended the same day at the owner's request
(voice-overs, voice choice, flags, Naija Pidgin, Giggy, full-screen About P2P, device language).

**State:** committed and pushed with the owner's permission (the API auto-deploys from `main`). NOT done (each needs the
owner's approval): migrations 260 and 261, the media upload + `INTRO_VIDEOS_MEDIA_URL` on Railway, an app build,
publishing any translation. Until the media is uploaded the library says "being prepared" and no introduction is forced.

## 1. What exists (findings)

| Area | Before | Reused |
|---|---|---|
| Player | `expo-video` (`components/media/VideoPlayer.tsx`, `SplashIntro.tsx`) with native controls | `expo-video` (HLS, audio-track selection), no new dependency |
| Onboarding | `(auth)/onboarding` (language + slides) → register → intake → profile-setup → goals → journey → `get-started?intro=1` | same flow, one gate per step |
| Languages | 36 app languages (`lib/i18n.ts`), RTL ar/he/fa/ur, locale files, `lib/languageRegistry.ts` flags | same; `LanguageFlag` everywhere in the player |
| "Seen" status | phone only (AsyncStorage) | same pattern + server table (260) |
| Admin | Admin Centre roles, audit log | same roles, same audit |

## 2. Where each video appears

| # | Video | Opens by itself | Screen |
|---|---|---|---|
| 01 | The Movement Film | first opening: language, then the film, before registration ("I already have an account" still signs in) | `components/introVideo/FirstLaunchFilm.tsx` in `(auth)/onboarding` |
| 02 | The P2P Global Vision | right after registration | `(auth)/intake` |
| 03 | Welcome to P2P | Getting Started | `get-started` |
| 04 | What Is a Peer Guide? | journey step 1, before choosing a guide | `(auth)/journey` |
| 05 | A Church That Makes Disciples | first church visit / registration | `church/index`, `church/register` |
| 06 | The Bible and Deep Study | first Deep Study visit | `deep-study/index` |
| 07 | Learning in P2P | first Learning tab visit | `(tabs)/learn` |
| 08 | Discipleship Begins at Home | first Family Circle visit | `family/index` |
| 09 | Kingdom Stories | first Kingdom Stories visit | `kingdom-stories/index` |
| 10 | Kingdom School | first Kingdom School visit | `kingdom-school` |
| 11 | From Learning to Living | first completed lesson | `lesson/[id]` |

**About P2P** (all 11, always): a full screen in **More → Prayer | Discover | About P2P** (`components/introVideo/
AboutP2PLibrary.tsx`, embedded in `(tabs)/more.tsx`). `/about-p2p` (old links, Settings, admin preview `?preview=1`,
`?play=<id>`) redirects there. Wide screens: featured film beside its text, 2–3 column grid.

## 3. Viewing rules

`components/introVideo/IntroVideoPlayer.tsx` + `useIntroVideo` / `IntroVideoGate` + `lib/introVideos.ts`.

- First viewing: no skip/close, no seeking past what was watched, pause allowed, resume; completed only at the real end
  (the server also checks nearly all of it was watched).
- Later viewings: skip, close, seek, replay. "Don't show introductions automatically again" after completing (05–11).
- Accounts created before 26 Nov 2026 (`INTRO_REQUIRED_FROM`) may skip each feature introduction once.
- If the server can't be reached, an introduction is not forced. Status per account (260) + phone; pre-registration
  status moves to the account at sign-up / sign-in.

## 4. Languages, voices and the player

**One master per video, no text burned in** (engine `CLEAN=1`; the Movement Film's app build). Subtitles and on-screen
text are drawn by the app; the logo and the network's name are never translated.

| Language | Subtitles + on-screen text | First voice | Second voice (other gender) |
|---|---|---|---|
| English | original | the film's narrator (ElevenLabs) | — |
| German, French, Arabic | ✓ | the film's narrator speaking the language (ElevenLabs `eleven_v4`) | Giggy: Klaus/Anneliese · Jean-Baptiste/Marceline · Khalid/Sara |
| Igbo | ✓ | Giggy Chidi / Chiamaka | Giggy Nnamdi / Ngozi |
| Twi | ✓ | Giggy Yaw | Giggy Kofi (Giggy has men's Twi voices only) |
| Naija Pidgin (film language, not an app language) | ✓ | Giggy Gbenga / Nkem | the other of the two |
| Spanish, Portuguese, Swahili, Hausa, Yoruba, Hindi, Chinese (Simplified + Traditional), Persian (2026-11-26/27) | ✓ | Giggy, the film narrator's gender | Giggy, the other gender |
| Indonesian, Italian, Dutch, Polish, Russian, Ukrainian, Turkish, Hebrew, Bengali, Urdu, Tamil, Telugu, Japanese, Korean, Thai, Vietnamese, Malay, Tagalog, Romanian, Greek, Zulu (2026-11-27) | ✓ | Giggy, the film narrator's gender | — (owner 2026-11-27: one voice to save credits; `record_langs.sh` adds `-2` later if `i18n/one_voice` is removed — nothing recorded twice) |

**Total 2026-11-27:** 37 film languages, 52 voice keys, 572 voice tracks (52 × 11 films).

**Scripture per new language** (word for word, whole verses; passages a Bible lacks stay in English): es R09 ·
pt BLJ · sw BIB · ha BIB · yo BIB · hi IRV · zh CU1 · zh-TW CUV · fa OPCB · id TSI · it RIV · nl Dutch Bible 1917 · pl UBG · ru SYN ·
uk PAN · tr YTC · he MOD · bn IRV · ur OUCV · ta IRV · te IRV · ja 口語訳 · ko OLD · th TNCV · vi 1934 · ms KSZ (NT
only → OT in English) · tl ASD · ro LSB (NT only → OT in English) · **el, zu: no openly licensed Bible found → all
quotations in English**. Sources/licences per language: `lang/<code>.json` → `scriptureSources`.

**Fitting long voices (2026-11-27):** after the faster Giggy take, a section may run up to `DRIFT_MAX` (3 s) past its
slot and later sections follow on; a film's **last** section may run into the outro only with `LAST_DRIFT` set
(`record_langs.sh` does a mix-only pass `MAX_TEMPO=1.25 LAST_DRIFT=3.2` when a film still fails — no new recording).
Used for: 04 pt-2, 08 sw-2, zh, zh-TW, fa, fa-2, th, tl (ending 1.5–2.8 s into the outro), 01 ro (act7).
**Joshua 24:15 (film 08 ending):** the closing clause is cut at `;`/`:`; where a Bible has neither, the whole verse
came through. id/ur/ko could not fit and use the verse's last sentence (`TAIL_BY_SENTENCE` in `i18n_build.py`); pl, fa,
he, ta, te, ja, th, tl, sw, ha, yo fit and still speak the whole verse — shortening each later ≈ 300 characters.
`narrate_giggy.mjs` writes `i18n/credits_out` on HTTP 402 and the queue stops before the next language.

- **Voice keys:** `de` (first voice), `de-2` (second). Stream: one picture, an audio track per voice key (`NAME="de-2"`,
  `LANGUAGE="de"`); the web, which cannot switch HLS audio, plays `web-<key>.mp4` (picture copied, not re-encoded).
  `voices.json` is generated from the recordings that exist (`_ENGINE/sync_voices.py`), so the menu never offers a
  voice that is not there.
- **Player:** a language pill in the top bar — the voice's flag, the translate sign, the subtitles' flag (+ "CC"); the
  menu has **Voice** (every voice with its flag, language, narrator, man's/woman's voice) and **Subtitles**. The player
  starts in the app language; only a choice made in the menu overrides it (saved choices v2 — v1 also pinned the sound
  to English when only subtitles were chosen). Changing the voice carries on from the same moment.
- **Playback speed (2026-11-27):** a "1.0x" button in the bottom bar (also in full screen) opens *Playback speed*
  (0.5x 0.75x 1.0x Normal 1.25x 1.5x 1.75x 2.0x). Native rate (`player.playbackRate`), no restart, same position; pitch
  correction set explicitly (`preservesPitch = true` — expo-video's Android player starts with it OFF); a paused film stays
  paused (iOS AVPlayer would otherwise start when its rate is set). Subtitles/on-screen text follow the player clock;
  `timeUpdateEventInterval` = 0.25 s ÷ speed so they stay within ¼ s of the film. The speed carries on from film to
  film while the app is open and resets to 1.0x on the next app start — no saved setting. A rate the device refuses
  keeps the last working speed and says "This speed is not available on this device."
- **Never the wrong language silently:** a language appears only when **Published** (`INTRO_VIDEOS_PREVIEW_ALL=1`
  on localhost only shows everything for review; refused in production).
- **Scripture on screen** is never our own translation: Luther 1912 (de), Segond 1910 (fr), Van Dyck (ar), Igbo
  Contemporary Bible (Biblica, CC BY-SA 4.0), Asante Twi (Biblica, CC BY-SA 4.0). **Naija Pidgin:** no openly licensed
  Pidgin Bible exists, so direct quotations stay in the original English (BSB/KJV), on screen and in the narration.
- Arabic narration ran ~15–19 % longer than English: 20 Arabic subtitle lines (03, 04, 06, 10) were tightened (same
  facts, incl. "more than one hundred and eighty lessons, and growing"). Voices that still run long are fitted by
  starting a little sooner / using the next pause, then ≤ 1.18× time-stretch; Giggy voices are re-recorded at Giggy's
  own speed (≤ 1.35×) instead.
- All translations: AI-assisted, **awaiting review** by fluent speakers (Igbo, Twi and Pidgin especially).

**Why Giggy for Igbo/Twi/Pidgin:** read back with Naija Speech's own Igbo speech recognition, Naija Speech's Igbo voice
slurred or garbled a third to a half of the words ("Kingdom School" → "n'indosku", "nwa ya" → "mmanya"); Giggy's was
clearly more accurate. In English, Giggy and ElevenLabs were equally clear (0 words missed). ElevenLabs lists no Igbo or
Twi voice. Samples: `P2P-GLOBAL-VIDEO-LIBRARY/_APP/voice-samples/`.

## 5. P2P Voices (the app's general voices — Kingdom School, Kingdom Stories, Deep Study…)

New provider **Giggy** (`lib/voices/providers.ts`, `GIGGY_API_TTS_KEY`, `VOICES_GIGGY=off` to switch off). Owner
2026-11-26: Igbo, Twi, Hausa, Yoruba and Naija Pidgin use **Giggy only** (`catalogue.ts GIGGY_ONLY_LANGUAGES`) — Naija
Speech, 9jaLingo, Spitch, Azure and Google voices are not offered or used for them, and a saved Naija Speech voice is
ignored. Giggy's terms allow commercial use and keeping the audio, so these voices may be cached and kept offline.
Catalogue: 20 Igbo, 7 Twi, 20 Hausa, 12 Yoruba, 27 Pidgin voices (read ten pages at a time, ~15 s cold). **Giggy needs
paid credits** — without them these languages fall back to the phone's own voice.

## 6. App language = the device's language

`lib/i18n.ts deviceLanguage()`: on a first opening (nothing saved yet) the app starts in the phone's/browser's language
when it is one of the 36 app languages (region and old codes handled: fr-CA → fr, zh-HK → zh-TW, iw → he…), otherwise
English. Not saved, so it follows the device until the person chooses; sign-up stores it on the new account. Tested:
fr-FR → French, ar-EG → Arabic, hu-HU → English. "Naijá" is now shown as **"Naija Pidgin"** (language registry).

## 7. Storage and cost

- Media (`P2P-GLOBAL-VIDEO-LIBRARY/_APP/media`, not in git): pictures ~1.6 GB; each voice adds a stream track
  (~1 MB/min) and a web copy (~10–130 MB per film) — with 13 voices the web copies dominate (~3–4 GB in all).
  Recommended later: a web HLS player (hls.js) so the web needs no per-voice copies.
- Hosting (needs approval): public Supabase bucket `p2p-about-videos`, then `INTRO_VIDEOS_MEDIA_URL` on Railway.
- Voices used 2026-11-26: ElevenLabs ~66k characters (de/fr/ar first voices); Giggy ~150k characters (Igbo/Twi/Pidgin,
  second voices) — the free monthly credits ran out; the owner subscribed.

## 8. Database (proposed, NOT applied)

- **260** `p2p_intro_video_views`, `p2p_intro_video_assets`, `p2p_intro_video_asset_events`, `p2p_intro_video_events`.
  Without it everything works from the phone's copy and the review screen is read-only.
- **261** widens `p2p_voice_catalogue`'s provider check (naijalingo, naijaspeech, giggy) so voice lists survive restarts.

## 9. Files

App: `lib/introVideos.ts`, `components/introVideo/{IntroVideoPlayer,useIntroVideo,FirstLaunchFilm,AboutP2PLibrary}.tsx`,
`app/about-p2p.tsx` (redirect), `app/admin/intro-videos.tsx`, gates in the screens of §2, `(tabs)/more.tsx` (About P2P
segment), `settings/index.tsx`, `lib/moreRoutes.ts`, `lib/i18n.ts` (device language), `contexts/AuthContext.tsx`,
`(auth)/onboarding.tsx`, `components/language/LanguageFlag.tsx` (flag font piece loaded at once), `lib/languageRegistry.ts`,
`lib/voices/index.ts`, `introVideos` strings in en/de/fr/ar/ig/tw.
API: `routes/introVideos.ts`, `lib/introVideos.ts`, `data/intro-videos/{timing,voices}.json + lang/*.json → bundle.txt`
(`scripts/build-intro-videos.mjs`), `lib/voices/{providers,catalogue,synth,types}.ts`, `routes/voices.ts`.
Video library (not in git): `_ENGINE/{engine,export_app_text,package_app_media,voiceover_lang,voiceover_01,sync_voices,
narrate_giggy,narrate_naija}.*`, `_APP/` (masters, media, voice samples, local server `serve-media.mjs`).

## 10. To go live (each needs the owner's approval)

1. Fluent review of each language; approve → publish in Admin Centre → About P2P Videos.
2. Apply 260 (and 261) — guarded apply + backup.
3. Create the bucket, upload `_APP/media`, set `INTRO_VIDEOS_MEDIA_URL` on Railway.
4. App build (EAS).
5. Keep Giggy credits topped up (films are recorded once; P2P Voices uses credits as people listen).

## 11. Film 12 — the complete App Manual (2026-12-19)

The 18-chapter App Manual (31:42) joined the library as film **12**, group **manual** ("Using the App"), at the
owner's request ("add the new App Video Manual in the App and website … make the video in different languages like
the others"). It is never opened automatically: library only, plus a "Watch the App Manual" button in How to use P2P
(`/about-p2p?play=12`). The website shows it once, in the Getting Started chapter (`TopicFilm id="12"`).

- **Picture:** text-free master (`P2P-GLOBAL-VIDEO-LIBRARY/13-APP-MANUAL/_REC/render_manual.py`, `CLEAN=1`): the
  recordings in a phone frame, the logo and the network's name only. Every chapter title, label, caption, "Step x of
  y" and card text is an on-screen text item drawn by the app (roles `card-*`, `panel-*`, `label`, `caption`, `step`).
- **Text:** `13-APP-MANUAL/_REC/build_film12.py` writes `timing.json` (video 12: 156 narration units + the on-screen
  items, merged where the same text stays on screen) and `lang/en.json`; `apply_lang12.py <codes>` writes the 36 film
  languages from `13-APP-MANUAL/_I18N/<code>.tsv` (ids k001–k242 from `source_en.tsv`; "CHAPTER {n}" and
  "Step {a} of {b}" are templates). All translations: AI-assisted, status `awaiting_review` — publish per language
  in Admin Centre → About P2P Videos after a fluent review, as for the other films.
- **Voice:** English = ElevenLabs Jon (the manual's own narration). Other-language voice-overs are **not recorded** —
  they need paid TTS credits (≈ 19,500 characters per language) and the owner's go-ahead; until then other languages
  get subtitles + on-screen text over the English voice.
- **Known gap:** the manual was filmed before the 2026-12-19 simplification, so chapters 4, 6, 13, 14 and 15 still
  show/describe screens that changed (separate Learning Centre tile, Search Scripture tile, Find by Username,
  Profile "My Space", the old My Growth list). Re-film those chapters after the next app build.
