import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import { activeAccount, audit } from "../lib/adminIdentity";
import { UUID, notReady, accountRole, myAccounts, logActivity, notify, accountOwners, signPaths, publicProfile } from "../lib/missionsNet";

// Mission Spotlights — mounted at /missions/spotlights (owner brief 2026-12-14 "Mission Spotlight Account Creation";
// migration 281, needs 274 + 277). A Spotlight is a mission profile with is_spotlight = true: posts, media, projects,
// collections, followers, collaborations and account administrators are the existing Missions ones (missionsNetwork.ts).
//
// Rules, all enforced HERE:
//   • Members create Spotlights only for themselves, a P2P church they pastor, or a mission account they own/administer.
//   • Only P2P administrators create P2P-curated Spotlights for people/organisations who are not (yet) on P2P.
//   • Curated ≠ verified. Verification only through an explicit P2P decision (admin_verification / super_admin).
//   • Ownership changes only through an approved claim (admin review); administrators never become owners.
//   • Contact details are private unless the managers choose to show them.
//   • Every sensitive action → account activity history (+ the Admin Centre audit for admin actions).

const router = Router();
type Req = Request<Record<string, string>> & { me?: string };
const bad = (res: Response, msg: string, code = 400) => res.status(code).json({ error: msg });
const fail = (res: Response, e: any, msg = "Something went wrong.") =>
  notReady(e) ? res.status(503).json({ error: "Mission Spotlights open with the next update.", ready: false }) : res.status(500).json({ error: msg });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const cc = (v: unknown) => (typeof v === "string" && /^[A-Za-z]{2}$/.test(v.trim()) ? v.trim().toUpperCase() : null);

export const SPOTLIGHT_KINDS = ["individual", "church", "ministry", "organisation", "movement"] as const;
const SOCIAL_KEYS = ["facebook", "instagram", "youtube", "x", "tiktok", "linkedin", "other"];
const REPORT_REASONS = ["inaccurate", "impersonation", "unauthorised", "copyright", "endorsement", "inappropriate", "other"];
/** People in the Admin Centre who may curate Spotlights (super_admin always). */
export const SPOTLIGHT_ADMIN_ROLES = ["admin_content", "admin_verification", "admin_moderation"];

async function isSpotlightAdmin(userId: string) {
  const roles = new Set<string>();
  try { for (const r of (await activeAccount(userId))?.roles ?? []) roles.add(r); } catch { /* no admin account */ }
  const { data } = await db.from("p2p_profiles").select("role").eq("id", userId).maybeSingle();
  if (data?.role) roles.add(data.role);
  return roles.has("super_admin") || SPOTLIGHT_ADMIN_ROLES.some((r) => roles.has(r));
}

function url(v: unknown) {
  const s = str(v, 200);
  if (!s) return null;
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try { const u = new URL(withScheme); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; }
}
function socialLinks(v: unknown) {
  const out: Record<string, string> = {};
  if (v && typeof v === "object") for (const k of SOCIAL_KEYS) { const u = url((v as any)[k]); if (u) out[k] = u; }
  return out;
}
const strList = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);

/** Spotlight fields from a request body (only what was sent). */
function spotlightFields(b: any, forCreate = false): Record<string, unknown> {
  const u: Record<string, unknown> = {};
  const has = (k: string) => forCreate || k in b;
  if (typeof b.name === "string" && b.name.trim().length >= 2) u.name = str(b.name, 120);
  if (has("description")) u.description = str(b.description, 2000) || null;
  if (has("biography")) u.biography = str(b.biography, 6000) || null;
  if (has("vision")) u.vision = str(b.vision, 2000) || null;
  if (has("focus")) u.focus = strList(b.focus, 10, 60);
  if (has("areas")) u.areas = strList(b.areas, 20, 80);
  if (has("countryCode")) u.country_code = cc(b.countryCode);
  if (has("region")) u.region = str(b.region, 80) || null;
  if (has("website")) u.website = url(b.website);
  if (has("socialLinks")) u.social_links = socialLinks(b.socialLinks);
  if (has("yearEstablished")) { const y = Number(b.yearEstablished); u.year_established = Number.isInteger(y) && y >= 30 && y <= new Date().getFullYear() ? y : null; }
  if (has("contactEmail")) { const e = str(b.contactEmail, 200); u.contact_email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null; }
  if (has("contactPhone")) u.contact_phone = str(b.contactPhone, 40).replace(/[^\d+()\-\s]/g, "") || null;
  if (typeof b.contactPublic === "boolean") u.contact_public = b.contactPublic;
  return u;
}

/** What the app shows for a Spotlight. Contact details only when public or for people who manage it. */
function spotlightView(p: any, signed: Map<string, string>, canSeePrivate: boolean) {
  const showContact = canSeePrivate || p.contact_public;
  return {
    ...publicProfile(p, signed),
    isSpotlight: !!p.is_spotlight,
    management: p.management ?? "owner_managed",
    curated: p.management === "p2p_curated",
    status: p.spotlight_status ?? "draft",
    publishedAt: p.spotlight_published_at ?? null,
    coverUrl: p.cover_path ? signed.get(p.cover_path) ?? null : null,
    biography: p.biography ?? null,
    vision: p.vision ?? null,
    yearEstablished: p.year_established ?? null,
    socialLinks: p.social_links ?? {},
    areas: p.areas ?? [],
    attribution: p.attribution ?? null,
    featured: !!p.is_featured,
    contact: showContact ? { email: p.contact_email ?? null, phone: p.contact_phone ?? null, public: !!p.contact_public } : null,
    hiddenReason: canSeePrivate ? p.hidden_reason ?? null : undefined,
  };
}
const mediaPaths = (rows: any[]) => rows.flatMap((p) => [p.logo_path, p.cover_path]).filter(Boolean);

/** Ready for Mission Spotlights? (the required fields of the brief, part 4) */
function missingForPublish(p: any): string[] {
  const m: string[] = [];
  if (!p.name || p.name.trim().length < 2) m.push("name");
  if (!p.description) m.push("short description");
  if (!p.country_code) m.push("country");
  if (!p.logo_path) m.push("profile image or logo");
  return m;
}

/** Possible duplicates: Spotlights / profiles with the same name (and type). */
async function possibleDuplicates(name: string, kind: string, excludeId?: string) {
  const clean = name.replace(/[%,()]/g, " ").trim();
  if (clean.length < 2) return [];
  const { data } = await db.from("p2p_mission_profiles").select("id,name,kind,country_code,is_spotlight,management").ilike("name", clean).eq("kind", kind).is("archived_at", null).limit(5);
  return (data ?? []).filter((d: any) => d.id !== excludeId).map((d: any) => ({ id: d.id, name: d.name, kind: d.kind, countryCode: d.country_code, isSpotlight: !!d.is_spotlight, curated: d.management === "p2p_curated" }));
}

// ═══════════════════════════════ Admin Centre (P2P administrators) ═══════════════════════════════════════════════
// Declared first so /admin/* never reaches the member routes below. Admin sessions via requireAdmin.
const spotAdmin = [requireAdmin, requireRole(...SPOTLIGHT_ADMIN_ROLES)] as const;
const verifyAdmin = [requireAdmin, requireRole("admin_verification")] as const;
const actor = (req: Request) => ((req as any).adminUserId as string | undefined) ?? null;
const adminAudit = (req: Request, action: string, targetId: string, reason?: string | null, detail?: Record<string, unknown>) =>
  audit({ adminUserId: actor(req), adminRole: (req as any).adminRole ?? null, sessionId: (req as any).adminSessionId ?? null, action, targetType: "mission_spotlight", targetId, reason: reason ?? null, detail });

router.get("/admin/overview", ...spotAdmin, async (_req, res) => {
  try {
    const [all, claims, reports, verif] = await Promise.all([
      db.from("p2p_mission_profiles").select("*").eq("is_spotlight", true).is("archived_at", null).order("updated_at", { ascending: false }).limit(300),
      db.from("p2p_mission_spotlight_claims").select("id", { count: "exact", head: true }).eq("status", "pending"),
      db.from("p2p_mission_spotlight_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
      db.from("p2p_mission_profiles").select("id", { count: "exact", head: true }).eq("is_spotlight", true).eq("verification_status", "pending"),
    ]);
    if (all.error) return fail(res, all.error);
    const signed = await signPaths(mediaPaths(all.data ?? []));
    return res.json({ ready: true, spotlights: (all.data ?? []).map((p: any) => spotlightView(p, signed, true)), pendingClaims: claims.count ?? 0, openReports: reports.count ?? 0, pendingVerifications: verif.count ?? 0 });
  } catch (e) { return fail(res, e); }
});

// Create a P2P-curated Spotlight for someone who is not (yet) on P2P. Nobody owns it; P2P maintains it.
router.post("/admin/create", ...spotAdmin, async (req, res) => {
  const b = req.body ?? {};
  const kind = String(b.kind ?? "");
  if (!(SPOTLIGHT_KINDS as readonly string[]).includes(kind)) return bad(res, "Choose a profile type.");
  const name = str(b.name, 120);
  if (name.length < 2) return bad(res, "Give the Spotlight a name.");
  try {
    if (b.confirmNotDuplicate !== true) {
      const dups = await possibleDuplicates(name, kind);
      if (dups.length) return res.status(409).json({ error: "A profile with this name already exists. Open it instead, or confirm this is a different person or organisation.", duplicates: dups });
    }
    const fields = spotlightFields(b, true);
    const { data: p, error } = await db.from("p2p_mission_profiles").insert({
      ...fields, kind, name, owner_user_id: null, church_id: null, created_by: actor(req),
      is_spotlight: true, management: "p2p_curated", spotlight_status: "draft", verification_status: "unverified",
      attribution: str(b.attribution, 500) || null, allow_collab_invites: b.allowCollabInvites !== false,
    }).select("*").single();
    if (error) return fail(res, error, "Could not create the Spotlight.");
    await logActivity(p.id, actor(req), "spotlight_created", { detail: { kind, curated: true } });
    await adminAudit(req, "mission_spotlight_create", p.id, null, { kind, name });
    return res.json({ id: p.id });
  } catch (e) { return fail(res, e); }
});

// Edit a P2P-curated Spotlight. Owner-managed Spotlights are edited by their own managers, never here.
router.patch("/admin/:id", ...spotAdmin, async (req, res) => {
  const id = String(req.params.id);
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  try {
    const { data: p, error } = await db.from("p2p_mission_profiles").select("*").eq("id", id).maybeSingle();
    if (error) return fail(res, error);
    if (!p || !p.is_spotlight) return bad(res, "Not found.", 404);
    if (p.management !== "p2p_curated") return bad(res, "This Spotlight is managed by its owner. P2P can change its visibility or verification, not its content.", 403);
    const b = req.body ?? {};
    const u: Record<string, unknown> = { ...spotlightFields(b), updated_at: new Date().toISOString() };
    if (typeof b.attribution === "string") u.attribution = str(b.attribution, 500) || null;
    if (typeof b.logoPath === "string" && b.logoPath.startsWith(`${actor(req)}/`)) u.logo_path = b.logoPath;
    if (typeof b.coverPath === "string" && b.coverPath.startsWith(`${actor(req)}/`)) u.cover_path = b.coverPath;
    if (typeof b.kind === "string" && (SPOTLIGHT_KINDS as readonly string[]).includes(b.kind)) u.kind = b.kind;
    if (p.spotlight_status === "published") { const m = missingForPublish({ ...p, ...u }); if (m.length) return bad(res, `A published Spotlight needs its ${m.join(", ")}.`); }
    const r = await db.from("p2p_mission_profiles").update(u).eq("id", id);
    if (r.error) return fail(res, r.error);
    await logActivity(id, actor(req), "spotlight_updated", { detail: { fields: Object.keys(u).filter((k) => k !== "updated_at"), by: "p2p" } });
    await adminAudit(req, "mission_spotlight_edit", id);
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Visibility: publish / back to draft / hide (with a reason). Hiding is the only way a Spotlight leaves view against
// its managers' wishes, and only P2P can undo it.
router.post("/admin/:id/visibility", ...spotAdmin, async (req, res) => {
  const id = String(req.params.id);
  const status = String(req.body?.status ?? "");
  if (!UUID.test(id) || !["published", "draft", "hidden"].includes(status)) return bad(res, "Choose published, draft or hidden.");
  const reason = str(req.body?.reason, 300) || null;
  if (status === "hidden" && !reason) return bad(res, "Give a reason for hiding it — the managers will see it.");
  try {
    const { data: p, error } = await db.from("p2p_mission_profiles").select("*").eq("id", id).maybeSingle();
    if (error) return fail(res, error);
    if (!p || !p.is_spotlight) return bad(res, "Not found.", 404);
    if (status === "published") { const m = missingForPublish(p); if (m.length) return bad(res, `Add the ${m.join(", ")} before publishing.`); }
    const r = await db.from("p2p_mission_profiles").update({
      spotlight_status: status, hidden_reason: status === "hidden" ? reason : null,
      spotlight_published_at: status === "published" ? p.spotlight_published_at ?? new Date().toISOString() : p.spotlight_published_at,
      updated_at: new Date().toISOString(),
    }).eq("id", id);
    if (r.error) return fail(res, r.error);
    await logActivity(id, actor(req), `spotlight_${status}`, { detail: { by: "p2p", reason } });
    await adminAudit(req, `mission_spotlight_${status}`, id, reason);
    if (status === "hidden") await notify(await accountOwners(id), "Mission Spotlight hidden", `P2P hid ${p.name} from Mission Spotlights: ${reason}`, "mission_account_activity", { profileId: id });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Featured (owner 2026-12-15): an editorial choice by P2P — never automatic, never by popularity. Only published
// Spotlights can be featured; unpublishing or hiding a Spotlight leaves the flag but discovery only lists published ones.
router.post("/admin/:id/featured", ...spotAdmin, async (req, res) => {
  const id = String(req.params.id);
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  const featured = req.body?.featured === true;
  const order = Number.isInteger(req.body?.order) ? Math.max(0, Math.min(999, req.body.order)) : null;
  try {
    const { data: p, error } = await db.from("p2p_mission_profiles").select("id,is_spotlight,spotlight_status,name").eq("id", id).maybeSingle();
    if (error) return fail(res, error);
    if (!p || !p.is_spotlight) return bad(res, "Not found.", 404);
    if (featured && p.spotlight_status !== "published") return bad(res, "Publish the Spotlight before featuring it.");
    const r2 = await db.from("p2p_mission_profiles").update({ is_featured: featured, featured_at: featured ? new Date().toISOString() : null, featured_order: featured ? order : null, updated_at: new Date().toISOString() }).eq("id", id);
    if (r2.error) return fail(res, r2.error);
    await logActivity(id, actor(req), featured ? "spotlight_featured" : "spotlight_unfeatured", { detail: { by: "p2p", order } });
    await adminAudit(req, featured ? "mission_spotlight_featured" : "mission_spotlight_unfeatured", id, null, { order });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Verification — an explicit decision after the P2P verification process. Never automatic, never because P2P made it.
router.post("/admin/:id/verification", ...verifyAdmin, async (req, res) => {
  const id = String(req.params.id);
  const decision = String(req.body?.decision ?? "");
  if (!UUID.test(id) || !["verified", "rejected", "unverified"].includes(decision)) return bad(res, "Choose verified, rejected or unverified.");
  const note = str(req.body?.note, 300) || null;
  if (decision === "verified" && !note) return bad(res, "Record how the identity was verified.");
  try {
    const r = await db.from("p2p_mission_profiles").update({
      verification_status: decision, verified_by: decision === "verified" ? actor(req) : null, verified_at: decision === "verified" ? new Date().toISOString() : null,
    }).eq("id", id).eq("is_spotlight", true);
    if (r.error) return fail(res, r.error);
    await logActivity(id, actor(req), decision === "verified" ? "verified_by_p2p" : decision === "rejected" ? "verification_declined" : "verification_removed", { detail: { note } });
    await adminAudit(req, `mission_spotlight_verification_${decision}`, id, note);
    await notify(await accountOwners(id), decision === "verified" ? "Mission Spotlight verified" : "Mission Spotlight verification updated",
      decision === "verified" ? "P2P verified your Mission Spotlight." : "P2P updated your Mission Spotlight's verification.", "mission_account_activity", { profileId: id });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Invite a P2P team member to help maintain a curated Spotlight (post, edit) — as an ADMINISTRATOR, never an owner.
// They accept with their own login (existing Invitations).
router.post("/admin/:id/curators", ...spotAdmin, async (req, res) => {
  const id = String(req.params.id);
  const who = str(req.body?.user, 80).replace(/^@/, "");
  if (!UUID.test(id) || !who) return bad(res, "Choose a P2P team member.");
  try {
    const { data: p } = await db.from("p2p_mission_profiles").select("id,name,management").eq("id", id).maybeSingle();
    if (!p || p.management !== "p2p_curated") return bad(res, "Only P2P-curated Spotlights take P2P curators. Owner-managed accounts invite their own administrators.", 403);
    const q = UUID.test(who) ? db.from("p2p_profiles").select("id,full_name").eq("id", who) : db.from("p2p_profiles").select("id,full_name").ilike("username", who);
    const { data: u } = await q.maybeSingle();
    if (!u) return bad(res, "No P2P member with that username.", 404);
    if (!(await isSpotlightAdmin(u.id))) return bad(res, "Curators must be P2P administrators.", 403);
    const { data: ex } = await db.from("p2p_mission_profile_managers").select("status").eq("profile_id", id).eq("user_id", u.id).maybeSingle();
    if (ex?.status === "active") return bad(res, "They already help maintain this Spotlight.");
    const r = ex
      ? await db.from("p2p_mission_profile_managers").update({ role: "admin", status: "invited", added_by: actor(req), revoked_at: null, revoked_by: null, updated_at: new Date().toISOString() }).eq("profile_id", id).eq("user_id", u.id)
      : await db.from("p2p_mission_profile_managers").insert({ profile_id: id, user_id: u.id, role: "admin", status: "invited", added_by: actor(req) });
    if (r.error) return fail(res, r.error);
    await notify([u.id], "Help maintain a Mission Spotlight", `You were invited to help maintain ${p.name} for P2P.`, "mission_admin_invite", { profileId: id });
    await logActivity(id, actor(req), "admin_invited", { subjectUserId: u.id, detail: { curator: true } });
    await adminAudit(req, "mission_spotlight_curator_invite", id, null, { userId: u.id });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Revoke someone's delegated access (never the owner — ownership changes only through a claim decision).
router.post("/admin/:id/admins/:userId/revoke", ...spotAdmin, async (req, res) => {
  const id = String(req.params.id), userId = String(req.params.userId);
  const reason = str(req.body?.reason, 300) || null;
  if (!UUID.test(id) || !UUID.test(userId)) return bad(res, "Not found.", 404);
  if (!reason) return bad(res, "Give a reason — it is recorded.");
  try {
    const { data: row } = await db.from("p2p_mission_profile_managers").select("role,status").eq("profile_id", id).eq("user_id", userId).maybeSingle();
    if (!row || row.status === "revoked") return bad(res, "Nothing to revoke.", 404);
    if (row.role === "owner") return bad(res, "Owners can't be removed here.", 403);
    const r = await db.from("p2p_mission_profile_managers").update({ status: "revoked", revoked_at: new Date().toISOString(), revoked_by: actor(req), updated_at: new Date().toISOString() }).eq("profile_id", id).eq("user_id", userId);
    if (r.error) return fail(res, r.error);
    await logActivity(id, actor(req), "admin_revoked", { subjectUserId: userId, detail: { by: "p2p", reason } });
    await adminAudit(req, "mission_spotlight_admin_revoke", id, reason, { userId });
    await notify([userId], "Administrator access ended", "P2P removed your access to a Mission Spotlight.", "mission_admin_update", { profileId: id });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Ownership + administration history: activity, managers, claims, reports.
router.get("/admin/:id/history", ...spotAdmin, async (req, res) => {
  const id = String(req.params.id);
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  try {
    const [act, mgr, cl, rep] = await Promise.all([
      db.from("p2p_mission_profile_activity").select("*").eq("profile_id", id).order("created_at", { ascending: false }).limit(300),
      db.from("p2p_mission_profile_managers").select("user_id,role,status,added_by,created_at,updated_at,revoked_at").eq("profile_id", id),
      db.from("p2p_mission_spotlight_claims").select("*").eq("profile_id", id).order("created_at", { ascending: false }),
      db.from("p2p_mission_spotlight_reports").select("*").eq("profile_id", id).order("created_at", { ascending: false }),
    ]);
    if (act.error) return fail(res, act.error);
    const ids = [...new Set([...(act.data ?? []).flatMap((a: any) => [a.actor_id, a.subject_user_id]), ...(mgr.data ?? []).map((m: any) => m.user_id), ...(cl.data ?? []).flatMap((c: any) => [c.claimant_user_id, c.decided_by])].filter(Boolean))];
    const { data: people } = ids.length ? await db.from("p2p_profiles").select("id,full_name,username").in("id", ids) : { data: [] };
    const nm = new Map((people ?? []).map((p: any) => [p.id, p.full_name ?? p.username ?? "Member"]));
    return res.json({
      activity: (act.data ?? []).map((a: any) => ({ id: a.id, action: a.action, at: a.created_at, actor: nm.get(a.actor_id) ?? null, subject: nm.get(a.subject_user_id) ?? null, detail: a.detail })),
      managers: (mgr.data ?? []).map((m: any) => ({ userId: m.user_id, name: nm.get(m.user_id) ?? "Member", role: m.role, status: m.status, since: m.updated_at ?? m.created_at })),
      claims: (cl.data ?? []).map((c: any) => ({ id: c.id, claimant: nm.get(c.claimant_user_id) ?? "Member", onBehalf: c.on_behalf, status: c.status, at: c.created_at, decidedBy: nm.get(c.decided_by) ?? null, note: c.decision_note })),
      reports: (rep.data ?? []).map((r: any) => ({ id: r.id, reason: r.reason, status: r.status, at: r.created_at, resolution: r.resolution })),
    });
  } catch (e) { return fail(res, e); }
});

// Claims queue.
router.get("/admin/claims", ...spotAdmin, async (_req, res) => {
  try {
    const { data, error } = await db.from("p2p_mission_spotlight_claims").select("*").eq("status", "pending").order("created_at");
    if (error) return fail(res, error);
    const profIds = [...new Set((data ?? []).map((c: any) => c.profile_id))];
    const userIds = [...new Set((data ?? []).map((c: any) => c.claimant_user_id))];
    const churchIds = [...new Set((data ?? []).map((c: any) => c.church_id).filter(Boolean))];
    const [profs, users, churches] = await Promise.all([
      profIds.length ? db.from("p2p_mission_profiles").select("id,name,kind,management").in("id", profIds) : Promise.resolve({ data: [] as any[] }),
      userIds.length ? db.from("p2p_profiles").select("id,full_name,username,email").in("id", userIds) : Promise.resolve({ data: [] as any[] }),
      churchIds.length ? db.from("p2p_churches").select("id,name").in("id", churchIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    const P = new Map((profs.data ?? []).map((p: any) => [p.id, p])), U = new Map((users.data ?? []).map((u: any) => [u.id, u])), C = new Map((churches.data ?? []).map((c: any) => [c.id, c.name]));
    return res.json({ claims: (data ?? []).map((c: any) => ({
      id: c.id, at: c.created_at, onBehalf: c.on_behalf, relationship: c.relationship, evidence: c.evidence, contactEmail: c.contact_email, contactPhone: c.contact_phone,
      church: c.church_id ? { id: c.church_id, name: C.get(c.church_id) ?? "Church" } : null,
      spotlight: P.get(c.profile_id) ? { id: c.profile_id, name: P.get(c.profile_id).name, kind: P.get(c.profile_id).kind } : { id: c.profile_id, name: "Spotlight", kind: null },
      claimant: { id: c.claimant_user_id, name: U.get(c.claimant_user_id)?.full_name ?? "Member", username: U.get(c.claimant_user_id)?.username ?? null, email: U.get(c.claimant_user_id)?.email ?? null },
    })) });
  } catch (e) { return fail(res, e); }
});

// Decide a claim. Approval makes the claimant the OWNER of the existing Spotlight (no new profile, no new account).
router.post("/admin/claims/:claimId", ...spotAdmin, async (req, res) => {
  const claimId = String(req.params.claimId);
  const approve = req.body?.approve === true;
  const note = str(req.body?.note, 1000) || null;
  if (!UUID.test(claimId)) return bad(res, "Not found.", 404);
  if (!note) return bad(res, "Record why — the claimant sees the outcome and the note is kept in the history.");
  try {
    const { data: c, error } = await db.from("p2p_mission_spotlight_claims").select("*").eq("id", claimId).maybeSingle();
    if (error) return fail(res, error);
    if (!c || c.status !== "pending") return bad(res, "This claim was already decided.", 409);
    const { data: p } = await db.from("p2p_mission_profiles").select("*").eq("id", c.profile_id).maybeSingle();
    if (!p || p.archived_at) return bad(res, "The Spotlight no longer exists.", 404);
    const now = new Date().toISOString();
    if (approve) {
      if (p.management !== "p2p_curated") return bad(res, "This Spotlight already has an owner. Ownership can't be changed through a claim.", 409);
      const u: Record<string, unknown> = { management: "owner_managed", updated_at: now };
      // "self" links the individual Spotlight to the claimant as THEIR profile; a representative ("organisation") of a
      // person manages it through the owner row only (owner_user_id stays empty — migration 281 identity rule).
      if (c.on_behalf === "self") {
        if (p.kind !== "individual") return bad(res, "A personal claim only fits an individual Spotlight.");
        const { data: other } = await db.from("p2p_mission_profiles").select("id").eq("owner_user_id", c.claimant_user_id).eq("kind", "individual").is("archived_at", null).maybeSingle();
        if (other) return bad(res, "The claimant already has their own individual mission profile. Reject this claim, or ask them to archive that profile first — two individual profiles for one person aren't allowed.", 409);
        u.owner_user_id = c.claimant_user_id;
      }
      if (c.on_behalf === "church" && c.church_id) {
        const { data: linked } = await db.from("p2p_mission_profiles").select("id").eq("church_id", c.church_id).is("archived_at", null).maybeSingle();
        if (linked && linked.id !== p.id) return bad(res, "That P2P church already has its own mission profile.", 409);
        u.church_id = c.church_id;
      }
      const r1 = await db.from("p2p_mission_profiles").update(u).eq("id", p.id).eq("management", "p2p_curated");
      if (r1.error) return fail(res, r1.error);
      const { data: ex } = await db.from("p2p_mission_profile_managers").select("user_id").eq("profile_id", p.id).eq("user_id", c.claimant_user_id).maybeSingle();
      const r2 = ex
        ? await db.from("p2p_mission_profile_managers").update({ role: "owner", status: "active", added_by: actor(req), revoked_at: null, revoked_by: null, updated_at: now }).eq("profile_id", p.id).eq("user_id", c.claimant_user_id)
        : await db.from("p2p_mission_profile_managers").insert({ profile_id: p.id, user_id: c.claimant_user_id, role: "owner", status: "active", added_by: actor(req) });
      if (r2.error) return fail(res, r2.error);
      // Other open claims on the same Spotlight are closed with a note.
      await db.from("p2p_mission_spotlight_claims").update({ status: "rejected", decided_by: actor(req), decided_at: now, decision_note: "Another claim for this Spotlight was approved." }).eq("profile_id", p.id).eq("status", "pending").neq("id", c.id);
    }
    const r = await db.from("p2p_mission_spotlight_claims").update({ status: approve ? "approved" : "rejected", decided_by: actor(req), decided_at: now, decision_note: note }).eq("id", c.id);
    if (r.error) return fail(res, r.error);
    await logActivity(p.id, actor(req), approve ? "ownership_assigned" : "claim_rejected", { subjectUserId: c.claimant_user_id, detail: { claimId: c.id, onBehalf: c.on_behalf, note } });
    await adminAudit(req, approve ? "mission_spotlight_claim_approve" : "mission_spotlight_claim_reject", p.id, note, { claimId: c.id, claimant: c.claimant_user_id });
    await notify([c.claimant_user_id], approve ? "Your Mission Spotlight claim was approved" : "Your Mission Spotlight claim wasn't approved",
      approve ? `You now manage ${p.name} with your own P2P login.` : `P2P couldn't approve your claim for ${p.name}. ${note}`, "mission_account_activity", { profileId: p.id });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Reports queue.
router.get("/admin/reports", ...spotAdmin, async (_req, res) => {
  try {
    const { data, error } = await db.from("p2p_mission_spotlight_reports").select("*").eq("status", "open").order("created_at", { ascending: false }).limit(200);
    if (error) return fail(res, error);
    const ids = [...new Set((data ?? []).map((r: any) => r.profile_id))];
    const { data: profs } = ids.length ? await db.from("p2p_mission_profiles").select("id,name,kind").in("id", ids) : { data: [] };
    const P = new Map((profs ?? []).map((p: any) => [p.id, p]));
    return res.json({ reports: (data ?? []).map((r: any) => ({ id: r.id, reason: r.reason, details: r.details, at: r.created_at, spotlight: { id: r.profile_id, name: P.get(r.profile_id)?.name ?? "Spotlight" } })) });
  } catch (e) { return fail(res, e); }
});
router.post("/admin/reports/:reportId", ...spotAdmin, async (req, res) => {
  const id = String(req.params.reportId);
  const outcome = req.body?.outcome === "dismissed" ? "dismissed" : "resolved";
  const resolution = str(req.body?.resolution, 500) || null;
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  if (!resolution) return bad(res, "Record what was done.");
  try {
    const { data: r0 } = await db.from("p2p_mission_spotlight_reports").select("profile_id").eq("id", id).maybeSingle();
    if (!r0) return bad(res, "Not found.", 404);
    const r = await db.from("p2p_mission_spotlight_reports").update({ status: outcome, handled_by: actor(req), handled_at: new Date().toISOString(), resolution }).eq("id", id);
    if (r.error) return fail(res, r.error);
    await logActivity(r0.profile_id, actor(req), `report_${outcome}`, { detail: { reportId: id, resolution } });
    await adminAudit(req, `mission_spotlight_report_${outcome}`, r0.profile_id, resolution, { reportId: id });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Remove misleading or unauthorised content from a Spotlight (the post's status → removed; kept for the record).
router.post("/admin/posts/:postId/remove", ...spotAdmin, async (req, res) => {
  const postId = String(req.params.postId);
  const reason = str(req.body?.reason, 300) || null;
  if (!UUID.test(postId)) return bad(res, "Not found.", 404);
  if (!reason) return bad(res, "Give a reason — the account's managers see it.");
  try {
    const { data: post } = await db.from("p2p_mission_posts").select("id,profile_id,status").eq("id", postId).maybeSingle();
    if (!post) return bad(res, "Not found.", 404);
    const r = await db.from("p2p_mission_posts").update({ status: "removed", edited_by: actor(req), updated_at: new Date().toISOString() }).eq("id", postId);
    if (r.error) return fail(res, r.error);
    await logActivity(post.profile_id, actor(req), "post_removed", { postId, detail: { by: "p2p", reason } });
    await adminAudit(req, "mission_spotlight_post_remove", post.profile_id, reason, { postId });
    await notify(await accountOwners(post.profile_id), "A post was removed by P2P", reason, "mission_account_activity", { profileId: post.profile_id, postId });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// ═══════════════════════════════ Members (signed in) ═════════════════════════════════════════════════════════════
router.use(async (req: Req, res, next) => {
  const me = await verifyCaller(req);
  if (!me) { bad(res, "Sign in required.", 401); return; }
  req.me = me; next();
});

// Discovery: published Spotlights (search, type, country, category). One unified section — no internal/external split.
router.get("/", async (req: Req, res) => {
  try {
    let q = db.from("p2p_mission_profiles").select("*").eq("is_spotlight", true).eq("spotlight_status", "published").is("archived_at", null);
    const text = str(req.query.q, 60).replace(/[%,()]/g, " ").trim();
    if (text) q = q.or(`name.ilike.%${text}%,description.ilike.%${text}%,region.ilike.%${text}%`);
    if (typeof req.query.type === "string" && (SPOTLIGHT_KINDS as readonly string[]).includes(req.query.type)) q = q.eq("kind", req.query.type);
    const country = cc(req.query.country); if (country) q = q.eq("country_code", country);
    if (typeof req.query.category === "string" && req.query.category) q = q.contains("focus", [str(req.query.category, 60)]);
    if (req.query.featured === "1") q = q.eq("is_featured", true).order("featured_order", { ascending: true, nullsFirst: false }).order("featured_at", { ascending: false });
    const { data, error } = await q.order("spotlight_published_at", { ascending: false }).limit(Math.min(Number(req.query.limit) || 40, 100));
    if (error) return fail(res, error);
    const signed = await signPaths(mediaPaths(data ?? []));
    return res.json({ ready: true, spotlights: (data ?? []).map((p: any) => spotlightView(p, signed, false)) });
  } catch (e) { return fail(res, e); }
});

// ── Spotlight Mission Journey (owner 2026-12-15) ────────────────────────────────────────────────────────────────
// Dated milestones. Read: anyone when the Spotlight is published; its managers and P2P staff always. Write: the
// Spotlight's owner / administrators, and P2P Spotlight staff for P2P-curated Spotlights. Entries belong to the
// Spotlight, so they stay when management changes. Places are approximate labels only. Removing hides an entry.
async function journeyAccess(me: string, id: string) {
  const { data: p } = await db.from("p2p_mission_profiles").select("id,is_spotlight,spotlight_status,management,archived_at").eq("id", id).maybeSingle();
  if (!p || p.archived_at || !p.is_spotlight) return null;
  const role = await accountRole(me, id);
  const manages = role === "owner" || role === "admin";
  const staff = await isSpotlightAdmin(me);
  return { p, canRead: p.spotlight_status === "published" || manages || staff, canWrite: manages || (staff && p.management === "p2p_curated") };
}
const isoDate = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(v.trim()) ? (v.trim().length === 7 ? `${v.trim()}-01` : v.trim()) : null);
function journeyFields(me: string, b: any) {
  const u: Record<string, unknown> = {};
  if (typeof b.title === "string") u.title = str(b.title, 160);
  if ("body" in b) u.body = str(b.body, 4000) || null;
  if ("happenedOn" in b) u.happened_on = isoDate(b.happenedOn);
  if ("happenedUntil" in b) u.happened_until = isoDate(b.happenedUntil);
  if ("placeLabel" in b) u.place_label = str(b.placeLabel, 120) || null;
  if ("source" in b) u.source = str(b.source, 300) || null;
  if ("photoPath" in b) u.photo_path = typeof b.photoPath === "string" && b.photoPath.startsWith(`${me}/`) ? b.photoPath : null;
  if ("postId" in b) u.post_id = UUID.test(String(b.postId ?? "")) ? String(b.postId) : null;
  return u;
}
async function checkPost(profileId: string, postId: unknown) {
  if (!postId) return true;
  const { data } = await db.from("p2p_mission_posts").select("profile_id,status").eq("id", String(postId)).maybeSingle();
  return !!data && data.profile_id === profileId && data.status !== "removed";
}

router.get("/:id/journey", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  try {
    const a = await journeyAccess(req.me!, req.params.id);
    if (!a || !a.canRead) return bad(res, "Not found.", 404);
    const { data, error } = await db.from("p2p_mission_spotlight_journey").select("*").eq("profile_id", req.params.id).is("removed_at", null)
      .order("happened_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).limit(200);
    if (error) return fail(res, error);
    const signed = await signPaths((data ?? []).map((e: any) => e.photo_path).filter(Boolean));
    return res.json({ canEdit: a.canWrite, entries: (data ?? []).map((e: any) => ({
      id: e.id, title: e.title, body: e.body, happenedOn: e.happened_on, happenedUntil: e.happened_until, placeLabel: e.place_label,
      source: e.source, photoUrl: e.photo_path ? signed.get(e.photo_path) ?? null : null, postId: e.post_id, createdAt: e.created_at, updatedAt: e.updated_at,
    })) });
  } catch (e) { return fail(res, e); }
});

router.post("/:id/journey", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  try {
    const a = await journeyAccess(req.me!, req.params.id);
    if (!a || !a.canWrite) return bad(res, "You can't add to this Mission Journey.", 403);
    const u = journeyFields(req.me!, req.body ?? {});
    if (!u.title || String(u.title).length < 2) return bad(res, "Give the milestone a title.");
    if (!(await checkPost(req.params.id, u.post_id))) return bad(res, "Link a post from this Spotlight.");
    const { data, error } = await db.from("p2p_mission_spotlight_journey").insert({ ...u, profile_id: req.params.id, created_by: req.me, updated_by: req.me }).select("id").single();
    if (error) return fail(res, error, error.message?.includes("check") ? "Check the dates — the end can't be before the start." : "The milestone couldn't be saved.");
    await logActivity(req.params.id, req.me!, "journey_added", { detail: { entryId: data.id, title: u.title } });
    return res.json({ ok: true, id: data.id });
  } catch (e) { return fail(res, e); }
});

router.patch("/journey/:entryId", async (req: Req, res) => {
  if (!UUID.test(req.params.entryId)) return bad(res, "Not found.", 404);
  try {
    const { data: e } = await db.from("p2p_mission_spotlight_journey").select("id,profile_id,removed_at").eq("id", req.params.entryId).maybeSingle();
    if (!e || e.removed_at) return bad(res, "Not found.", 404);
    const a = await journeyAccess(req.me!, e.profile_id);
    if (!a || !a.canWrite) return bad(res, "You can't change this Mission Journey.", 403);
    const b = req.body ?? {};
    const u: Record<string, unknown> = b.remove === true ? { removed_at: new Date().toISOString() } : journeyFields(req.me!, b);
    if ("title" in u && String(u.title ?? "").length < 2) return bad(res, "Give the milestone a title.");
    if ("post_id" in u && !(await checkPost(e.profile_id, u.post_id))) return bad(res, "Link a post from this Spotlight.");
    const r2 = await db.from("p2p_mission_spotlight_journey").update({ ...u, updated_by: req.me, updated_at: new Date().toISOString() }).eq("id", e.id);
    if (r2.error) return fail(res, r2.error, "Check the dates — the end can't be before the start.");
    await logActivity(e.profile_id, req.me!, b.remove === true ? "journey_removed" : "journey_edited", { detail: { entryId: e.id } });
    return res.json({ ok: true });
  } catch (err) { return fail(res, err); }
});

// Which creation options this person may use — the app shows only these.
router.get("/me/options", async (req: Req, res) => {
  const me = req.me!;
  try {
    const roles = await myAccounts(me);
    const ids = [...roles.keys()];
    const { data: accts, error } = ids.length ? await db.from("p2p_mission_profiles").select("id,name,kind,is_spotlight,owner_user_id,management").in("id", ids).is("archived_at", null) : { data: [] as any[], error: null };
    if (error) return fail(res, error);
    const { data: m } = await db.from("p2p_church_members").select("church_id").eq("user_id", me).eq("is_active", true).in("role", ["senior_pastor", "discipleship_pastor"]);
    const { data: made } = await db.from("p2p_churches").select("id").eq("created_by", me);
    const churchIds = [...new Set([...(m ?? []).map((x) => x.church_id), ...(made ?? []).map((x) => x.id)])];
    const { data: churches } = churchIds.length ? await db.from("p2p_churches").select("id,name,city,country").in("id", churchIds) : { data: [] as any[] };
    const { data: linked } = churchIds.length ? await db.from("p2p_mission_profiles").select("id,church_id").in("church_id", churchIds).is("archived_at", null) : { data: [] as any[] };
    const linkedBy = new Map((linked ?? []).map((l: any) => [l.church_id, l.id]));
    const own = (accts ?? []).find((a: any) => a.kind === "individual" && a.owner_user_id === me);
    return res.json({
      ready: true,
      self: own ? { profileId: own.id, isSpotlight: !!own.is_spotlight } : { profileId: null, isSpotlight: false },
      churches: (churches ?? []).map((c: any) => {
        const pid = linkedBy.get(c.id) ?? null;
        return { id: c.id, name: c.name, place: [c.city, c.country].filter(Boolean).join(", "), profileId: pid, canManageProfile: !!pid && ["owner", "admin"].includes(roles.get(pid) ?? "") };
      }),
      accounts: (accts ?? []).filter((a: any) => a.kind !== "individual" && ["owner", "admin"].includes(roles.get(a.id) ?? "")).map((a: any) => ({ id: a.id, name: a.name, kind: a.kind, isSpotlight: !!a.is_spotlight, role: roles.get(a.id) })),
      isSpotlightAdmin: await isSpotlightAdmin(me),
    });
  } catch (e) { return fail(res, e); }
});

// Create (or turn an existing profile into) a Spotlight the member is authorised to manage. Never creates a login,
// never a second profile for the same person or church.
router.post("/", async (req: Req, res) => {
  const me = req.me!;
  const b = req.body ?? {};
  const mode = String(b.mode ?? "");
  try {
    let profileId: string | null = null;
    if (mode === "self" || mode === "account" || (mode === "church" && b.churchId)) {
      // Reuse an existing profile where there is one.
      let existing: any = null;
      if (mode === "self") ({ data: existing } = await db.from("p2p_mission_profiles").select("*").eq("owner_user_id", me).eq("kind", "individual").is("archived_at", null).maybeSingle());
      if (mode === "account") {
        if (!UUID.test(String(b.accountId ?? ""))) return bad(res, "Choose one of your mission accounts.");
        const role = await accountRole(me, String(b.accountId));
        if (role !== "owner" && role !== "admin") return bad(res, "Only the account's owner or administrators can do this.", 403);
        ({ data: existing } = await db.from("p2p_mission_profiles").select("*").eq("id", String(b.accountId)).maybeSingle());
      }
      if (mode === "church") {
        const { data: ch } = await db.from("p2p_churches").select("*").eq("id", String(b.churchId)).maybeSingle();
        if (!ch) return bad(res, "Church not found.", 404);
        const { data: mem } = await db.from("p2p_church_members").select("role").eq("church_id", ch.id).eq("user_id", me).eq("is_active", true).maybeSingle();
        if (!(ch.created_by === me || ["senior_pastor", "discipleship_pastor"].includes(mem?.role ?? ""))) return bad(res, "Only the church's senior or discipleship pastor can create its Spotlight.", 403);
        ({ data: existing } = await db.from("p2p_mission_profiles").select("*").eq("church_id", ch.id).is("archived_at", null).maybeSingle());
        if (existing) {
          const role = await accountRole(me, existing.id);
          if (role !== "owner" && role !== "admin") return res.status(409).json({ error: "This church already has a mission profile managed by someone else. Ask them to add you as an administrator.", id: existing.id });
        } else {
          const { data: created, error } = await db.from("p2p_mission_profiles").insert({
            kind: "church", church_id: ch.id, name: str(b.name, 120) || ch.name, created_by: me, owner_user_id: null,
            verification_status: ch.is_verified ? "verified" : "unverified", verified_by: ch.is_verified ? ch.verified_by ?? null : null, verified_at: ch.is_verified ? new Date().toISOString() : null,
          }).select("*").single();
          if (error) return fail(res, error, "Could not create the Spotlight.");
          await db.from("p2p_mission_profile_managers").insert({ profile_id: created.id, user_id: me, role: "owner", status: "active", added_by: me });
          await logActivity(created.id, me, "profile_created", { detail: { kind: "church", linkedChurch: true } });
          existing = created;
        }
      }
      if (mode === "self" && !existing) {
        const { data: u } = await db.from("p2p_profiles").select("full_name").eq("id", me).maybeSingle();
        const { data: created, error } = await db.from("p2p_mission_profiles").insert({ kind: "individual", owner_user_id: me, name: str(b.name, 120) || (u?.full_name ?? "").trim() || "Missionary", created_by: me }).select("*").single();
        if (error) return fail(res, error, "Could not create the Spotlight.");
        await db.from("p2p_mission_profile_managers").insert({ profile_id: created.id, user_id: me, role: "owner", status: "active", added_by: me });
        await logActivity(created.id, me, "profile_created", { detail: { kind: "individual" } });
        existing = created;
      }
      if (!existing) return bad(res, "Not found.", 404);
      if (existing.spotlight_status === "hidden") return bad(res, "P2P hid this Spotlight. Contact P2P to review it.", 403);
      profileId = existing.id;
    } else if (mode === "new") {
      const kind = String(b.kind ?? "");
      if (!["church", "ministry", "organisation", "movement"].includes(kind)) return bad(res, "Choose a profile type.");
      const name = str(b.name, 120);
      if (name.length < 2) return bad(res, "Give the Spotlight a name.");
      if (b.confirmNotDuplicate !== true) {
        const dups = await possibleDuplicates(name, kind);
        if (dups.length) return res.status(409).json({ error: "A profile with this name already exists. If it's yours, ask to manage it instead of creating a second one.", duplicates: dups });
      }
      const { data: created, error } = await db.from("p2p_mission_profiles").insert({ kind, name, owner_user_id: null, created_by: me, verification_status: "unverified" }).select("*").single();
      if (error) return fail(res, error, "Could not create the Spotlight.");
      await db.from("p2p_mission_profile_managers").insert({ profile_id: created.id, user_id: me, role: "owner", status: "active", added_by: me });
      await logActivity(created.id, me, "profile_created", { detail: { kind } });
      profileId = created.id;
    } else return bad(res, "Choose how to create the Spotlight.");

    const u: Record<string, unknown> = { ...spotlightFields({ ...b, name: undefined }), is_spotlight: true, updated_at: new Date().toISOString() };
    if (typeof b.name === "string" && b.name.trim().length >= 2) u.name = str(b.name, 120);
    if (typeof b.logoPath === "string" && b.logoPath.startsWith(`${me}/`)) u.logo_path = b.logoPath;
    if (typeof b.coverPath === "string" && b.coverPath.startsWith(`${me}/`)) u.cover_path = b.coverPath;
    const r = await db.from("p2p_mission_profiles").update(u).eq("id", profileId!);
    if (r.error) return fail(res, r.error);
    await logActivity(profileId!, me, "spotlight_created", { detail: { mode } });
    return res.json({ id: profileId });
  } catch (e) { return fail(res, e); }
});

// One Spotlight: the extra Spotlight information + what this person may do (manage, claim, report).
router.get("/:id", async (req: Req, res) => {
  const me = req.me!;
  const id = req.params.id;
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  try {
    const { data: p, error } = await db.from("p2p_mission_profiles").select("*").eq("id", id).maybeSingle();
    if (error) return fail(res, error);
    if (!p || p.archived_at) return bad(res, "This Spotlight isn't available.", 404);
    const role = await accountRole(me, id);
    const manages = role === "owner" || role === "admin";
    const staff = await isSpotlightAdmin(me);
    if (p.is_spotlight && p.spotlight_status !== "published" && !manages && !staff) return bad(res, "This Spotlight isn't available.", 404);
    const signed = await signPaths(mediaPaths([p]));
    const { data: myClaim } = await db.from("p2p_mission_spotlight_claims").select("id,status,created_at,decision_note").eq("profile_id", id).eq("claimant_user_id", me).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const missing = missingForPublish(p);
    return res.json({
      spotlight: spotlightView(p, signed, manages || staff),
      myRole: role,
      canManage: manages,
      canEditAsP2P: staff && p.management === "p2p_curated",
      isSpotlightAdmin: staff,
      canClaim: p.management === "p2p_curated" && !manages && (!myClaim || myClaim.status !== "pending"),
      myClaim: myClaim ? { id: myClaim.id, status: myClaim.status, at: myClaim.created_at, note: myClaim.decision_note } : null,
      readyToPublish: missing.length === 0, missing,
    });
  } catch (e) { return fail(res, e); }
});

// Managers edit their own Spotlight (owner or administrator). Curated Spotlights are edited by P2P (admin route) and
// by P2P curators who accepted an administrator invitation.
router.patch("/:id", async (req: Req, res) => {
  const me = req.me!;
  const id = req.params.id;
  const role = await accountRole(me, id);
  if (role !== "owner" && role !== "admin") return bad(res, "You can't change this Spotlight.", 403);
  try {
    const b = req.body ?? {};
    const u: Record<string, unknown> = { ...spotlightFields(b), updated_at: new Date().toISOString() };
    if (typeof b.logoPath === "string" && b.logoPath.startsWith(`${me}/`)) u.logo_path = b.logoPath;
    if (typeof b.coverPath === "string" && b.coverPath.startsWith(`${me}/`)) u.cover_path = b.coverPath;
    const { data: p } = await db.from("p2p_mission_profiles").select("*").eq("id", id).maybeSingle();
    if (p?.management === "p2p_curated" && typeof b.attribution === "string") u.attribution = str(b.attribution, 500) || null;
    if (p?.is_spotlight && p.spotlight_status === "published") { const m = missingForPublish({ ...p, ...u }); if (m.length) return bad(res, `A published Spotlight needs its ${m.join(", ")}.`); }
    const r = await db.from("p2p_mission_profiles").update(u).eq("id", id);
    if (r.error) return fail(res, r.error);
    await logActivity(id, me, "spotlight_updated", { detail: { fields: Object.keys(u).filter((k) => k !== "updated_at") } });
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

// Publish to Mission Spotlights / take back to draft. A Spotlight P2P hid stays hidden until P2P reviews it.
router.post("/:id/publish", async (req: Req, res) => {
  const me = req.me!;
  const id = req.params.id;
  const role = await accountRole(me, id);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the Spotlight's owner or administrators can publish it.", 403);
  const publish = req.body?.publish !== false;
  try {
    const { data: p, error } = await db.from("p2p_mission_profiles").select("*").eq("id", id).maybeSingle();
    if (error) return fail(res, error);
    if (!p?.is_spotlight) return bad(res, "Not found.", 404);
    if (p.spotlight_status === "hidden") return bad(res, "P2P hid this Spotlight. Contact P2P to review it.", 403);
    if (publish) { const m = missingForPublish(p); if (m.length) return bad(res, `Add the ${m.join(", ")} before publishing.`); }
    const r = await db.from("p2p_mission_profiles").update({ spotlight_status: publish ? "published" : "draft", spotlight_published_at: publish ? p.spotlight_published_at ?? new Date().toISOString() : p.spotlight_published_at, updated_at: new Date().toISOString() }).eq("id", id);
    if (r.error) return fail(res, r.error);
    await logActivity(id, me, publish ? "spotlight_published" : "spotlight_draft");
    return res.json({ ok: true, status: publish ? "published" : "draft" });
  } catch (e) { return fail(res, e); }
});

// Claim a P2P-curated Spotlight ("this is me" / "we represent them"). Reviewed by P2P — never automatic.
router.post("/:id/claims", async (req: Req, res) => {
  const me = req.me!;
  const id = req.params.id;
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  const b = req.body ?? {};
  const onBehalf = String(b.onBehalf ?? "");
  if (!["self", "church", "organisation"].includes(onBehalf)) return bad(res, "Say who you are claiming for.");
  const relationship = str(b.relationship, 200);
  if (relationship.length < 2) return bad(res, "Describe your relationship to this person or organisation.");
  try {
    const { data: p, error } = await db.from("p2p_mission_profiles").select("id,name,kind,management,is_spotlight,spotlight_status,archived_at").eq("id", id).maybeSingle();
    if (error) return fail(res, error);
    if (!p || p.archived_at || !p.is_spotlight || p.spotlight_status !== "published") return bad(res, "This Spotlight isn't available.", 404);
    if (p.management !== "p2p_curated") return bad(res, "This Spotlight already has an owner. Ask them to add you as an administrator.", 409);
    if (onBehalf === "self" && p.kind !== "individual") return bad(res, "This Spotlight is for a church or organisation. Claim it on their behalf.");
    let churchId: string | null = null;
    if (onBehalf === "church") {
      if (!UUID.test(String(b.churchId ?? ""))) return bad(res, "Choose the P2P church you lead.");
      const { data: ch } = await db.from("p2p_churches").select("id,created_by").eq("id", String(b.churchId)).maybeSingle();
      const { data: mem } = await db.from("p2p_church_members").select("role").eq("church_id", String(b.churchId)).eq("user_id", me).eq("is_active", true).maybeSingle();
      if (!ch || !(ch.created_by === me || ["senior_pastor", "discipleship_pastor"].includes(mem?.role ?? ""))) return bad(res, "Only the church's senior or discipleship pastor can claim for it.", 403);
      churchId = ch.id;
    }
    const email = str(b.contactEmail, 200);
    const { data: c, error: e2 } = await db.from("p2p_mission_spotlight_claims").insert({
      profile_id: id, claimant_user_id: me, on_behalf: onBehalf, church_id: churchId, relationship,
      evidence: str(b.evidence, 3000) || null, contact_email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
      contact_phone: str(b.contactPhone, 40).replace(/[^\d+()\-\s]/g, "") || null,
    }).select("id").single();
    if (e2) return e2.code === "23505" ? bad(res, "You already have a claim waiting for this Spotlight.", 409) : fail(res, e2);
    await logActivity(id, me, "claim_submitted", { subjectUserId: me, detail: { claimId: c.id, onBehalf } });
    return res.json({ id: c.id, status: "pending" });
  } catch (e) { return fail(res, e); }
});
router.post("/:id/claims/:claimId/withdraw", async (req: Req, res) => {
  const me = req.me!;
  const r = await db.from("p2p_mission_spotlight_claims").update({ status: "withdrawn", decided_at: new Date().toISOString() }).eq("id", req.params.claimId).eq("profile_id", req.params.id).eq("claimant_user_id", me).eq("status", "pending").select("id");
  if (r.error) return fail(res, r.error);
  if (!r.data?.length) return bad(res, "There's no waiting claim to withdraw.", 404);
  await logActivity(req.params.id, me, "claim_withdrawn", { subjectUserId: me });
  return res.json({ ok: true });
});

// Report inaccurate, unauthorised, copyrighted or misleading Spotlight content.
router.post("/:id/reports", async (req: Req, res) => {
  const me = req.me!;
  const id = req.params.id;
  const reason = String(req.body?.reason ?? "");
  if (!UUID.test(id) || !REPORT_REASONS.includes(reason)) return bad(res, "Choose a reason.");
  try {
    const { error } = await db.from("p2p_mission_spotlight_reports").insert({ profile_id: id, reporter_id: me, reason, details: str(req.body?.details, 2000) || null });
    if (error) return fail(res, error);
    return res.json({ ok: true });
  } catch (e) { return fail(res, e); }
});

export default router;
