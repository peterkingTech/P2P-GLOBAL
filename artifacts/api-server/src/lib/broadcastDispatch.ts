import { supabaseServiceRole as db } from "./supabase";
import { logger } from "./logger";
import { cleanSegments, resolveAudience } from "./broadcastAudience";
import { findOrCreateOfficialConversation } from "../routes/officialMessages";

// Broadcast delivery (owner brief 2026-12-15 §8–11). One broadcast record, one audience, up to two channels:
//   notification → a p2p_notifications row per person (the existing push dispatcher sends the push and stamps
//                  pushed_at — "sent to the provider", never claimed as "delivered to the device")
//   mail         → an Official Mail message per person from the "announcement" official identity, in that person's
//                  own conversation with P2P (recipients never see each other; replies use the existing flow)
// Reliability: a scheduled broadcast is claimed atomically (scheduled → sending) so it is sent once; the audience is
// resolved ONCE into p2p_broadcast_recipients (primary key broadcast + person = one copy each); batches pick only
// rows still 'pending', so a crash or retry never sends twice. A cancelled / withdrawn broadcast stops between
// batches. Large audiences go in batches (500 notifications, 100 mail messages per run).

const NOTE_BATCH = 500;
const MAIL_BATCH = 100;

async function event(id: string, actor: string | null, action: string, detail: Record<string, unknown> = {}) {
  try { await db.from("p2p_broadcast_events").insert({ broadcast_id: id, actor_id: actor, action, detail }); } catch { /* never blocks */ }
}

async function prepare(b: any) {
  if (b.audience_snapshot) return;
  const r = await resolveAudience(cleanSegments(b.audience));
  for (let i = 0; i < r.userIds.length; i += 1000) {
    const rows = r.userIds.slice(i, i + 1000).map((user_id) => ({
      broadcast_id: b.id, user_id,
      notification_status: b.channels.includes("notification") ? "pending" : "skipped",
      mail_status: b.channels.includes("mail") ? "pending" : "skipped",
    }));
    const { error } = await db.from("p2p_broadcast_recipients").upsert(rows, { onConflict: "broadcast_id,user_id", ignoreDuplicates: true });
    if (error) throw error;
  }
  const snapshot = { unique: r.unique, overlapRemoved: r.overlapRemoved, inactiveRemoved: r.inactiveRemoved, segments: r.segments.map((s) => ({ label: s.label, accounts: s.accounts, people: s.people, noLocation: s.noLocation })) };
  await db.from("p2p_broadcasts").update({ recipient_count: r.unique, audience_snapshot: snapshot, updated_at: new Date().toISOString() }).eq("id", b.id);
  await event(b.id, null, "audience_resolved", { unique: r.unique });
  b.audience_snapshot = snapshot;
}

async function stillSending(id: string) {
  const { data } = await db.from("p2p_broadcasts").select("status").eq("id", id).maybeSingle();
  return data?.status === "sending";
}

async function sendNotifications(b: any) {
  const { data: rows } = await db.from("p2p_broadcast_recipients").select("user_id").eq("broadcast_id", b.id).eq("notification_status", "pending").limit(NOTE_BATCH);
  if (!rows?.length) return 0;
  const preview = (b.summary || String(b.body ?? "").replace(/[#*_>\-]/g, " ").replace(/\s+/g, " ").trim()).slice(0, 180) || "Tap to read.";
  const { data: made, error } = await db.from("p2p_notifications").insert(rows.map((r) => ({
    user_id: r.user_id, title: b.title, message: preview,
    notification_type: b.kind === "service" ? "p2p_service_notice" : "p2p_announcement",
    data: { broadcastId: b.id, important: !!b.important, pinned: !!b.pinned, from: "P2P Global" },
  }))).select("id,user_id");
  if (error) {
    await db.from("p2p_broadcast_recipients").update({ notification_status: "failed", error: error.message.slice(0, 300) }).eq("broadcast_id", b.id).in("user_id", rows.map((r) => r.user_id));
    return rows.length;
  }
  for (const m of made ?? []) await db.from("p2p_broadcast_recipients").update({ notification_status: "created", notification_id: m.id }).eq("broadcast_id", b.id).eq("user_id", m.user_id);
  return rows.length;
}

let officialAnnouncer: string | null = null;
async function sendMail(b: any) {
  const { data: rows } = await db.from("p2p_broadcast_recipients").select("user_id").eq("broadcast_id", b.id).eq("mail_status", "pending").limit(MAIL_BATCH);
  if (!rows?.length) return 0;
  if (!officialAnnouncer) {
    const { data } = await db.from("p2p_profiles").select("id").eq("is_official_account", true).eq("official_account_type", "announcement").maybeSingle();
    officialAnnouncer = data?.id ?? null;
  }
  if (!officialAnnouncer) {
    await db.from("p2p_broadcast_recipients").update({ mail_status: "failed", error: "Official announcement account not configured" }).eq("broadcast_id", b.id).eq("mail_status", "pending");
    return rows.length;
  }
  const body = `${String(b.body ?? "").slice(0, 1900)}${String(b.body ?? "").length > 1900 ? "…\n\nOpen the full announcement in P2P." : ""}`;
  for (const r of rows) {
    if (r.user_id === officialAnnouncer) { await db.from("p2p_broadcast_recipients").update({ mail_status: "skipped" }).eq("broadcast_id", b.id).eq("user_id", r.user_id); continue; }
    try {
      const conversationId = await findOrCreateOfficialConversation(officialAnnouncer, r.user_id);
      const { data: msg, error } = await db.from("p2p_messages").insert({
        conversation_id: conversationId, sender_id: officialAnnouncer, body: body || b.title, subject: b.title.slice(0, 200),
        department: "feedback_suggestions", sent_by_admin_id: b.published_by,
      }).select("id").single();
      if (error) throw error;
      await db.from("p2p_broadcast_recipients").update({ mail_status: "created", mail_message_id: msg.id }).eq("broadcast_id", b.id).eq("user_id", r.user_id);
    } catch (e: any) {
      await db.from("p2p_broadcast_recipients").update({ mail_status: "failed", error: String(e?.message ?? e).slice(0, 300) }).eq("broadcast_id", b.id).eq("user_id", r.user_id);
    }
  }
  return rows.length;
}

let running = false;
export async function runBroadcasts() {
  if (running) return;
  running = true;
  try {
    // Due scheduled broadcasts: claim each once (only one server can move it to 'sending').
    const now = new Date().toISOString();
    const { data: due, error } = await db.from("p2p_broadcasts").select("id").eq("status", "scheduled").lte("scheduled_at", now).limit(10);
    if (error) return; // tables not there yet (migration 282) — nothing to do
    for (const d of due ?? []) {
      const { data: claimed } = await db.from("p2p_broadcasts").update({ status: "sending", published_at: now, updated_at: now }).eq("id", d.id).eq("status", "scheduled").select("id");
      if (claimed?.length) await event(d.id, null, "dispatch_started", { scheduled: true });
    }
    const { data: sending } = await db.from("p2p_broadcasts").select("*").eq("status", "sending").limit(5);
    for (const b of sending ?? []) {
      try {
        if (b.expires_at && Date.parse(b.expires_at) < Date.now()) {
          await db.from("p2p_broadcasts").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", b.id).eq("status", "sending");
          await event(b.id, null, "expired_before_sending");
          continue;
        }
        await prepare(b);
        let worked = 0;
        for (let i = 0; i < 20; i++) {
          if (!(await stillSending(b.id))) break;
          const n = (b.channels.includes("notification") ? await sendNotifications(b) : 0) + (b.channels.includes("mail") ? await sendMail(b) : 0);
          worked += n;
          if (!n) break;
        }
        const { count } = await db.from("p2p_broadcast_recipients").select("user_id", { count: "exact", head: true }).eq("broadcast_id", b.id).or("notification_status.eq.pending,mail_status.eq.pending");
        if ((count ?? 0) === 0 && (await stillSending(b.id))) {
          await db.from("p2p_broadcasts").update({ status: "sent", updated_at: new Date().toISOString() }).eq("id", b.id).eq("status", "sending");
          await event(b.id, null, "dispatch_finished", { recipients: b.recipient_count });
        }
        if (worked) logger.info({ broadcastId: b.id, worked }, "broadcast batch sent");
      } catch (e: any) {
        logger.warn({ broadcastId: b.id, err: String(e?.message ?? e) }, "broadcast dispatch error");
        await event(b.id, null, "dispatch_error", { error: String(e?.message ?? e).slice(0, 300) });
      }
    }
  } finally { running = false; }
}
export function kickBroadcasts() { setImmediate(() => { void runBroadcasts(); }); }
