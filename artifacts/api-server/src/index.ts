// Must stay the first import: validates the backend target before any module
// creates a Supabase client (no-op for production).
import "./lib/envGuard";
import cron from "node-cron";
import app from "./app";
import { logger } from "./lib/logger";
import { detectInactiveUsers, escalateCrisisCalls } from "./lib/pastoralCare";
import { sweepBreakRooms } from "./lib/breakRooms";
import { cleanupVerificationFiles } from "./lib/verificationCleanup";
import { generateWeeklyReportDrafts, notifyAdminsToSubmitReports, flagOverdueReports, sendSuperAdminDailyDigest } from "./lib/adminReports";
import { publishScheduledAnnouncements } from "./lib/churchAnnouncements";
import { flagOverdueContactMessages } from "./lib/contactOverdue";
import { dispatchPendingPushes } from "./lib/pushDispatch";
import { sendDueChurchCallReminders } from "./lib/churchCallReminders";
import { sweepUnansweredCalls } from "./lib/callSweep";
import { sweep as sweepAdminNotifications } from "./lib/adminNotifications";
import { processScheduledDeletions } from "./lib/accountDeletion";
import { runStudioScheduler } from "./lib/studio/runtime";
import { refreshYouVersionNames, syncYouVersion } from "./lib/bibleProviders/youversionSync";
import { sweepLiveAudio } from "./lib/voices/synth";
import { runMusicQueue } from "./lib/music/mixer";
import { runBroadcasts } from "./lib/broadcastDispatch";
import { retryFailedTranslations } from "./lib/translationEngine";

// Translation calls fail silently into an English fallback (see
// curriculum.ts's GET /lessons/:lessonId) by design — a missing key would
// otherwise go unnoticed until a user happens to trigger a translation.
// This just makes that state visible in the deploy logs at startup.
if (process.env.ANTHROPIC_API_KEY) {
  logger.info("ANTHROPIC_API_KEY is set — translation engine ready");
} else {
  logger.warn("ANTHROPIC_API_KEY is not set — all translations will fall back to English");
}

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

// YouVersion Bibles (owner 2026-11-19): every Bible licensed to the key shows in P2P, withdrawn ones hide.
// 90 s after start, then hourly (a few Bibles per run — the key's request allowance is shared with readers).
// YOUVERSION_AUTO_SYNC=off stops it.
if (process.env.YOUVERSION_AUTO_SYNC !== "off") {
  setTimeout(() => { void syncYouVersion(); }, 90_000).unref();
  cron.schedule("17 * * * *", () => { void syncYouVersion(); });
} else {
  // Sync off (localhost): still show YouVersion's familiar abbreviations (a few list calls, nothing written).
  setTimeout(() => { void refreshYouVersionNames(); }, 20_000).unref();
}

// Live-only voices (9jaLingo): delete delivered clips older than 20 minutes (timers do it too; this catches restarts).
cron.schedule("41 * * * *", () => { void sweepLiveAudio(); });

// Gospel music on Reels: add queued songs to published videos (no-op unless MUSIC_ENABLED=true + token).
cron.schedule("*/1 * * * *", () => { void runMusicQueue(); });

// Official announcements: scheduled ones go out when due; sending ones continue in batches (no-op before migration 282).
cron.schedule("*/1 * * * *", () => { void runBroadcasts(); });

// Publishing Studio — runs scheduled publish/unpublish/archive jobs. No-op
// unless STUDIO_SCHEDULER_ENABLED=true (set only after migration 188 is
// applied); claims are atomic, so several instances are safe.
cron.schedule("*/1 * * * *", async () => {
  const result = await runStudioScheduler();
  if (result?.claimed) logger.info(result, "Studio scheduler run complete");
});

// Elijah Protocol + Dormant Seed pastoral care — daily inactivity scan.
cron.schedule("0 6 * * *", async () => {
  logger.info("Running pastoral care check...");
  try {
    const result = await detectInactiveUsers();
    logger.info(result, "Pastoral care check complete");
  } catch (err) {
    logger.error({ err }, "Pastoral care check failed");
  }
});

// Break Rooms — auto-end rooms past the 3 hour cap or abandoned by their
// host for 5+ minutes. Runs every 5 minutes since that's the finer of the
// two thresholds this sweep enforces.
cron.schedule("*/5 * * * *", async () => {
  try {
    const result = await sweepBreakRooms();
    if (result.endedForTimeLimit || result.endedForAbandonment) {
      logger.info(result, "Break Rooms sweep ended rooms");
    }
  } catch (err) {
    logger.error({ err }, "Break Rooms sweep failed");
  }
});

// Crisis calls — escalate anything still ringing after 5 minutes. Runs every
// minute since that threshold is exact, not a coarse cap like the sweeps above.
cron.schedule("*/1 * * * *", async () => {
  try {
    const result = await escalateCrisisCalls();
    if (result.escalated) {
      logger.warn(result, "Crisis calls escalated to church admin");
    }
  } catch (err) {
    logger.error({ err }, "Crisis call escalation sweep failed");
  }
});

// Admin Centre notifications — detect what needs administrative attention in every module, resolve what was
// handled, and remind about what is overdue (lib/adminNotifications). Every minute; never from page rendering.
cron.schedule("*/1 * * * *", async () => {
  try {
    const r = await sweepAdminNotifications();
    if (r.created || r.resolved || r.reminded) logger.info(r, "Admin notifications sweep");
  } catch (err) {
    logger.error({ err }, "Admin notifications sweep failed");
  }
});

// Unanswered 1:1 calls — settle any call still ringing 45s after it started
// when neither phone was alive to do it (see lib/callSweep.ts). Every 15s
// (node-cron's seconds field) so a caller never waits long for "No answer".
cron.schedule("*/15 * * * * *", async () => {
  try {
    const result = await sweepUnansweredCalls();
    if (result.settled) logger.info(result, "Unanswered calls settled");
  } catch (err) {
    logger.error({ err }, "Unanswered call sweep failed");
  }
});

// Permanent account deletion — runs requests whose 14-day grace period has
// passed (lib/accountDeletion.ts). Resumable and idempotent; a no-op unless
// ACCOUNT_DELETION_ENABLED=true.
cron.schedule("*/15 * * * *", async () => {
  try {
    const result = await processScheduledDeletions();
    if (Object.values(result).some((n) => n > 0)) logger.info(result, "Scheduled account deletions processed");
  } catch (err) {
    logger.error({ err }, "Scheduled account deletion run failed");
  }
});

// Identity verification — delete approved applicants' submitted selfie/video
// once their 48h post-decision retention window has passed.
cron.schedule("0 */6 * * *", async () => {
  try {
    const result = await cleanupVerificationFiles();
    if (result.deleted || result.failed) {
      logger.info(result, "Verification file cleanup complete");
    }
  } catch (err) {
    logger.error({ err }, "Verification file cleanup failed");
  }
});

// Admin weekly report drafts — every Sunday 20:00 UTC. Pre-generates an
// unsubmitted report (real computed stats, empty notes) per active admin for
// the week that just ended, then notifies them it's ready.
cron.schedule("0 20 * * 0", async () => {
  try {
    const drafts = await generateWeeklyReportDrafts();
    const notified = await notifyAdminsToSubmitReports();
    logger.info({ ...drafts, ...notified }, "Weekly admin report drafts generated");
  } catch (err) {
    logger.error({ err }, "Weekly admin report draft generation failed");
  }
});

// Overdue admin reports — every Monday 09:00 UTC. Anything still unsubmitted
// from Sunday's draft generation gets flagged to supervisors/super admin.
cron.schedule("0 9 * * 1", async () => {
  try {
    const result = await flagOverdueReports();
    if (result.overdue) logger.warn(result, "Overdue admin reports flagged");
  } catch (err) {
    logger.error({ err }, "Overdue admin report check failed");
  }
});

// Church announcements — publish anything scheduled whose publish_at has
// passed. Runs every 5 minutes, matching the Break Rooms sweep's cadence.
cron.schedule("*/5 * * * *", async () => {
  try {
    const result = await publishScheduledAnnouncements();
    if (result.published) logger.info(result, "Scheduled church announcements published");
  } catch (err) {
    logger.error({ err }, "Church announcement publish sweep failed");
  }
});

// Super Admin daily digest — every day 08:00 UTC.
cron.schedule("0 8 * * *", async () => {
  try {
    const result = await sendSuperAdminDailyDigest();
    logger.info(result, "Super Admin daily digest sent");
  } catch (err) {
    logger.error({ err }, "Super Admin daily digest failed");
  }
});

// Failed translations — automatic retry every 20 minutes, a few at a time (owner 2026-12-10). Stops by itself when
// Azure is busy or this month's free allowance is used up; results are published straight away (owner 2026-12-10).
cron.schedule("7,27,47 * * * *", async () => {
  try {
    const result = await retryFailedTranslations();
    if (result.tried || result.closed) logger.info(result, "Translation retry run");
  } catch (err) {
    logger.error({ err }, "Translation retry run failed");
  }
});

// Contact P2P Global — hourly overdue-message sweep (unread 24h+).
cron.schedule("0 * * * *", async () => {
  try {
    const result = await flagOverdueContactMessages();
    if (result.overdue) logger.warn(result, "Overdue Contact P2P Global messages flagged");
  } catch (err) {
    logger.error({ err }, "Contact P2P Global overdue sweep failed");
  }
});

// Push notification dispatch — every minute, matching the crisis-call
// escalation sweep's cadence. Turns any p2p_notifications row not yet
// pushed into device deliveries via Expo's push relay.
cron.schedule("*/1 * * * *", async () => {
  try {
    const result = await dispatchPendingPushes();
    if (result.notifications) logger.info(result, "Push dispatch tick");
  } catch (err) {
    logger.error({ err }, "Push dispatch failed");
  }
});

// Church Call reminders — Stage 3. Same once-a-minute cadence and same
// idempotent-update dedup shape as publishScheduledAnnouncements() above.
cron.schedule("*/1 * * * *", async () => {
  try {
    const result = await sendDueChurchCallReminders();
    if (result.reminded) logger.info(result, "Church Call reminders sent");
  } catch (err) {
    logger.error({ err }, "Church Call reminder sweep failed");
  }
});
