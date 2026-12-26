import { Router, type IRouter } from "express";
import healthRouter from "./health";
import profilesRouter from "./profiles";
import curriculumRouter from "./curriculum";
import progressRouter from "./progress";
import prayerRouter from "./prayer";
import prayerCoordinationRouter from "./prayerCoordination";
import prayerTestimoniesRouter from "./prayerTestimonies";
import prayerTopicsRouter from "./prayerTopics";
import prayerPathsRouter from "./prayerPaths";
import prayerJournalRouter from "./prayerJournal";
import prayerLibraryRouter from "./prayerLibrary";
import missionsRouter from "./missions";
import musicRouter from "./music";
import missionsSocialRouter from "./missionsSocial";
import missionsMapRouter from "./missionsMap";
import contentReviewsRouter from "./contentReviews";
import broadcastsRouter from "./broadcasts";
import missionsNetworkRouter from "./missionsNetwork";
import missionSpotlightsRouter from "./missionSpotlights";
import missionsOfficialRouter from "./missionsOfficial";
import kingdomWinsRouter from "./kingdomWins";
import kingdomStoriesRouter from "./kingdomStories";
import studioRouter from "./studio";
import searchRouter from "./search";
import roomInvitationsRouter from "./roomInvitations";
import sessionsRouter from "./sessions";
import discipleshipRouter from "./discipleship";
import notificationsRouter from "./notifications";
import adminRouter from "./admin";
import bibleTranslationsAdminRouter from "./bibleTranslationsAdmin";
import recycleBinRouter from "./recycleBin";
import studyTogetherRouter from "./studyTogether";
import studyPlansRouter from "./studyPlans";
import planDiscoveryRouter from "./planDiscovery";
import studyWorkspaceRouter from "./studyWorkspace";
import voicesRouter from "./voices";
import narrationsAdminRouter from "./narrationsAdmin";
import introVideosRouter from "./introVideos";
import clientErrorsRouter from "./clientErrors";
import adminNotificationsRouter from "./adminNotifications";
import scriptureCollectionsRouter from "./scriptureCollections";
import verseBackgroundsRouter from "./verseBackgrounds";
import scriptureLibraryRouter from "./scriptureLibrary";
import peerEvaluationRouter from "./peerEvaluation";
import growthRouter from "./growth";
import genealogyRouter from "./genealogy";
import adminIdentityRouter from "./adminIdentity";
import adminCentreRouter from "./adminCentre";
import registrationRouter from "./registration";
import evaluationsRouter from "./evaluations";
import translationsRouter from "./translations";
import bibleRouter from "./bible";
import bibleReaderRouter from "./bibleReader";
import deepStudyRouter from "./deepStudy";
import groupResourcesRouter from "./groupResources";
import circlesRouter from "./circles";
import mailRouter from "./mail";
import groupsRouter from "./groups";
import leadershipRouter from "./leadership";
import reflectionSharingRouter from "./reflectionSharing";
import pastoralCareRouter from "./pastoralCare";
import accountRouter from "./account";
import callsRouter from "./calls";
import connectionsRouter from "./connections";
import feedbackRouter from "./feedback";
import churchesRouter from "./churches";
import churchCallsRouter from "./churchCalls";
import churchStudiesRouter from "./churchStudies";
import churchStudyPlansRouter from "./churchStudyPlans";
import contactRouter from "./contact";
import officialMessagesRouter from "./officialMessages";
import pushRouter from "./push";
import familyRouter from "./family";
import familyWorshipRouter from "./familyWorship";
import familyStudiesRouter from "./familyStudies";
import familyStudyPlansRouter from "./familyStudyPlans";
import groupLearningRouter from "./groupLearning";
import lessonWorkRouter from "./lessonWork";
import learningCentreRouter from "./learningCentre";
import learningAttachmentsRouter from "./learningAttachments";
import youtubeEmbedRouter from "./youtubeEmbed";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/profiles", profilesRouter);
router.use(curriculumRouter); // curriculum + modules + lessons (paths differ, handled internally)
router.use("/progress", progressRouter);
router.use("/prayers", prayerRouter); // legacy, unauthenticated nation-prayer wall (Prayer 2.0 Stage 0 forensic finding — left untouched, not extended)
router.use("/prayer", prayerCoordinationRouter); // Prayer 2.0 — peer-to-peer prayer coordination (requests/availability/invitations/gatherings/participants, paths differ, handled internally)
router.use("/prayer", prayerTestimoniesRouter); // Prayer 2.0 Stage 6 — testimonies live under /prayer/testimonies/* (paths differ, handled internally)
router.use("/prayer", prayerTopicsRouter); // "Pray the Word" Stage 1 — topics/scripture references live under /prayer/topics/* and /prayer/admin/* (paths differ, handled internally)
router.use("/prayer", prayerPathsRouter); // "Pray the Word" Stage 3 — Prayer Paths live under /prayer/paths/* and /prayer/admin/* (paths differ, handled internally)
router.use("/prayer", prayerJournalRouter); // "Pray the Word" Stage 4 — Journal 2.0 additive API, live under /prayer/journal/* (paths differ, handled internally)
router.use("/prayer", prayerLibraryRouter); // "Pray the Word" Stage 5 — Personal Prayer Library (saved items, recent, answered), live under /prayer/saved-*, /prayer/library/*, /prayer/recent, /prayer/activity
router.use("/music", musicRouter); // P2P Gospel Music service (2026-12-12) — OFF unless MUSIC_ENABLED; approved tracks only; admin review super_admin/admin_content
router.use("/missions/official", missionsOfficialRouter); // The official P2P Global Missions Team, run from the Admin Centre (283)
router.use("/missions/spotlights", missionSpotlightsRouter); // Mission Spotlights — showcase profiles (members' own + P2P-curated), claims, reports, admin (281)
router.use("/missions/net", missionsNetworkRouter); // Missions network: accounts + administrators, posts + collaborators, feed, projects + Mission Journey (274/277)
router.use("/broadcasts", broadcastsRouter); // Official P2P announcements & broadcasts — audiences, notifications + P2P Mail (282)
router.use("/content-reviews", contentReviewsRouter); // P2P Content Review Portal — review packages, reviewer read-only access, feedback (280)
router.use("/missions/map", missionsMapRouter); // Missions Discovery Map — public map points, nearby, place search, location reports (279)
router.use("/missions/social", missionsSocialRouter); // Missions like / comment (comments likeable) — needs 274; off until then
router.use("/missions", missionsRouter); // Missions — new independent content domain (fields/stories/prayer points), separate from legacy p2p_missions and the Prayer Wall
router.use("/kingdom-wins", kingdomWinsRouter); // Kingdom Wins / Testimonies — peer-authored "look what God has done" domain, independent from the Prayer Wall and Missions
router.use("/kingdom-stories", kingdomStoriesRouter); // Kingdom Stories — P2P-curated EDITORIAL content (Christian history/revival/missions/etc.), admin_content/super_admin write-gated, distinct from peer-authored Kingdom Wins
router.use("/study-together", studyTogetherRouter); // Study Together shared (async) studies (migration 216); the live in-call study stays in calls.ts
router.use("/study-workspace", studyWorkspaceRouter); // Scripture emphasis, Deep Study History, playlist read marks (2026-11-18, proposal 253)
router.use("/plan-discovery", planDiscoveryRouter); // P2P Plans resource discovery — subjects → published resources, direct / supporting / further (2026-11-14)
router.use("/study-plans", studyPlansRouter); // P2P Plans — one plan system organising existing resources (proposal 249); Together reuses Study Together
router.use("/scripture-collections", scriptureCollectionsRouter); // Scripture collections + playlists: private by default, shared with peers / groups / studies (migration 220)
router.use(verseBackgroundsRouter); // GET /verse-backgrounds — every published P2P picture as a Scripture image background (2026-12-25)
router.use("/scripture-library", scriptureLibraryRouter); // Scripture Listening Library: owner-only favourites, listening history, resume, multi-destination save (migration 227)
router.use("/evaluation", peerEvaluationRouter); // Peer Evaluation Engine: invitations, 48-hour deadline, automatic reassignment, oversight (migration 229)
router.use("/admin-centre", adminCentreRouter); // Admin Centre overview (real totals), growth matrix approval, relationship corrections — permission-gated + audited
router.use("/admin-identity", adminIdentityRouter); // Admin Centre identity: admin sessions (fresh sign-in, expiry, revocation), accounts, least-privilege permissions, append-only audit (migration 238)
router.use("/genealogy", genealogyRouter); // Discipleship genealogy: my lineage by generation, branches, search, Forest of Nations totals (migrations 233–234)
router.use("/growth", growthRouter); // Your growth journey: one personal stage, milestone checklist, history (migrations 235–237); own data only
router.use("/studio", studioRouter); // Publishing Studio — review + scheduled publishing over existing content via adapters (migration 188); every route admin + Studio-role gated
router.use("/search", searchRouter); // P2P Global Search — bounded, parallel, multi-domain search extending the existing Discover search field; reuses each domain's own visibility rules, never bypasses RLS
router.use("/room-invitations", roomInvitationsRouter); // P2P Rooms — shareable invitation links over Break Rooms/Church Calls/Family Worship; resolves safe preview info only, actual join always goes through each room's existing, unmodified join endpoint
router.use("/sessions", sessionsRouter);
router.use("/discipleship", discipleshipRouter);
router.use("/notifications", notificationsRouter);
router.use("/client-errors", clientErrorsRouter); // app error reports (2026-11-28): screen/player render errors → server log only
router.use("/intro-videos", introVideosRouter); // About P2P introduction videos (2026-11-26): manifest, timed text per language, viewing status, review workflow (migration 260)
router.use("/voices", voicesRouter); // P2P Voices (2026-11-18): catalogue, on-demand speech for eligible content, preferences — never Bible text, never ElevenLabs generation
router.use("/admin/notifications", adminNotificationsRouter); // Admin Centre notifications (2026-11-18): every module, role-routed, deduplicated (migration 255); before /admin
router.use("/admin/narrations", narrationsAdminRouter); // Official Kingdom Stories narration — owner-only (super_admin) upload → approve → publish workflow (migration 254); before /admin
router.use("/admin/recycle-bin", recycleBinRouter); // Admin Recycle Bin (migration 214) — before /admin so its own role rules apply
router.use("/admin/bible-translations", bibleTranslationsAdminRouter); // Bible licence review (super admin; AO Lab provider, migration 225)
router.use("/admin", adminRouter);
router.use("/admin/evaluations", evaluationsRouter);
router.use("/registration", registrationRouter);
router.use("/translations", translationsRouter);
router.use("/bible", bibleRouter);
router.use("/bible", bibleReaderRouter); // Bible reader: chapters, search, related lessons, private study data
router.use("/deep-study", deepStudyRouter); // Deep Study, Commentaries, Study Tools: interlinear, lexicon, cross references, commentaries (AO Lab, reviewed resources only)
router.use("/resources", groupResourcesRouter); // Family/Church Files & Resources (private bucket, signed URLs, members only)
router.use("/circles", circlesRouter);
router.use("/mail", mailRouter); // P2P Mail — internal official correspondence, separate from chat (migration 244)
router.use("/groups", groupsRouter); // Private groups and Communities (migration 245)
router.use(leadershipRouter); // Unified Community Leadership Titles (/leadership/*, migration 265)
router.use(reflectionSharingRouter); // Writer-chosen reflection sharing: Learning Plan sessions + Kingdom Stories (/reflections/*, migration 266)
router.use("/pastoral-care", pastoralCareRouter);
router.use("/account", accountRouter);
router.use(callsRouter); // calls + break rooms (paths differ, handled internally)
router.use("/connections", connectionsRouter);
router.use("/feedback", feedbackRouter);
router.use(churchesRouter); // church + members + grove + cohorts + announcements (paths differ, handled internally)
router.use(churchCallsRouter); // Church Calls — live under /churches/:churchId/calls and /churches/calls/:callId (paths differ, handled internally)
router.use(churchStudiesRouter); // Custom Studies (Church) — live under /churches/:churchId/studies and /churches/studies/:studyId (paths differ, handled internally)
router.use(churchStudyPlansRouter); // Custom Study Plans (Church) — ordered arrangements of EXISTING p2p_lessons, live under /churches/:churchId/study-plans and /churches/study-plans/:planId (paths differ, handled internally)
router.use(contactRouter); // Contact P2P Global — peer messages + admin inbox (paths differ, handled internally)
router.use(officialMessagesRouter); // Admin → User official "P2P Global" messages (paths differ, handled internally)
router.use(pushRouter); // Push notification device-token registration (paths differ, handled internally)
router.use("/family", familyRouter);
router.use("/family", familyWorshipRouter); // worship sessions live under /family/worship/* (paths differ, handled internally)
router.use("/family", familyStudiesRouter); // Custom Studies (Family) — live under /family/:familyId/studies and /family/studies/:studyId (paths differ, handled internally)
router.use("/family", familyStudyPlansRouter); // Custom Study Plans (Family) — ordered arrangements of EXISTING p2p_lessons, live under /family/:familyId/study-plans, /family/study-plans/:planId, and /family/:familyId/study-source (paths differ, handled internally)
router.use("/learning/attachments", learningAttachmentsRouter); // Handwriting, photos, PDFs on Comprehensive Check answers (migration 218) — drafts owner-only, frozen copies follow their answer
router.use("/learning/centre", learningCentreRouter); // Learning Centre — one read-only view of my Comprehensive Checks across core, stories, family, church
router.use("/learning/work", lessonWorkRouter); // Reflections + assignments on custom lessons (migration 201) — private-by-default reflections, attempts, reviews
router.use("/learning", groupLearningRouter); // Group Learning (Family + Church, migration 199) — central P2P library references, journeys, group progress
router.use(youtubeEmbedRouter); // GET /youtube-embed — real HTTPS-origin page for the mobile YouTube WebView (see file for why)

export default router;
