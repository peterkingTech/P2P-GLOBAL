import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import { audit } from "../lib/adminIdentity";
import { signPaths } from "../lib/missionsNet";
import { CATEGORIES, CONTINENTS, cleanSegments, resolveAudience } from "../lib/broadcastAudience";
import { kickBroadcasts } from "../lib/broadcastDispatch";

// Official P2P announcements & broadcasts (owner brief 2026-12-15; migration 282). Mounted at /broadcasts.
// Admin Announcement Centre: write, add photos / videos / links, choose who receives it (audience segments), preview the
// unique recipients, choose Notification and/or P2P Mail, confirm, publish now or schedule; cancel, withdraw, edit,
// pin; delivery report. Permissions (audit 2026-12-15): only super_admin and admin_marketing may publish (worldwide);
// admin_help may read records. Regional sending waits until admin accounts carry a region. Every action is audited.
// No advertising, sponsored content or paid reach — ever (docs/no-advertising.md).

type Req = Request<Record<string, string>> & { me?: string };
const router = Router();
const bad = (res: Response, msg: string, code = 400) => res.status(code).json({ error: msg });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const notReady = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|Could not find the table/i.test(e.message ?? ""));
const NOT_READY = "Announcements open with the next update.";
const LARGE = 1000; // extra confirmation above this many people

const readers = [requireAdmin, requireRole("admin_marketing", "admin_help")] as const;
const publishers = [requireAdmin, requireRole("admin_marketing")] as const;
const actor = (req: Request) => ((req as any).adminUserId as string | undefined) ?? null;
const role = (req: Request) => ((req as any).adminRole as string | undefined) ?? null;
async function event(id: string, a: string | null, action: string, detail: Record<string, unknown> = {}) {
  try { await db.from("p2p_broadcast_events").insert({ broadcast_id: id, actor_id: a, action, detail }); } catch { /* never blocks */ }
}

function cleanMedia(raw: unknown, adminId: string | null) {
  if (!Array.isArray(raw) || !adminId) return [];
  return raw.slice(0, 10).filter((m: any) => (m?.type === "image" || m?.type === "video") && typeof m?.path === "string" && m.path.startsWith(`${adminId}/`))
    .map((m: any) => ({ type: m.type, path: m.path, width: Number(m.width) || null, height: Number(m.height) || null }));
}
function cleanLinks(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 10).map((l: any) => {
    const url = str(l?.url, 400);
    try { const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`); return u.protocol.startsWith("http") ? { label: str(l?.label, 80) || u.hostname, url: u.toString() } : null; } catch { return null; }
  }).filter(Boolean);
}
function fields(b: any, adminId: string | null) {
  const u: Record<string, unknown> = {};
  if (typeof b.title === "string") u.title = str(b.title, 160);
  if (typeof b.body === "string") u.body = str(b.body, 20000);
  if ("summary" in b) u.summary = str(b.summary, 300) || null;
  if ("media" in b) u.media = cleanMedia(b.media, adminId);
  if ("links" in b) u.links = cleanLinks(b.links);
  if (Array.isArray(b.channels)) { const c = b.channels.filter((x: string) => x === "notification" || x === "mail"); if (c.length) u.channels = [...new Set(c)]; }
  if ("audience" in b) u.audience = cleanSegments(b.audience);
  if (typeof b.kind === "string") u.kind = b.kind === "service" ? "service" : "announcement";
  if (typeof b.pinned === "boolean") u.pinned = b.pinned;
  if (typeof b.important === "boolean") u.important = b.important;
  for (const k of ["scheduledAt", "expiresAt"] as const) if (k in b) {
    const v = b[k]; u[k === "scheduledAt" ? "scheduled_at" : "expires_at"] = typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
  }
  return u;
}
const view = async (b: any, withMedia = true) => {
  const signed = withMedia ? await signPaths((b.media ?? []).map((m: any) => m.path)) : new Map<string, string>();
  return {
    id: b.id, kind: b.kind, title: b.title, body: b.body, summary: b.summary, links: b.links ?? [], channels: b.channels, audience: b.audience,
    media: (b.media ?? []).map((m: any) => ({ type: m.type, url: signed.get(m.path) ?? null, path: m.path, width: m.width, height: m.height })),
    status: b.status, pinned: b.pinned, important: b.important, scheduledAt: b.scheduled_at, expiresAt: b.expires_at,
    publishedAt: b.published_at, withdrawnAt: b.withdrawn_at, withdrawReason: b.withdraw_reason,
    recipientCount: b.recipient_count, audienceSnapshot: b.audience_snapshot, createdAt: b.created_at, updatedAt: b.updated_at,
  };
};

// ═══ Admin ═════════════════════════════════════════════════════════════════════════════════════════════════════
router.get("/admin/meta", ...readers, async (req, res) => {
  const { data: places } = await db.from("p2p_profiles").select("country_code").not("country_code", "is", null).limit(5000);
  const countries = [...new Set((places ?? []).map((p: any) => String(p.country_code).toUpperCase()))].sort();
  const r = role(req);
  return res.json({ categories: CATEGORIES, continents: CONTINENTS, knownCountries: countries, canPublish: r === "super_admin" || r === "admin_marketing" || ((req as any).adminRoles ?? []).includes("admin_marketing") });
});

router.get("/admin/list", ...readers, async (_req, res) => {
  const { data, error } = await db.from("p2p_broadcasts").select("*").order("created_at", { ascending: false }).limit(200);
  if (notReady(error)) return res.json({ ready: false, broadcasts: [] });
  if (error) return bad(res, "Announcements couldn't load.", 500);
  return res.json({ ready: true, broadcasts: await Promise.all((data ?? []).map((b) => view(b, false))) });
});

// Preview: unique people, per segment, overlap removed — computed here, never trusted from the app.
router.post("/admin/preview", ...readers, async (req, res) => {
  const segs = cleanSegments(req.body?.audience);
  if (!segs.length) return res.json({ unique: 0, segments: [], overlapRemoved: 0, inactiveRemoved: 0, large: false });
  try {
    const r = await resolveAudience(segs);
    const { count: members } = await db.from("p2p_profiles").select("id", { count: "exact", head: true });
    return res.json({ unique: r.unique, overlapRemoved: r.overlapRemoved, inactiveRemoved: r.inactiveRemoved, segments: r.segments.map((s) => ({ label: s.label, accounts: s.accounts, people: s.people, noLocation: s.noLocation })),
      large: r.unique >= LARGE || (members ? r.unique / members >= 0.5 : false), shareOfNetwork: members ? Math.round((r.unique / members) * 100) : null });
  } catch { return bad(res, "The audience couldn't be worked out.", 500); }
});

router.post("/admin", ...publishers, async (req, res) => {
  const u = fields(req.body ?? {}, actor(req));
  if (!u.title || String(u.title).length < 3) return bad(res, "Give the announcement a title.");
  const { data, error } = await db.from("p2p_broadcasts").insert({ ...u, created_by: actor(req) }).select("*").single();
  if (notReady(error)) return bad(res, NOT_READY, 503);
  if (error) return bad(res, "The draft couldn't be saved.", 500);
  await event(data.id, actor(req), "created");
  await audit({ adminUserId: actor(req), adminRole: role(req), action: "broadcast_created", targetType: "broadcast", targetId: data.id, detail: { title: data.title } });
  return res.json({ ok: true, broadcast: await view(data) });
});

router.get("/admin/:id", ...readers, async (req, res) => {
  if (!UUID.test(String(req.params.id))) return bad(res, "Not found.", 404);
  const { data: b, error } = await db.from("p2p_broadcasts").select("*").eq("id", String(req.params.id)).maybeSingle();
  if (notReady(error)) return bad(res, NOT_READY, 503);
  if (!b) return bad(res, "Not found.", 404);
  // Delivery report: counts only (no list of people's reading).
  const count = async (col: string, val: string) => (await db.from("p2p_broadcast_recipients").select("user_id", { count: "exact", head: true }).eq("broadcast_id", b.id).eq(col, val)).count ?? 0;
  const [nCreated, nFailed, nPending, mCreated, mFailed, mPending] = await Promise.all([
    count("notification_status", "created"), count("notification_status", "failed"), count("notification_status", "pending"),
    count("mail_status", "created"), count("mail_status", "failed"), count("mail_status", "pending"),
  ]);
  const { data: notes } = await db.from("p2p_notifications").select("read,pushed_at").filter("data->>broadcastId", "eq", b.id).limit(20000);
  const { data: ev } = await db.from("p2p_broadcast_events").select("actor_id,action,detail,created_at").eq("broadcast_id", b.id).order("created_at", { ascending: false }).limit(200);
  const ids = [...new Set((ev ?? []).map((e) => e.actor_id).concat([b.created_by, b.published_by]).filter(Boolean))];
  const { data: ppl } = ids.length ? await db.from("p2p_profiles").select("id,full_name,username").in("id", ids) : { data: [] as any[] };
  const name = new Map((ppl ?? []).map((p: any) => [p.id, p.full_name || p.username || "Admin"]));
  return res.json({
    broadcast: await view(b), createdBy: name.get(b.created_by) ?? null, publishedBy: name.get(b.published_by) ?? null,
    delivery: {
      notification: { created: nCreated, failed: nFailed, queued: nPending, sentToProvider: (notes ?? []).filter((n: any) => n.pushed_at).length, read: (notes ?? []).filter((n: any) => n.read).length },
      mail: { created: mCreated, failed: mFailed, queued: mPending },
    },
    history: (ev ?? []).map((e) => ({ actor: e.actor_id ? name.get(e.actor_id) ?? "Admin" : "P2P", action: e.action, detail: e.detail, at: e.created_at })),
  });
});

router.patch("/admin/:id", ...publishers, async (req, res) => {
  const { data: b } = await db.from("p2p_broadcasts").select("*").eq("id", String(req.params.id)).maybeSingle();
  if (!b) return bad(res, "Not found.", 404);
  if (["sending", "withdrawn"].includes(b.status)) return bad(res, b.status === "sending" ? "It's being sent right now." : "A withdrawn announcement can't be edited.", 409);
  const u = fields(req.body ?? {}, actor(req));
  // Once sent, the audience and channels are history: only the content (title, text, media, links, pin) can change.
  if (b.status === "sent") { delete u.audience; delete u.channels; delete u.scheduled_at; delete u.kind; }
  if (typeof req.body?.pinned === "boolean") u.pinned = req.body.pinned;
  await db.from("p2p_broadcasts").update({ ...u, updated_at: new Date().toISOString() }).eq("id", b.id);
  await event(b.id, actor(req), b.status === "sent" ? "edited_after_sending" : "edited", { fields: Object.keys(u) });
  return res.json({ ok: true });
});

// Publish now or schedule — needs the confirmed unique count the admin saw (and an extra yes for large audiences).
router.post("/admin/:id/publish", ...publishers, async (req, res) => {
  const { data: b } = await db.from("p2p_broadcasts").select("*").eq("id", String(req.params.id)).maybeSingle();
  if (!b) return bad(res, "Not found.", 404);
  if (!["draft", "cancelled"].includes(b.status)) return bad(res, "This announcement has already been sent or scheduled.", 409);
  if (!b.title || !(b.body || (b.media ?? []).length)) return bad(res, "Add a message or media first.");
  const segs = cleanSegments(b.audience);
  if (!segs.length) return bad(res, "Choose who should receive it.");
  const preview = await resolveAudience(segs);
  if (!preview.unique) return bad(res, "Nobody matches this audience.");
  if (Number(req.body?.confirmUnique) !== preview.unique) return bad(res, `The audience changed — it's now ${preview.unique} people. Check the preview and confirm again.`, 409);
  if ((preview.unique >= LARGE) && req.body?.confirmLarge !== true) return bad(res, "This reaches a large part of P2P — confirm the large audience.", 409);
  const later = b.scheduled_at && Date.parse(b.scheduled_at) > Date.now() + 30_000;
  const now = new Date().toISOString();
  // Atomic: only a draft / cancelled row moves on, so a double press can't send twice.
  const { data: moved } = await db.from("p2p_broadcasts").update({ status: later ? "scheduled" : "sending", published_by: actor(req), published_at: later ? null : now, updated_at: now })
    .eq("id", b.id).in("status", ["draft", "cancelled"]).select("id");
  if (!moved?.length) return bad(res, "This announcement has already been sent or scheduled.", 409);
  await event(b.id, actor(req), later ? "scheduled" : "published", { unique: preview.unique, scheduledAt: b.scheduled_at, channels: b.channels });
  await audit({ adminUserId: actor(req), adminRole: role(req), action: later ? "broadcast_scheduled" : "broadcast_published", targetType: "broadcast", targetId: b.id, detail: { unique: preview.unique, audience: segs, channels: b.channels } });
  if (!later) kickBroadcasts();
  return res.json({ ok: true, status: later ? "scheduled" : "sending", unique: preview.unique });
});

router.post("/admin/:id/cancel", ...publishers, async (req, res) => {
  const { data: moved } = await db.from("p2p_broadcasts").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", String(req.params.id)).in("status", ["scheduled", "sending"]).select("id");
  if (!moved?.length) return bad(res, "Only a scheduled (or still sending) announcement can be cancelled.", 409);
  await event(String(req.params.id), actor(req), "cancelled");
  await audit({ adminUserId: actor(req), adminRole: role(req), action: "broadcast_cancelled", targetType: "broadcast", targetId: String(req.params.id) });
  return res.json({ ok: true });
});

router.post("/admin/:id/withdraw", ...publishers, async (req, res) => {
  const reason = str(req.body?.reason, 300);
  if (!reason) return bad(res, "Give a short reason — recipients see that it was withdrawn.");
  const { data: moved } = await db.from("p2p_broadcasts").update({ status: "withdrawn", withdrawn_at: new Date().toISOString(), withdrawn_by: actor(req), withdraw_reason: reason, pinned: false, updated_at: new Date().toISOString() })
    .eq("id", String(req.params.id)).in("status", ["sent", "sending"]).select("id");
  if (!moved?.length) return bad(res, "Only a sent announcement can be withdrawn.", 409);
  await event(String(req.params.id), actor(req), "withdrawn", { reason });
  await audit({ adminUserId: actor(req), adminRole: role(req), action: "broadcast_withdrawn", targetType: "broadcast", targetId: String(req.params.id), reason });
  return res.json({ ok: true });
});

// Saved audiences: criteria only, evaluated fresh every time.
router.get("/admin/audiences/list", ...readers, async (_req, res) => {
  const { data, error } = await db.from("p2p_saved_audiences").select("id,name,criteria,created_at").order("name");
  if (notReady(error)) return res.json({ audiences: [] });
  return res.json({ audiences: (data ?? []).map((a) => ({ id: a.id, name: a.name, criteria: a.criteria, createdAt: a.created_at })) });
});
router.post("/admin/audiences", ...publishers, async (req, res) => {
  const name = str(req.body?.name, 80), criteria = cleanSegments(req.body?.criteria);
  if (name.length < 2 || !criteria.length) return bad(res, "Give the audience a name and at least one group.");
  const { data, error } = await db.from("p2p_saved_audiences").insert({ name, criteria, created_by: actor(req) }).select("id").single();
  if (error) return bad(res, notReady(error) ? NOT_READY : "The audience couldn't be saved.", notReady(error) ? 503 : 500);
  return res.json({ ok: true, id: data.id });
});
router.delete("/admin/audiences/:aid", ...publishers, async (req, res) => {
  await db.from("p2p_saved_audiences").delete().eq("id", String(req.params.aid));
  return res.json({ ok: true });
});
router.get("/admin/people-search", ...readers, async (req, res) => {
  const q = str(req.query.q, 60).replace(/^@/, "").replace(/[%_,()]/g, " ");
  if (q.length < 2) return res.json({ people: [] });
  const { data } = await db.from("p2p_profiles").select("id,full_name,username,country_code").or(`username.ilike.%${q}%,full_name.ilike.%${q}%`).eq("is_official_account", false).limit(12);
  return res.json({ people: (data ?? []).map((p) => ({ id: p.id, name: p.full_name, username: p.username, countryCode: p.country_code })) });
});

// ═══ Members ═══════════════════════════════════════════════════════════════════════════════════════════════════
router.use(async (req: Req, res, next) => {
  const me = await verifyCaller(req);
  if (!me) { bad(res, "Sign in required.", 401); return; }
  req.me = me; next();
});

// Announcements I received (pinned first). Only people who were in the audience can read one.
router.get("/mine", async (req: Req, res) => {
  const { data: rec, error } = await db.from("p2p_broadcast_recipients").select("broadcast_id").eq("user_id", req.me!).limit(500);
  if (notReady(error)) return res.json({ ready: false, announcements: [] });
  const ids = (rec ?? []).map((r) => r.broadcast_id);
  if (!ids.length) return res.json({ ready: true, announcements: [] });
  const { data } = await db.from("p2p_broadcasts").select("*").in("id", ids).in("status", ["sent", "sending", "withdrawn"]).order("pinned", { ascending: false }).order("published_at", { ascending: false });
  const list = [];
  for (const b of data ?? []) {
    if (b.expires_at && Date.parse(b.expires_at) < Date.now()) continue;
    const v = await view(b);
    list.push(b.status === "withdrawn" ? { ...v, body: "", media: [], links: [] } : v);
  }
  return res.json({ ready: true, announcements: list });
});

router.get("/:id", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  const { data: r, error } = await db.from("p2p_broadcast_recipients").select("broadcast_id").eq("broadcast_id", req.params.id).eq("user_id", req.me!).maybeSingle();
  if (notReady(error)) return bad(res, NOT_READY, 503);
  if (!r) return bad(res, "This announcement isn't available.", 404);
  const { data: b } = await db.from("p2p_broadcasts").select("*").eq("id", req.params.id).maybeSingle();
  if (!b) return bad(res, "This announcement isn't available.", 404);
  if (b.status === "withdrawn") return res.json({ announcement: { id: b.id, title: b.title, status: "withdrawn", withdrawReason: b.withdraw_reason, publishedAt: b.published_at } });
  if (b.expires_at && Date.parse(b.expires_at) < Date.now()) return bad(res, "This announcement has expired.", 410);
  return res.json({ announcement: await view(b) });
});

export default router;
