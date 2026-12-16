import { Router, type Request, type Response } from "express";
import { musicEnabled as musicOn, recordTrack, trackForUse } from "../lib/music/catalogue";
import { kickMusicQueue, exportPostVideo } from "../lib/music/mixer";
import { locationColumns, mapColumnsReady } from "../lib/missionsGeo";
import { clearMapCache } from "./missionsMap";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import {
  UUID, notReady, accountRole, myAccounts, projectRole, canPublishInProject, canViewPost, canViewProject,
  logActivity, journey, notify, accountDeciders, accountOwners, signPaths, publicProfile, hydratePosts, notifyNewPost,
} from "../lib/missionsNet";

// Missions network API — mounted at /missions/net (owner briefs 2026-12-12: mission profiles; create a post; Feed
// with Following; projects with collaborations and the Mission Journey; drafts; collaborative posts; shared account
// administration). Tables: migrations 274 + 277. Every rule is enforced here; the app only shows what this returns.
// Principle: one post, many collaborators · one account, many authorised administrators · one protected owner.

const router = Router();
type Req = Request<Record<string, string>> & { me?: string };
const bad = (res: Response, msg: string, code = 400) => res.status(code).json({ error: msg });
const fail = (res: Response, e: any, msg = "Something went wrong.") =>
  notReady(e) ? res.status(503).json({ error: "This part of Missions isn't ready yet.", ready: false }) : res.status(500).json({ error: msg });

router.use(async (req: Req, res, next) => {
  const me = await verifyCaller(req);
  if (!me) { bad(res, "Sign in required.", 401); return; }
  req.me = me; next();
});

const KINDS = ["individual", "church", "organisation", "other"];
const POST_KINDS = ["reel", "photo", "update"]; // no audio posts (owner 2026-12-12)
const VIS = ["public", "followers", "project", "private"];
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Optional map location (migration 279). undefined = unchanged, null = remove. Throws a friendly {status} error. */
async function mapLocation(raw: unknown, category: string | null, existing?: { geo_lat?: number | null; geo_lng?: number | null; location_label?: string | null; country_code?: string | null }): Promise<Record<string, unknown>> {
  if (raw === undefined) return {};
  if (!(await mapColumnsReady())) {
    if (raw === null) return {};
    throw Object.assign(new Error("Adding a place on the map opens with the next update. Your post can be shared without it."), { status: 503 });
  }
  clearMapCache();
  // Change only who sees it (no new point): reuse the point chosen before.
  const b = raw as any;
  if (raw && typeof raw === "object" && !Number.isFinite(Number(b.lat)) && existing && typeof existing.geo_lat === "number" && typeof existing.geo_lng === "number") {
    return locationColumns({ ...b, lat: existing.geo_lat, lng: existing.geo_lng, label: typeof b.label === "string" ? b.label : existing.location_label, countryCode: b.countryCode ?? existing.country_code }, category);
  }
  return locationColumns(raw, category);
}
const cc = (v: unknown) => (typeof v === "string" && /^[A-Za-z]{2}$/.test(v.trim()) ? v.trim().toUpperCase() : null);
async function userByIdOrUsername(v: unknown) {
  const s = str(v, 80).replace(/^@/, "");
  if (!s) return null;
  const q = UUID.test(s) ? db.from("p2p_profiles").select("id,full_name,username").eq("id", s) : db.from("p2p_profiles").select("id,full_name,username").ilike("username", s);
  const { data } = await q.maybeSingle();
  return data;
}

// ── Accounts (mission profiles) ───────────────────────────────────────────────────────────────────────────────
router.get("/me/accounts", async (req: Req, res) => {
  try {
    const roles = await myAccounts(req.me!);
    const ids = [...roles.keys()];
    const { data, error } = ids.length ? await db.from("p2p_mission_profiles").select("*").in("id", ids) : { data: [], error: null };
    if (error) return fail(res, error);
    const logos = await signPaths((data ?? []).map((p: any) => p.logo_path).filter(Boolean));
    const { data: inv } = await db.from("p2p_mission_profile_managers").select("profile_id").eq("user_id", req.me!).eq("status", "invited");
    return res.json({ ready: true, accounts: (data ?? []).map((p: any) => ({ ...publicProfile(p, logos), role: roles.get(p.id) })), pendingAdminInvites: (inv ?? []).length });
  } catch (e) { return fail(res, e); }
});

// Churches this person may link (senior / discipleship pastor, or the church's creator) — only those, nothing else.
router.get("/me/churches", async (req: Req, res) => {
  const { data: m } = await db.from("p2p_church_members").select("church_id,role,is_active").eq("user_id", req.me!).eq("is_active", true).in("role", ["senior_pastor", "discipleship_pastor"]);
  const { data: c } = await db.from("p2p_churches").select("id").eq("created_by", req.me!);
  const ids = [...new Set([...(m ?? []).map((x) => x.church_id), ...(c ?? []).map((x) => x.id)])];
  const { data } = ids.length ? await db.from("p2p_churches").select("id,name,country,city,description,is_verified").in("id", ids) : { data: [] };
  const { data: linked } = ids.length ? await db.from("p2p_mission_profiles").select("church_id").in("church_id", ids).is("archived_at", null) : { data: [] };
  const taken = new Set((linked ?? []).map((l: any) => l.church_id));
  return res.json({ churches: (data ?? []).map((ch: any) => ({ id: ch.id, name: ch.name, place: [ch.city, ch.country].filter(Boolean).join(", "), verified: !!ch.is_verified, alreadyLinked: taken.has(ch.id) })) });
});

router.post("/profiles", async (req: Req, res) => {
  const me = req.me!;
  const b = req.body ?? {};
  const kind = String(b.kind ?? "");
  if (!KINDS.includes(kind)) return bad(res, "Choose a profile type.");
  try {
    let name = str(b.name, 120);
    let churchId: string | null = null;
    let verification = "unverified";
    let verifiedBy: string | null = null;
    if (kind === "individual") {
      const { data: existing } = await db.from("p2p_mission_profiles").select("id").eq("owner_user_id", me).eq("kind", "individual").is("archived_at", null).maybeSingle();
      if (existing) return res.status(409).json({ error: "You already have an individual mission profile.", id: existing.id });
      if (!name) { const { data: u } = await db.from("p2p_profiles").select("full_name").eq("id", me).maybeSingle(); name = (u?.full_name ?? "").trim(); }
    }
    if (kind === "church" && b.churchId) {
      // Link an EXISTING P2P church: only its senior/discipleship pastor or creator; one mission profile per church.
      const { data: ch } = await db.from("p2p_churches").select("*").eq("id", String(b.churchId)).maybeSingle();
      if (!ch) return bad(res, "Church not found.", 404);
      const { data: m } = await db.from("p2p_church_members").select("role").eq("church_id", ch.id).eq("user_id", me).eq("is_active", true).maybeSingle();
      if (!(ch.created_by === me || ["senior_pastor", "discipleship_pastor"].includes(m?.role ?? ""))) return bad(res, "Only the church's senior or discipleship pastor can link it.", 403);
      const { data: taken } = await db.from("p2p_mission_profiles").select("id").eq("church_id", ch.id).is("archived_at", null).maybeSingle();
      if (taken) return res.status(409).json({ error: "This church already has a mission profile.", id: taken.id });
      churchId = ch.id; name = name || ch.name;
      if (ch.is_verified) { verification = "verified"; verifiedBy = ch.verified_by ?? null; } // the church's own P2P verification carries over — never invented
    }
    if (name.length < 2) return bad(res, "Give the profile a name.");
    const { data: p, error } = await db.from("p2p_mission_profiles").insert({
      kind, owner_user_id: kind === "individual" ? me : null, church_id: churchId, name, description: str(b.description, 2000) || null,
      focus: Array.isArray(b.focus) ? b.focus.map(String).slice(0, 10) : [], country_code: cc(b.countryCode), region: str(b.region, 80) || null,
      website: str(b.website, 200) || null, verification_status: verification, verified_by: verifiedBy, verified_at: verification === "verified" ? new Date().toISOString() : null,
      created_by: me, allow_collab_invites: b.allowCollabInvites !== false,
    }).select("*").single();
    if (error) return fail(res, error, "Could not create the profile.");
    await db.from("p2p_mission_profile_managers").insert({ profile_id: p.id, user_id: me, role: "owner", status: "active", added_by: me });
    await logActivity(p.id, me, "profile_created", { detail: { kind, linkedChurch: !!churchId } });
    return res.json({ id: p.id });
  } catch (e) { return fail(res, e); }
});

router.get("/profiles/search", async (req: Req, res) => {
  const q = str(req.query.q, 60);
  let query = db.from("p2p_mission_profiles").select("*").is("archived_at", null).order("name").limit(20);
  if (q) query = query.ilike("name", `%${q.replace(/[%,()]/g, " ")}%`);
  if (req.query.forCollab === "1") query = query.eq("allow_collab_invites", true);
  const { data, error } = await query;
  if (error) return fail(res, error);
  // Mission Spotlights (281): hidden Spotlights and unpublished P2P-curated ones never appear in search.
  const shown = (data ?? []).filter((p: any) => !(p.is_spotlight && (p.spotlight_status === "hidden" || (p.management === "p2p_curated" && p.spotlight_status !== "published"))));
  const logos = await signPaths(shown.map((p: any) => p.logo_path).filter(Boolean));
  return res.json({ profiles: shown.map((p: any) => publicProfile(p, logos)) });
});

const PROFILE_PAGE = 60;
router.get("/profiles/:id", async (req: Req, res) => {
  const me = req.me!;
  const id = req.params.id;
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  const before = typeof req.query.before === "string" && !Number.isNaN(Date.parse(req.query.before)) ? new Date(req.query.before).toISOString() : null;
  try {
    const { data: p, error } = await db.from("p2p_mission_profiles").select("*").eq("id", id).maybeSingle();
    if (error) return fail(res, error);
    if (!p || p.archived_at) return bad(res, "This profile isn't available.", 404);
    const role = await accountRole(me, id);
    // Mission Spotlights (281): a Spotlight P2P hid, or a P2P-curated one not yet published, is only for its managers.
    if (!role && p.is_spotlight && (p.spotlight_status === "hidden" || (p.management === "p2p_curated" && p.spotlight_status !== "published"))) return bad(res, "This profile isn't available.", 404);
    const logos = await signPaths(p.logo_path ? [p.logo_path] : []);
    const [{ count: followers }, follow, own, collab, projects] = await Promise.all([
      db.from("p2p_mission_follows").select("follower_id", { count: "exact", head: true }).eq("profile_id", id),
      db.from("p2p_mission_follows").select("profile_id").eq("follower_id", me).eq("profile_id", id).maybeSingle(),
      // All of an account's posts, a page at a time (owner 2026-12-16: "see all their posts like Instagram"): ?before=<published_at>.
      (before ? db.from("p2p_mission_posts").select("*").eq("profile_id", id).eq("status", "published").lt("published_at", before) : db.from("p2p_mission_posts").select("*").eq("profile_id", id).eq("status", "published"))
        .order("published_at", { ascending: false }).limit(PROFILE_PAGE),
      db.from("p2p_mission_post_collaborators").select("post_id").eq("profile_id", id).eq("status", "accepted"),
      db.from("p2p_mission_projects").select("id,title,category,region,country_code,status,visibility").eq("profile_id", id).neq("status", "archived").order("created_at", { ascending: false }),
    ]);
    const collabIds = (collab.data ?? []).map((c) => c.post_id);
    const { data: collabPosts } = collabIds.length
      ? await (before ? db.from("p2p_mission_posts").select("*").in("id", collabIds).eq("status", "published").lt("published_at", before) : db.from("p2p_mission_posts").select("*").in("id", collabIds).eq("status", "published"))
        .order("published_at", { ascending: false }).limit(PROFILE_PAGE)
      : { data: [] };
    const merged = [...(own.data ?? []), ...(collabPosts ?? [])].filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i)
      .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""));
    const all = merged.slice(0, PROFILE_PAGE);
    const morePosts = merged.length > PROFILE_PAGE || (own.data ?? []).length === PROFILE_PAGE || (collabPosts ?? []).length === PROFILE_PAGE;
    const nextBefore = morePosts && all.length ? all[all.length - 1].published_at : null;
    const visible = [];
    for (const post of all) if (await canViewPost(me, post)) visible.push(post);
    const nf = await db.from("p2p_mission_follows").select("notify_posts").eq("follower_id", me).eq("profile_id", id).maybeSingle();
    const visibleProjects = [];
    for (const pr of projects.data ?? []) if (await canViewProject(me, { ...pr, profile_id: id })) visibleProjects.push(pr);
    return res.json({
      profile: { ...publicProfile(p, logos), myRole: role, isFollowing: !!follow.data, followers: followers ?? 0, notifyPosts: !nf.error && !!(nf.data as any)?.notify_posts, notifyReady: !nf.error },
      posts: await hydratePosts(me, visible), nextBefore,
      projects: visibleProjects.map((x: any) => ({ id: x.id, title: x.title, category: x.category, region: x.region, countryCode: x.country_code, status: x.status })),
    });
  } catch (e) { return fail(res, e); }
});

// Permitted profile information — owner or administrator. Ownership itself is never changed here.
router.patch("/profiles/:id", async (req: Req, res) => {
  const role = await accountRole(req.me!, req.params.id);
  if (role !== "owner" && role !== "admin") return bad(res, "You can't change this profile.", 403);
  const b = req.body ?? {};
  const u: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof b.name === "string" && b.name.trim().length >= 2) u.name = str(b.name, 120);
  if (typeof b.description === "string") u.description = str(b.description, 2000) || null;
  if (Array.isArray(b.focus)) u.focus = b.focus.map(String).slice(0, 10);
  if ("countryCode" in b) u.country_code = cc(b.countryCode);
  if (typeof b.region === "string") u.region = str(b.region, 80) || null;
  if (typeof b.website === "string") u.website = str(b.website, 200) || null;
  if (typeof b.logoPath === "string" && b.logoPath.startsWith(`${req.me}/`)) u.logo_path = b.logoPath;
  if (typeof b.allowCollabInvites === "boolean") u.allow_collab_invites = b.allowCollabInvites;
  if (typeof b.showOnMap === "boolean") u.show_on_map = b.showOnMap;
  const { error } = await db.from("p2p_mission_profiles").update(u).eq("id", req.params.id);
  if (error) return fail(res, error);
  await logActivity(req.params.id, req.me!, "profile_updated", { detail: { fields: Object.keys(u).filter((k) => k !== "updated_at") } });
  return res.json({ ok: true });
});

// Ask P2P to verify a church / organisation profile (a P2P admin decides; never automatic).
router.post("/profiles/:id/request-verification", async (req: Req, res) => {
  if ((await accountRole(req.me!, req.params.id)) !== "owner") return bad(res, "Only the account owner can request verification.", 403);
  const { data: p } = await db.from("p2p_mission_profiles").select("verification_status").eq("id", req.params.id).maybeSingle();
  if (!p || p.verification_status === "verified") return bad(res, "Nothing to verify.");
  await db.from("p2p_mission_profiles").update({ verification_status: "pending" }).eq("id", req.params.id);
  await logActivity(req.params.id, req.me!, "verification_requested");
  return res.json({ ok: true });
});

router.post("/profiles/:id/follow", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  const on = req.body?.on !== false;
  const r = on
    ? await db.from("p2p_mission_follows").upsert({ follower_id: req.me!, profile_id: req.params.id }, { onConflict: "follower_id,profile_id", ignoreDuplicates: true })
    : await db.from("p2p_mission_follows").delete().eq("follower_id", req.me!).eq("profile_id", req.params.id);
  if (r.error) return fail(res, r.error);
  return res.json({ ok: true });
});

// "Turn on post notifications" (migration 278). Turning it on also follows the account.
router.post("/profiles/:id/notify", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  const on = req.body?.on === true;
  const { data: prof } = await db.from("p2p_mission_profiles").select("id,archived_at").eq("id", req.params.id).maybeSingle();
  if (!prof || prof.archived_at) return bad(res, "Not found.", 404);
  if (on) {
    const f = await db.from("p2p_mission_follows").upsert({ follower_id: req.me!, profile_id: req.params.id }, { onConflict: "follower_id,profile_id", ignoreDuplicates: true });
    if (f.error) return fail(res, f.error);
  }
  const r = await db.from("p2p_mission_follows").update({ notify_posts: on }).eq("follower_id", req.me!).eq("profile_id", req.params.id);
  if (r.error) return r.error.code === "42703" || /notify_posts/.test(r.error.message ?? "") ? bad(res, "Post notifications open with the next update.", 503) : fail(res, r.error);
  return res.json({ ok: true, notifyPosts: on, following: true });
});

// ── Account administrators ────────────────────────────────────────────────────────────────────────────────────
router.get("/profiles/:id/admins", async (req: Req, res) => {
  const role = await accountRole(req.me!, req.params.id);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the account's owner and administrators can see this.", 403);
  const { data, error } = await db.from("p2p_mission_profile_managers").select("user_id,role,status,created_at,updated_at").eq("profile_id", req.params.id).in("status", ["active", "invited"]);
  if (error) return fail(res, error);
  const { data: people } = await db.from("p2p_profiles").select("id,full_name,username,photo_url").in("id", (data ?? []).map((d) => d.user_id));
  const byId = new Map((people ?? []).map((p) => [p.id, p]));
  return res.json({ myRole: role, admins: (data ?? []).map((d) => ({ userId: d.user_id, name: byId.get(d.user_id)?.full_name ?? "Member", username: byId.get(d.user_id)?.username ?? null, photoUrl: byId.get(d.user_id)?.photo_url ?? null, role: d.role, status: d.status, since: d.updated_at ?? d.created_at })) });
});

// Only the owner invites administrators. The invitee accepts with their OWN login.
router.post("/profiles/:id/admins", async (req: Req, res) => {
  const me = req.me!;
  if ((await accountRole(me, req.params.id)) !== "owner") return bad(res, "Only the account owner can invite administrators.", 403);
  const u = await userByIdOrUsername(req.body?.user);
  if (!u) return bad(res, "No P2P member with that username.", 404);
  if (u.id === me) return bad(res, "You already own this account.");
  const { data: existing } = await db.from("p2p_mission_profile_managers").select("role,status").eq("profile_id", req.params.id).eq("user_id", u.id).maybeSingle();
  if (existing?.status === "active") return bad(res, "They already help manage this account.");
  const r = existing
    ? await db.from("p2p_mission_profile_managers").update({ role: "admin", status: "invited", added_by: me, revoked_at: null, revoked_by: null, updated_at: new Date().toISOString() }).eq("profile_id", req.params.id).eq("user_id", u.id)
    : await db.from("p2p_mission_profile_managers").insert({ profile_id: req.params.id, user_id: u.id, role: "admin", status: "invited", added_by: me });
  if (r.error) return fail(res, r.error);
  const { data: p } = await db.from("p2p_mission_profiles").select("name").eq("id", req.params.id).maybeSingle();
  await notify([u.id], "Invitation to help manage a mission account", `You were invited to be an administrator of ${p?.name ?? "a mission account"}.`, "mission_admin_invite", { profileId: req.params.id });
  await logActivity(req.params.id, me, "admin_invited", { subjectUserId: u.id });
  return res.json({ ok: true });
});

router.post("/profiles/:id/admins/respond", async (req: Req, res) => {
  const me = req.me!;
  const { data: row } = await db.from("p2p_mission_profile_managers").select("status").eq("profile_id", req.params.id).eq("user_id", me).maybeSingle();
  if (row?.status !== "invited") return bad(res, "There's no invitation to answer.", 404);
  const accept = req.body?.accept === true;
  const { error } = await db.from("p2p_mission_profile_managers").update({ status: accept ? "active" : "declined", updated_at: new Date().toISOString() }).eq("profile_id", req.params.id).eq("user_id", me);
  if (error) return fail(res, error);
  await logActivity(req.params.id, me, accept ? "admin_accepted" : "admin_declined", { subjectUserId: me });
  const { data: who } = await db.from("p2p_profiles").select("full_name").eq("id", me).maybeSingle();
  await notify(await accountOwners(req.params.id), accept ? "New account administrator" : "Administrator invitation declined",
    `${who?.full_name ?? "A member"} ${accept ? "now helps manage" : "declined to manage"} your mission account.`, "mission_admin_update", { profileId: req.params.id });
  return res.json({ ok: true });
});

// The owner revokes an administrator at any time; an administrator may leave. Nobody can remove the owner here.
router.delete("/profiles/:id/admins/:userId", async (req: Req, res) => {
  const me = req.me!;
  const target = req.params.userId;
  const role = await accountRole(me, req.params.id);
  const self = target === me;
  if (!(role === "owner" || (self && role === "admin"))) return bad(res, "Only the owner can remove administrators.", 403);
  const { data: row } = await db.from("p2p_mission_profile_managers").select("role,status").eq("profile_id", req.params.id).eq("user_id", target).maybeSingle();
  if (!row || row.role === "owner") return bad(res, "The account owner can't be removed.", 403);
  const { error } = await db.from("p2p_mission_profile_managers").update({ status: "revoked", revoked_at: new Date().toISOString(), revoked_by: me, updated_at: new Date().toISOString() }).eq("profile_id", req.params.id).eq("user_id", target);
  if (error) return fail(res, error);
  await logActivity(req.params.id, me, self ? "admin_left" : "admin_revoked", { subjectUserId: target });
  if (!self) await notify([target], "Administrator access ended", "Your administrator access to a mission account was removed.", "mission_admin_update", { profileId: req.params.id });
  else await notify(await accountOwners(req.params.id), "An administrator left", "An administrator stopped managing your mission account.", "mission_admin_update", { profileId: req.params.id });
  return res.json({ ok: true });
});

router.get("/profiles/:id/activity", async (req: Req, res) => {
  const role = await accountRole(req.me!, req.params.id);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the account's owner and administrators can see this.", 403);
  const { data, error } = await db.from("p2p_mission_profile_activity").select("*").eq("profile_id", req.params.id).order("created_at", { ascending: false }).limit(200);
  if (error) return fail(res, error);
  const ids = [...new Set((data ?? []).flatMap((a) => [a.actor_id, a.subject_user_id]).filter(Boolean))];
  const { data: people } = ids.length ? await db.from("p2p_profiles").select("id,full_name").in("id", ids) : { data: [] };
  const name = new Map((people ?? []).map((p: any) => [p.id, p.full_name]));
  return res.json({ activity: (data ?? []).map((a) => ({ id: a.id, action: a.action, at: a.created_at, actor: name.get(a.actor_id) ?? null, subject: name.get(a.subject_user_id) ?? null, postId: a.post_id, projectId: a.project_id, detail: a.detail })) });
});

// Dashboard overview — owner / administrators only.
router.get("/profiles/:id/dashboard", async (req: Req, res) => {
  const role = await accountRole(req.me!, req.params.id);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the account's owner and administrators can open its dashboard.", 403);
  const id = req.params.id;
  const [pub, drafts, archived, followers, inc, out] = await Promise.all([
    db.from("p2p_mission_posts").select("id", { count: "exact", head: true }).eq("profile_id", id).eq("status", "published"),
    db.from("p2p_mission_posts").select("id", { count: "exact", head: true }).eq("profile_id", id).eq("status", "draft"),
    db.from("p2p_mission_posts").select("id", { count: "exact", head: true }).eq("profile_id", id).eq("status", "archived"),
    db.from("p2p_mission_follows").select("follower_id", { count: "exact", head: true }).eq("profile_id", id),
    db.from("p2p_mission_post_collaborators").select("post_id", { count: "exact", head: true }).eq("profile_id", id).eq("status", "invited"),
    db.from("p2p_mission_posts").select("id").eq("profile_id", id),
  ]);
  const outIds = (out.data ?? []).map((p) => p.id);
  const { count: outPending } = outIds.length ? await db.from("p2p_mission_post_collaborators").select("post_id", { count: "exact", head: true }).in("post_id", outIds).eq("status", "invited") : { count: 0 };
  return res.json({ myRole: role, published: pub.count ?? 0, drafts: drafts.count ?? 0, archived: archived.count ?? 0, followers: followers.count ?? 0, incomingCollabInvites: inc.count ?? 0, outgoingCollabInvites: outPending ?? 0 });
});

// ── Posts ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Media is uploaded by the app into the member's OWN folder of the private 'mission-media' bucket
// (`<their id>/posts/...`, existing storage rule); the server only accepts paths in that folder.
router.post("/posts", async (req: Req, res) => {
  const me = req.me!;
  const b = req.body ?? {};
  const profileId = String(b.profileId ?? "");
  const role = await accountRole(me, profileId);
  if (!role) return bad(res, "You can't post as this account.", 403);
  const kind = String(b.kind ?? "");
  if (!POST_KINDS.includes(kind)) return bad(res, "Choose Reel, Photos or Update.");
  const media: any[] = Array.isArray(b.media) ? b.media.slice(0, 10) : [];
  if (media.some((m) => typeof m?.path !== "string" || !m.path.startsWith(`${me}/posts/`) || !["image", "video"].includes(m.mediaType))) return bad(res, "Media must be uploaded from this device first.");
  if (kind === "reel" && (media.length !== 1 || media[0].mediaType !== "video")) return bad(res, "A Reel needs one video.");
  if (kind === "photo" && (!media.length || media.some((m) => m.mediaType !== "image"))) return bad(res, "Add at least one photo.");
  const caption = str(b.caption, 2200);
  if (kind === "update" && !caption && !media.length) return bad(res, "Write your update.");
  const visibility = VIS.includes(b.visibility) ? b.visibility : "public";
  let projectId: string | null = null;
  if (b.projectId) {
    const { data: pr } = await db.from("p2p_mission_projects").select("id,profile_id,status").eq("id", String(b.projectId)).maybeSingle();
    if (!pr || pr.status === "archived" || !(await canPublishInProject(me, pr, profileId))) return bad(res, "You can't post in that project.", 403);
    projectId = pr.id;
  }
  if (visibility === "project" && !projectId) return bad(res, "Choose a project for a project-only post.");
  const publish = b.publish === true;
  // Gospel music on a Reel (owner 2026-12-14: free picking, like Instagram). Checked here; added to the video on publish.
  let music: Record<string, unknown> | null = null;
  let volumes: { original_audio_volume: number; music_volume: number } | null = null;
  if (b.music && typeof b.music === "object") {
    if (kind === "update" || !media.length) return bad(res, "Music can be added to a Reel or a photo post.");
    if (!musicOn()) return bad(res, "Gospel music is not available yet.", 503);
    const track = await trackForUse(String(b.music.trackId ?? "")).catch(() => null);
    if (!track) return bad(res, "That song can't be used. Please choose another.");
    const trackId = await recordTrack(track);
    const v = (x: unknown, d: number) => { const n = Number(x); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d; };
    const dur = track.durationSeconds ?? 0;
    const start = Math.max(0, Math.min(Number(b.music.startSeconds) || 0, Math.max(0, dur - 5)));
    music = { trackId, providerTrackId: track.providerTrackId, title: track.title, artist: track.artist, startSeconds: Math.round(start * 10) / 10, status: publish ? "queued" : "draft", attempts: 0 };
    // The video's own sound is muted by default once a song is chosen (owner 2026-12-14); the member can turn it up.
    volumes = { original_audio_volume: kind === "reel" ? v(b.music.originalVolume, 0) : 0, music_volume: v(b.music.musicVolume, 0.8) };
  }
  let loc: Record<string, unknown> = {};
  try { loc = await mapLocation(b.location, str(b.category, 40) || null); } catch (e: any) { return bad(res, e.message, e.status ?? 400); }
  try {
    const { data: post, error } = await db.from("p2p_mission_posts").insert({
      ...loc,
      ...(music ? { music, ...volumes } : {}),
      author_user_id: me, profile_id: profileId, project_id: projectId, kind, caption: caption || null,
      category: str(b.category, 40) || null, country_code: cc(b.countryCode), place_label: str(b.placeLabel, 80) || null,
      visibility, status: publish ? "published" : "draft", comments_enabled: b.commentsEnabled !== false,
      published_at: publish ? new Date().toISOString() : null,
    }).select("*").single();
    if (error) return fail(res, error, "Could not save the post.");
    if (media.length) {
      const { error: me2 } = await db.from("p2p_mission_post_media").insert(media.map((m, i) => ({
        post_id: post.id, position: i, media_type: m.mediaType, storage_path: m.path,
        width: Number.isFinite(m.width) ? Math.round(m.width) : null, height: Number.isFinite(m.height) ? Math.round(m.height) : null,
        duration_seconds: Number.isFinite(m.durationSeconds) ? m.durationSeconds : null,
        trim_start_seconds: Number.isFinite(m.trimStartSeconds) && m.trimStartSeconds > 0 ? m.trimStartSeconds : null,
        trim_end_seconds: Number.isFinite(m.trimEndSeconds) && m.trimEndSeconds > 0 ? m.trimEndSeconds : null,
      })));
      if (me2) { await db.from("p2p_mission_posts").delete().eq("id", post.id); return fail(res, me2, "Could not save the media."); }
    }
    const invited = await inviteCollaborators(me, post, Array.isArray(b.collaboratorIds) ? b.collaboratorIds : []);
    if (publish && projectId) await journey(projectId, me, "post", { postId: post.id, title: caption ? caption.slice(0, 120) : null });
    await logActivity(profileId, me, publish ? "post_published" : "draft_saved", { postId: post.id, projectId });
    if (publish && role === "admin") await notify(await accountOwners(profileId), "New post on your mission account", "An administrator published a post for your account.", "mission_account_activity", { profileId, postId: post.id });
    if (publish) clearMapCache();
    if (music && publish) kickMusicQueue();
    else if (publish) void notifyNewPost(post.id);
    return res.json({ id: post.id, status: post.status, invited });
  } catch (e) { return fail(res, e); }
});

async function inviteCollaborators(me: string, post: { id: string; profile_id: string; status?: string }, ids: unknown[]) {
  let invited = 0;
  const { data: author } = await db.from("p2p_mission_profiles").select("name").eq("id", post.profile_id).maybeSingle();
  for (const raw of ids.slice(0, 10)) {
    const pid = String(raw);
    if (!UUID.test(pid) || pid === post.profile_id) continue;
    const { data: p } = await db.from("p2p_mission_profiles").select("id,allow_collab_invites,archived_at").eq("id", pid).maybeSingle();
    if (!p || p.archived_at || !p.allow_collab_invites) continue;
    const { data: ex } = await db.from("p2p_mission_post_collaborators").select("status").eq("post_id", post.id).eq("profile_id", pid).maybeSingle();
    if (ex && (ex.status === "accepted" || ex.status === "invited")) continue;
    const r = ex
      ? await db.from("p2p_mission_post_collaborators").update({ status: "invited", invited_by: me, invited_at: new Date().toISOString(), decided_by: null, decided_at: null, removed_at: null, removed_by: null }).eq("post_id", post.id).eq("profile_id", pid)
      : await db.from("p2p_mission_post_collaborators").insert({ post_id: post.id, profile_id: pid, invited_by: me });
    if (r.error) continue;
    invited++;
    await notify(await accountDeciders(pid), "Collaboration invitation", `${author?.name ?? "A mission account"} invited you to collaborate on a post.`, "mission_collab_invite", { postId: post.id, profileId: pid });
    await logActivity(post.profile_id, me, "collab_invited", { postId: post.id, detail: { profileId: pid } });
  }
  return invited;
}

router.get("/posts/:id", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  const { data: p, error } = await db.from("p2p_mission_posts").select("*").eq("id", req.params.id).maybeSingle();
  if (error) return fail(res, error);
  if (!p || !(await canViewPost(req.me!, p))) return bad(res, "This post isn't available.", 404);
  const [post] = await hydratePosts(req.me!, [p]);
  return res.json({ post });
});

// Edit / publish / archive / restore — owner or administrators of the posting account (recorded with who did it).
router.patch("/posts/:id", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_posts").select("*").eq("id", req.params.id).maybeSingle();
  if (!p || p.status === "removed") return bad(res, "Not found.", 404);
  const role = await accountRole(me, p.profile_id);
  if (!role) return bad(res, "You can't change this post.", 403);
  const b = req.body ?? {};
  const u: Record<string, unknown> = { updated_at: new Date().toISOString(), edited_by: me };
  if (typeof b.caption === "string") u.caption = str(b.caption, 2200) || null;
  if (typeof b.category === "string") u.category = str(b.category, 40) || null;
  if (VIS.includes(b.visibility)) u.visibility = b.visibility;
  if (typeof b.commentsEnabled === "boolean") u.comments_enabled = b.commentsEnabled;
  if (typeof b.placeLabel === "string") u.place_label = str(b.placeLabel, 80) || null;
  if (typeof b.countryCode === "string") u.country_code = cc(b.countryCode);
  try { Object.assign(u, await mapLocation(b.location, (u.category as string | null | undefined) ?? p.category ?? null, p)); } catch (e: any) { return bad(res, e.message, e.status ?? 400); }
  let action = "post_edited";
  if (b.action === "publish" && p.status === "draft") {
    u.status = "published"; u.published_at = new Date().toISOString(); action = "post_published";
    if (p.music?.status === "draft" && musicOn()) u.music = { ...p.music, status: "queued" }; // paused: published with its own sound
  }
  if (b.action === "archive" && p.status === "published") { u.status = "archived"; action = "post_archived"; }
  if (b.action === "unarchive" && p.status === "archived") { u.status = "published"; action = "post_restored"; }
  const { error } = await db.from("p2p_mission_posts").update(u).eq("id", p.id);
  if (error) return fail(res, error);
  if (action === "post_published" && p.project_id) await journey(p.project_id, me, "post", { postId: p.id, title: (p.caption ?? "").slice(0, 120) || null });
  await logActivity(p.profile_id, me, action, { postId: p.id });
  clearMapCache();
  if (u.music) kickMusicQueue();
  else if (action === "post_published") void notifyNewPost(p.id);
  if (role === "admin" && action !== "post_edited") await notify(await accountOwners(p.profile_id), "Activity on your mission account", `An administrator ${action === "post_archived" ? "archived" : action === "post_restored" ? "restored" : "published"} a post.`, "mission_account_activity", { profileId: p.profile_id, postId: p.id });
  if (Array.isArray(b.inviteCollaboratorIds)) await inviteCollaborators(me, p, b.inviteCollaboratorIds);
  return res.json({ ok: true });
});

// Save / share the video FILE outside P2P (owner 2026-12-14). Only the posting account's owner and administrators —
// everyone else shares a link, as on Instagram. A video with Gospel music needs The Rights Foundry's Export Sync
// licence: the first export makes and keeps one licensed copy for this post (200 credits), later exports reuse it.
router.post("/posts/:id/export", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  const { data: p } = await db.from("p2p_mission_posts").select("id,profile_id,status").eq("id", req.params.id).maybeSingle();
  if (!p || p.status === "removed") return bad(res, "Not found.", 404);
  const role = await accountRole(req.me!, p.profile_id);
  if (!role) return bad(res, "Only the account that posted this can save the video file.", 403);
  try {
    const r = await exportPostVideo(p.id, req.me!);
    await logActivity(p.profile_id, req.me!, "video_exported", { postId: p.id, detail: { withMusic: r.withMusic } });
    return res.json(r);
  } catch (e: any) {
    return bad(res, e?.message || "The video couldn't be prepared. Please try again.", e?.status ?? 502);
  }
});

// Remove = hidden everywhere, kept for records (never hard-deleted by members).
router.delete("/posts/:id", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_posts").select("id,profile_id,status").eq("id", req.params.id).maybeSingle();
  if (!p || p.status === "removed") return bad(res, "Not found.", 404);
  const role = await accountRole(me, p.profile_id);
  if (!role) return bad(res, "You can't remove this post.", 403);
  const { error } = await db.from("p2p_mission_posts").update({ status: "removed", removed_at: new Date().toISOString(), removed_by: me }).eq("id", p.id);
  if (error) return fail(res, error);
  await logActivity(p.profile_id, me, "post_removed", { postId: p.id });
  if (role === "admin") await notify(await accountOwners(p.profile_id), "A post was removed", "An administrator removed a post from your mission account.", "mission_account_activity", { profileId: p.profile_id, postId: p.id });
  return res.json({ ok: true });
});

// ── Post collaborators ────────────────────────────────────────────────────────────────────────────────────────
router.post("/posts/:id/collaborators", async (req: Req, res) => {
  const { data: p } = await db.from("p2p_mission_posts").select("id,profile_id,status").eq("id", req.params.id).maybeSingle();
  if (!p || p.status === "removed") return bad(res, "Not found.", 404);
  if (!(await accountRole(req.me!, p.profile_id))) return bad(res, "Only the posting account can invite collaborators.", 403);
  const n = await inviteCollaborators(req.me!, p, Array.isArray(req.body?.profileIds) ? req.body.profileIds : []);
  return res.json({ invited: n });
});

// Accept / decline on behalf of an account — only its owner or an administrator.
router.post("/posts/:id/collaborators/:profileId/respond", async (req: Req, res) => {
  const me = req.me!;
  const role = await accountRole(me, req.params.profileId);
  if (role !== "owner" && role !== "admin") return bad(res, "Only this account's owner or administrators can answer.", 403);
  const { data: c } = await db.from("p2p_mission_post_collaborators").select("status").eq("post_id", req.params.id).eq("profile_id", req.params.profileId).maybeSingle();
  if (c?.status !== "invited") return bad(res, "There's no invitation to answer.", 404);
  const accept = req.body?.accept === true;
  const { error } = await db.from("p2p_mission_post_collaborators").update({ status: accept ? "accepted" : "declined", decided_by: me, decided_at: new Date().toISOString() }).eq("post_id", req.params.id).eq("profile_id", req.params.profileId);
  if (error) return fail(res, error);
  const { data: p } = await db.from("p2p_mission_posts").select("profile_id").eq("id", req.params.id).maybeSingle();
  await logActivity(req.params.profileId, me, accept ? "collab_accepted" : "collab_declined", { postId: req.params.id });
  if (p) {
    await logActivity(p.profile_id, me, accept ? "collab_accepted" : "collab_declined", { postId: req.params.id, detail: { profileId: req.params.profileId } });
    const { data: who } = await db.from("p2p_mission_profiles").select("name").eq("id", req.params.profileId).maybeSingle();
    await notify(await accountDeciders(p.profile_id), accept ? "Collaboration accepted" : "Collaboration declined", `${who?.name ?? "An account"} ${accept ? "is now a collaborator on" : "declined to collaborate on"} your post.`, "mission_collab_update", { postId: req.params.id });
  }
  return res.json({ ok: true });
});

// Remove a collaborator (posting account) or leave a collaboration (the collaborating account). The post stays.
router.delete("/posts/:id/collaborators/:profileId", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_posts").select("profile_id").eq("id", req.params.id).maybeSingle();
  if (!p) return bad(res, "Not found.", 404);
  const fromPoster = !!(await accountRole(me, p.profile_id));
  const fromCollab = ["owner", "admin"].includes((await accountRole(me, req.params.profileId)) ?? "");
  if (!fromPoster && !fromCollab) return bad(res, "You can't change this collaboration.", 403);
  const { error } = await db.from("p2p_mission_post_collaborators").update({ status: "removed", removed_by: me, removed_at: new Date().toISOString() }).eq("post_id", req.params.id).eq("profile_id", req.params.profileId);
  if (error) return fail(res, error);
  await logActivity(p.profile_id, me, "collab_removed", { postId: req.params.id, detail: { profileId: req.params.profileId } });
  if (fromCollab && !fromPoster) await logActivity(req.params.profileId, me, "collab_left", { postId: req.params.id });
  return res.json({ ok: true });
});

// ── Feed ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Missions map (owner 2026-12-14: categories replace mission fields): public, active projects whose team chose
// "show on the map". Country and region only — never an address.
router.get("/map", async (_req: Req, res) => {
  const { data, error } = await db.from("p2p_mission_projects").select("id,title,category,region,country_code,profile_id,status,visibility,show_on_map")
    .eq("show_on_map", true).eq("visibility", "public").neq("status", "archived").order("created_at", { ascending: false }).limit(500);
  if (error) return notReady(error) ? res.json({ ready: false, projects: [] }) : fail(res, error);
  const ids = [...new Set((data ?? []).map((x) => x.profile_id))];
  const { data: profs } = ids.length ? await db.from("p2p_mission_profiles").select("id,name,archived_at").in("id", ids) : { data: [] as any[] };
  const name = new Map((profs ?? []).filter((x: any) => !x.archived_at).map((x: any) => [x.id, x.name]));
  return res.json({ ready: true, projects: (data ?? []).filter((x) => name.has(x.profile_id)).map((x) => ({
    id: x.id, title: x.title, category: x.category, region: x.region, countryCode: x.country_code, status: x.status,
    account: { id: x.profile_id, name: name.get(x.profile_id) },
  })) });
});

// For You: recent public posts. Following: posts by — or in collaboration with — accounts you follow (+ their
// followers-only posts). Newest first; no popularity ranking, no paid placement.
router.get("/feed", async (req: Req, res) => {
  const me = req.me!;
  const tab = req.query.tab === "following" ? "following" : "forYou";
  const before = typeof req.query.before === "string" && !Number.isNaN(Date.parse(req.query.before)) ? req.query.before : null;
  try {
    let posts: any[] = [];
    if (tab === "forYou") {
      let q = db.from("p2p_mission_posts").select("*").eq("status", "published").eq("visibility", "public").order("published_at", { ascending: false }).limit(20);
      if (before) q = q.lt("published_at", before);
      const { data, error } = await q;
      if (error) return fail(res, error);
      posts = data ?? [];
    } else {
      const { data: f, error: fe } = await db.from("p2p_mission_follows").select("profile_id").eq("follower_id", me);
      if (fe) return fail(res, fe);
      const followed = (f ?? []).map((x) => x.profile_id);
      if (!followed.length) return res.json({ ready: true, posts: [], following: 0 });
      const { data: col } = await db.from("p2p_mission_post_collaborators").select("post_id").in("profile_id", followed).eq("status", "accepted");
      let q = db.from("p2p_mission_posts").select("*").eq("status", "published").in("visibility", ["public", "followers"]).order("published_at", { ascending: false }).limit(20);
      const colIds = (col ?? []).map((c) => c.post_id);
      q = colIds.length ? q.or(`profile_id.in.(${followed.join(",")}),id.in.(${colIds.join(",")})`) : q.in("profile_id", followed);
      if (before) q = q.lt("published_at", before);
      const { data, error } = await q;
      if (error) return fail(res, error);
      posts = [];
      for (const p of data ?? []) if (await canViewPost(me, p)) posts.push(p);
    }
    return res.json({ ready: true, posts: await hydratePosts(me, posts) });
  } catch (e) { return fail(res, e); }
});

// ── My Missions ───────────────────────────────────────────────────────────────────────────────────────────────
// status: published | draft | archived. Drafts are only ever returned to people who manage that account.
router.get("/me/posts", async (req: Req, res) => {
  const me = req.me!;
  const status = ["published", "draft", "archived"].includes(String(req.query.status)) ? String(req.query.status) : "published";
  try {
    const roles = await myAccounts(me);
    let ids = [...roles.keys()];
    if (typeof req.query.profileId === "string") ids = ids.filter((x) => x === req.query.profileId);
    if (!ids.length) return res.json({ ready: true, posts: [] });
    const { data, error } = await db.from("p2p_mission_posts").select("*").in("profile_id", ids).eq("status", status).order(status === "draft" ? "updated_at" : "published_at", { ascending: false }).limit(60);
    if (error) return fail(res, error);
    return res.json({ ready: true, posts: await hydratePosts(me, data ?? []) });
  } catch (e) { return fail(res, e); }
});

// Every invitation waiting for this person: administrator, post collaboration (for accounts they decide for), project.
router.get("/me/invitations", async (req: Req, res) => {
  const me = req.me!;
  try {
    const roles = await myAccounts(me);
    const decides = [...roles.entries()].filter(([, r]) => r === "owner" || r === "admin").map(([id]) => id);
    const [adm, col, prj] = await Promise.all([
      db.from("p2p_mission_profile_managers").select("profile_id,created_at,added_by").eq("user_id", me).eq("status", "invited"),
      decides.length ? db.from("p2p_mission_post_collaborators").select("post_id,profile_id,invited_at").in("profile_id", decides).eq("status", "invited") : Promise.resolve({ data: [] as any[], error: null }),
      db.from("p2p_mission_project_members").select("project_id,role,can_publish,created_at,invited_by").eq("user_id", me).eq("status", "invited"),
    ]);
    if (adm.error) return fail(res, adm.error);
    const profIds = [...new Set([...(adm.data ?? []).map((a) => a.profile_id), ...(col.data ?? []).map((c: any) => c.profile_id)])];
    const postIds = (col.data ?? []).map((c: any) => c.post_id);
    const projIds = (prj.data ?? []).map((p) => p.project_id);
    const [profs, posts, projs] = await Promise.all([
      profIds.length ? db.from("p2p_mission_profiles").select("*").in("id", profIds) : Promise.resolve({ data: [] as any[] }),
      postIds.length ? db.from("p2p_mission_posts").select("*").in("id", postIds) : Promise.resolve({ data: [] as any[] }),
      projIds.length ? db.from("p2p_mission_projects").select("id,title,profile_id").in("id", projIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    const pname = new Map((profs.data ?? []).map((p: any) => [p.id, p.name]));
    const hydrated = await hydratePosts(me, posts.data ?? []);
    return res.json({
      adminInvites: (adm.data ?? []).map((a) => ({ profileId: a.profile_id, accountName: pname.get(a.profile_id) ?? "Mission account", at: a.created_at })),
      collabInvites: (col.data ?? []).map((c: any) => ({ postId: c.post_id, forProfileId: c.profile_id, forAccountName: pname.get(c.profile_id) ?? "", at: c.invited_at, post: hydrated.find((h) => h.id === c.post_id) ?? null })),
      projectInvites: (prj.data ?? []).map((p) => ({ projectId: p.project_id, title: (projs.data ?? []).find((x: any) => x.id === p.project_id)?.title ?? "Project", role: p.role, canPublish: p.can_publish, at: p.created_at })),
    });
  } catch (e) { return fail(res, e); }
});

// ── Projects, collaborations, Mission Journey ─────────────────────────────────────────────────────────────────
router.post("/projects", async (req: Req, res) => {
  const me = req.me!;
  const b = req.body ?? {};
  const profileId = String(b.profileId ?? "");
  const role = await accountRole(me, profileId);
  if (role !== "owner" && role !== "admin") return bad(res, "You can't create projects for this account.", 403);
  const title = str(b.title, 140);
  if (title.length < 2) return bad(res, "Give the project a title.");
  const visibility = ["public", "members", "private"].includes(b.visibility) ? b.visibility : "private";
  let loc: Record<string, unknown> = {};
  try { loc = await mapLocation(b.location, str(b.category, 40) || null); } catch (e: any) { return bad(res, e.message, e.status ?? 400); }
  try {
    const { data: p, error } = await db.from("p2p_mission_projects").insert({
      ...loc,
      profile_id: profileId, title, description: str(b.description, 4000) || null, category: str(b.category, 40) || null,
      country_code: cc(b.countryCode), region: str(b.region, 80) || null, visibility, show_on_map: b.showOnMap === true, created_by: me,
    }).select("*").single();
    if (error) return fail(res, error, "Could not create the project.");
    await db.from("p2p_mission_project_members").insert({ project_id: p.id, user_id: me, role: "owner", status: "active", can_publish: true, invited_by: me });
    await journey(p.id, me, "created", { title });
    await logActivity(profileId, me, "project_created", { projectId: p.id });
    return res.json({ id: p.id });
  } catch (e) { return fail(res, e); }
});

router.get("/projects/:id", async (req: Req, res) => {
  const me = req.me!;
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  try {
    const { data: p, error } = await db.from("p2p_mission_projects").select("*").eq("id", req.params.id).maybeSingle();
    if (error) return fail(res, error);
    if (!p || !(await canViewProject(me, p))) return bad(res, "This project isn't available.", 404);
    const role = await projectRole(me, p);
    const [owner, members, events, posts] = await Promise.all([
      db.from("p2p_mission_profiles").select("*").eq("id", p.profile_id).maybeSingle(),
      db.from("p2p_mission_project_members").select("user_id,role,status,can_publish,created_at").eq("project_id", p.id).in("status", role === "owner" || role === "admin" ? ["active", "invited"] : ["active"]),
      db.from("p2p_mission_project_events").select("*").eq("project_id", p.id).order("occurred_at", { ascending: true }).limit(500),
      db.from("p2p_mission_posts").select("*").eq("project_id", p.id).eq("status", "published").order("published_at", { ascending: false }).limit(60),
    ]);
    const ids = [...new Set([...(members.data ?? []).map((m) => m.user_id), ...(events.data ?? []).map((e) => e.actor_id)].filter(Boolean))];
    const { data: people } = ids.length ? await db.from("p2p_profiles").select("id,full_name,username,photo_url").in("id", ids) : { data: [] };
    const person = new Map((people ?? []).map((x: any) => [x.id, x]));
    const visiblePosts = [];
    for (const x of posts.data ?? []) if (await canViewPost(me, x)) visiblePosts.push(x);
    const logos = await signPaths(owner.data?.logo_path ? [owner.data.logo_path] : []);
    return res.json({
      project: { id: p.id, title: p.title, description: p.description, category: p.category, countryCode: p.country_code, region: p.region, visibility: p.visibility, status: p.status, showOnMap: p.show_on_map, createdAt: p.created_at },
      account: owner.data ? publicProfile(owner.data, logos) : null,
      myRole: role,
      canPublish: role === "owner" || role === "admin" || !!(members.data ?? []).find((m) => m.user_id === me && m.status === "active" && m.can_publish),
      team: (members.data ?? []).map((m) => ({ userId: m.user_id, name: person.get(m.user_id)?.full_name ?? "Member", username: person.get(m.user_id)?.username ?? null, role: m.role, status: m.status, canPublish: m.can_publish })),
      journey: (events.data ?? []).map((e) => ({ id: e.id, kind: e.kind, title: e.title, body: e.body, at: e.occurred_at, actor: person.get(e.actor_id)?.full_name ?? null, postId: e.post_id })),
      posts: await hydratePosts(me, visiblePosts),
    });
  } catch (e) { return fail(res, e); }
});

router.patch("/projects/:id", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_projects").select("*").eq("id", req.params.id).maybeSingle();
  if (!p) return bad(res, "Not found.", 404);
  const role = await projectRole(me, p);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the project's owner and admins can change it.", 403);
  const b = req.body ?? {};
  const u: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof b.title === "string" && b.title.trim().length >= 2) u.title = str(b.title, 140);
  if (typeof b.description === "string") u.description = str(b.description, 4000) || null;
  if (typeof b.category === "string") u.category = str(b.category, 40) || null;
  if ("countryCode" in b) u.country_code = cc(b.countryCode);
  if (typeof b.region === "string") u.region = str(b.region, 80) || null;
  if (["public", "members", "private"].includes(b.visibility)) u.visibility = b.visibility;
  if (typeof b.showOnMap === "boolean") u.show_on_map = b.showOnMap;
  try { Object.assign(u, await mapLocation(b.location, (u.category as string | null | undefined) ?? p.category ?? null, p)); } catch (e: any) { return bad(res, e.message, e.status ?? 400); }
  clearMapCache();
  const statusChanged = ["active", "completed", "archived"].includes(b.status) && b.status !== p.status;
  if (statusChanged) u.status = b.status;
  const { error } = await db.from("p2p_mission_projects").update(u).eq("id", p.id);
  if (error) return fail(res, error);
  await journey(p.id, me, statusChanged ? "status_changed" : "info_changed", { title: statusChanged ? `Project ${b.status}` : "Project details updated" });
  return res.json({ ok: true });
});

router.post("/projects/:id/members", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_projects").select("*").eq("id", req.params.id).maybeSingle();
  if (!p) return bad(res, "Not found.", 404);
  const role = await projectRole(me, p);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the project's owner and admins can invite people.", 403);
  const newRole = ["admin", "contributor", "viewer"].includes(req.body?.role) ? req.body.role : "contributor";
  const u = await userByIdOrUsername(req.body?.user);
  if (!u) return bad(res, "No P2P member with that username.", 404);
  const { data: ex } = await db.from("p2p_mission_project_members").select("status,role").eq("project_id", p.id).eq("user_id", u.id).maybeSingle();
  if (ex?.status === "active") return bad(res, "They're already on the team.");
  if (ex?.role === "owner") return bad(res, "That's the project owner.");
  const row = { role: newRole, status: "invited", can_publish: newRole === "admin" ? true : req.body?.canPublish === true, invited_by: me, updated_at: new Date().toISOString() };
  const r = ex ? await db.from("p2p_mission_project_members").update(row).eq("project_id", p.id).eq("user_id", u.id)
    : await db.from("p2p_mission_project_members").insert({ project_id: p.id, user_id: u.id, ...row });
  if (r.error) return fail(res, r.error);
  await journey(p.id, me, "member_invited", { title: `${u.full_name ?? "A member"} invited as ${newRole}` });
  await notify([u.id], "Mission project invitation", `You were invited to join "${p.title}" as ${newRole}.`, "mission_project_invite", { projectId: p.id });
  return res.json({ ok: true });
});

router.post("/projects/:id/members/respond", async (req: Req, res) => {
  const me = req.me!;
  const { data: m } = await db.from("p2p_mission_project_members").select("status,role").eq("project_id", req.params.id).eq("user_id", me).maybeSingle();
  if (m?.status !== "invited") return bad(res, "There's no invitation to answer.", 404);
  const accept = req.body?.accept === true;
  const { error } = await db.from("p2p_mission_project_members").update({ status: accept ? "active" : "declined", updated_at: new Date().toISOString() }).eq("project_id", req.params.id).eq("user_id", me);
  if (error) return fail(res, error);
  const { data: who } = await db.from("p2p_profiles").select("full_name").eq("id", me).maybeSingle();
  if (accept) await journey(req.params.id, me, "member_joined", { title: `${who?.full_name ?? "A member"} joined as ${m.role}` });
  const { data: p } = await db.from("p2p_mission_projects").select("profile_id,title").eq("id", req.params.id).maybeSingle();
  if (p) await notify(await accountDeciders(p.profile_id), accept ? "Joined your project" : "Project invitation declined", `${who?.full_name ?? "A member"} ${accept ? "joined" : "declined"} "${p.title}".`, "mission_project_update", { projectId: req.params.id });
  return res.json({ ok: true });
});

router.patch("/projects/:id/members/:userId", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_projects").select("*").eq("id", req.params.id).maybeSingle();
  if (!p) return bad(res, "Not found.", 404);
  const role = await projectRole(me, p);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the project's owner and admins can change roles.", 403);
  const { data: m } = await db.from("p2p_mission_project_members").select("role,status").eq("project_id", p.id).eq("user_id", req.params.userId).maybeSingle();
  if (!m || m.role === "owner") return bad(res, "That role can't be changed here.", 403);
  const u: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (["admin", "contributor", "viewer"].includes(req.body?.role)) u.role = req.body.role;
  if (typeof req.body?.canPublish === "boolean") u.can_publish = req.body.canPublish;
  const { error } = await db.from("p2p_mission_project_members").update(u).eq("project_id", p.id).eq("user_id", req.params.userId);
  if (error) return fail(res, error);
  const { data: who } = await db.from("p2p_profiles").select("full_name").eq("id", req.params.userId).maybeSingle();
  await journey(p.id, me, "role_changed", { title: `${who?.full_name ?? "A member"} is now ${u.role ?? m.role}${typeof u.can_publish === "boolean" ? (u.can_publish ? " (can publish)" : " (posts need approval)") : ""}` });
  return res.json({ ok: true });
});

router.delete("/projects/:id/members/:userId", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_projects").select("*").eq("id", req.params.id).maybeSingle();
  if (!p) return bad(res, "Not found.", 404);
  const self = req.params.userId === me;
  const role = await projectRole(me, p);
  if (!self && role !== "owner" && role !== "admin") return bad(res, "Only the project's owner and admins can remove people.", 403);
  const { data: m } = await db.from("p2p_mission_project_members").select("role").eq("project_id", p.id).eq("user_id", req.params.userId).maybeSingle();
  if (!m || m.role === "owner") return bad(res, "The project owner can't be removed.", 403);
  const { error } = await db.from("p2p_mission_project_members").update({ status: "removed", updated_at: new Date().toISOString() }).eq("project_id", p.id).eq("user_id", req.params.userId);
  if (error) return fail(res, error);
  const { data: who } = await db.from("p2p_profiles").select("full_name").eq("id", req.params.userId).maybeSingle();
  await journey(p.id, me, "member_removed", { title: `${who?.full_name ?? "A member"} ${self ? "left the team" : "was removed from the team"}` });
  return res.json({ ok: true });
});

// Add to the Mission Journey (owner / admin / contributor). Entries are permanent (append-only table).
router.post("/projects/:id/journey", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_projects").select("*").eq("id", req.params.id).maybeSingle();
  if (!p) return bad(res, "Not found.", 404);
  const role = await projectRole(me, p);
  if (!role || role === "viewer") return bad(res, "Only the project team can add to the journey.", 403);
  const kind = ["preparation", "outreach", "milestone", "update"].includes(req.body?.kind) ? req.body.kind : "update";
  const title = str(req.body?.title, 140);
  if (!title) return bad(res, "Give the entry a title.");
  const at = typeof req.body?.occurredAt === "string" && !Number.isNaN(Date.parse(req.body.occurredAt)) ? new Date(req.body.occurredAt).toISOString() : null;
  await journey(p.id, me, kind, { title, body: str(req.body?.body, 2000) || null, occurredAt: at });
  return res.json({ ok: true });
});

router.get("/me/projects", async (req: Req, res) => {
  const me = req.me!;
  try {
    const roles = await myAccounts(me);
    const ids = [...roles.keys()];
    const { data, error } = ids.length ? await db.from("p2p_mission_projects").select("*").in("profile_id", ids).order("created_at", { ascending: false }) : { data: [], error: null };
    if (error) return fail(res, error);
    return res.json({ ready: true, projects: (data ?? []).map((p: any) => ({ id: p.id, title: p.title, status: p.status, visibility: p.visibility, category: p.category, region: p.region, countryCode: p.country_code, profileId: p.profile_id })) });
  } catch (e) { return fail(res, e); }
});

// Collaborations: projects of OTHER accounts I work on, and posts where one of my accounts is a collaborator.
router.get("/me/collaborations", async (req: Req, res) => {
  const me = req.me!;
  try {
    const roles = await myAccounts(me);
    const mine = new Set(roles.keys());
    const { data: m, error } = await db.from("p2p_mission_project_members").select("project_id,role,status,can_publish").eq("user_id", me).in("status", ["active", "invited"]);
    if (error) return fail(res, error);
    const { data: projs } = (m ?? []).length ? await db.from("p2p_mission_projects").select("*").in("id", (m ?? []).map((x) => x.project_id)) : { data: [] };
    const projects = (projs ?? []).filter((p: any) => !mine.has(p.profile_id)).map((p: any) => {
      const row = (m ?? []).find((x) => x.project_id === p.id)!;
      return { id: p.id, title: p.title, status: p.status, role: row.role, memberStatus: row.status, canPublish: row.can_publish };
    });
    const { data: c } = mine.size ? await db.from("p2p_mission_post_collaborators").select("post_id").in("profile_id", [...mine]).eq("status", "accepted") : { data: [] };
    const { data: posts } = (c ?? []).length ? await db.from("p2p_mission_posts").select("*").in("id", (c ?? []).map((x: any) => x.post_id)).eq("status", "published") : { data: [] };
    return res.json({ ready: true, projects, posts: await hydratePosts(me, posts ?? []) });
  } catch (e) { return fail(res, e); }
});

// Projects a person may post into, as a given account (for the Create screen).
router.get("/me/postable-projects", async (req: Req, res) => {
  const me = req.me!;
  const asProfile = String(req.query.profileId ?? "");
  if (!(await accountRole(me, asProfile))) return res.json({ projects: [] });
  const { data: own } = await db.from("p2p_mission_projects").select("id,title,profile_id,status").eq("profile_id", asProfile).neq("status", "archived");
  const { data: m } = await db.from("p2p_mission_project_members").select("project_id").eq("user_id", me).eq("status", "active");
  const { data: others } = (m ?? []).length ? await db.from("p2p_mission_projects").select("id,title,profile_id,status").in("id", (m ?? []).map((x) => x.project_id)).neq("status", "archived") : { data: [] };
  const out = [];
  for (const p of [...(own ?? []), ...(others ?? [])].filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i)) if (await canPublishInProject(me, p, asProfile)) out.push({ id: p.id, title: p.title });
  return res.json({ projects: out });
});

// ── Saved (one place for everything saved in Missions: these posts + the existing saved stories) ─────────────────
router.post("/posts/:id/save", async (req: Req, res) => {
  const me = req.me!;
  const { data: p } = await db.from("p2p_mission_posts").select("*").eq("id", req.params.id).maybeSingle();
  if (!p || !(await canViewPost(me, p))) return bad(res, "Not found.", 404);
  const on = req.body?.on !== false;
  const r = on ? await db.from("p2p_mission_post_saves").upsert({ user_id: me, post_id: p.id }, { onConflict: "user_id,post_id", ignoreDuplicates: true })
    : await db.from("p2p_mission_post_saves").delete().eq("user_id", me).eq("post_id", p.id);
  if (r.error) return fail(res, r.error);
  return res.json({ ok: true });
});
router.get("/me/saved", async (req: Req, res) => {
  const me = req.me!;
  const { data: sv, error } = await db.from("p2p_mission_post_saves").select("post_id,created_at").eq("user_id", me).order("created_at", { ascending: false }).limit(100);
  if (error) return fail(res, error);
  const { data: posts } = (sv ?? []).length ? await db.from("p2p_mission_posts").select("*").in("id", (sv ?? []).map((x) => x.post_id)) : { data: [] };
  const visible = [];
  for (const id of (sv ?? []).map((x) => x.post_id)) { const p = (posts ?? []).find((x: any) => x.id === id); if (p && (await canViewPost(me, p))) visible.push(p); }
  return res.json({ ready: true, posts: await hydratePosts(me, visible) });
});

// ── Collections (organised mission content; owner + administrators manage) ─────────────────────────────────────
router.get("/profiles/:id/collections", async (req: Req, res) => {
  const me = req.me!;
  const role = await accountRole(me, req.params.id);
  let q = db.from("p2p_mission_collections").select("*").eq("profile_id", req.params.id).order("created_at", { ascending: false });
  if (!role) q = q.eq("visibility", "public");
  const { data, error } = await q;
  if (error) return fail(res, error);
  const ids = (data ?? []).map((c: any) => c.id);
  const { data: items } = ids.length ? await db.from("p2p_mission_collection_items").select("collection_id").in("collection_id", ids) : { data: [] };
  return res.json({ canManage: role === "owner" || role === "admin", collections: (data ?? []).map((c: any) => ({ id: c.id, title: c.title, description: c.description, visibility: c.visibility,
    count: (items ?? []).filter((i: any) => i.collection_id === c.id).length })) });
});
router.post("/collections", async (req: Req, res) => {
  const me = req.me!;
  const b = req.body ?? {};
  const role = await accountRole(me, String(b.profileId ?? ""));
  if (role !== "owner" && role !== "admin") return bad(res, "Only the account owner and administrators can create collections.", 403);
  const title = str(b.title, 140);
  if (title.length < 2) return bad(res, "Give the collection a title.");
  const { data, error } = await db.from("p2p_mission_collections").insert({ profile_id: b.profileId, title, description: str(b.description, 1000) || null,
    visibility: ["public", "members", "private"].includes(b.visibility) ? b.visibility : "public", created_by: me }).select("id").single();
  if (error) return fail(res, error);
  await logActivity(String(b.profileId), me, "collection_created", { detail: { collectionId: data.id, title } });
  return res.json({ id: data.id });
});
router.get("/collections/:id", async (req: Req, res) => {
  const me = req.me!;
  const { data: c, error } = await db.from("p2p_mission_collections").select("*").eq("id", req.params.id).maybeSingle();
  if (error) return fail(res, error);
  if (!c) return bad(res, "Not found.", 404);
  const role = await accountRole(me, c.profile_id);
  if (c.visibility === "private" && !role) return bad(res, "Not found.", 404);
  const { data: items } = await db.from("p2p_mission_collection_items").select("post_id,position").eq("collection_id", c.id).order("position");
  const { data: posts } = (items ?? []).length ? await db.from("p2p_mission_posts").select("*").in("id", (items ?? []).map((i) => i.post_id)) : { data: [] };
  const visible = [];
  for (const p of posts ?? []) if (await canViewPost(me, p)) visible.push(p);
  return res.json({ collection: { id: c.id, title: c.title, description: c.description, visibility: c.visibility, profileId: c.profile_id }, canManage: role === "owner" || role === "admin", posts: await hydratePosts(me, visible) });
});
router.post("/collections/:id/items", async (req: Req, res) => {
  const me = req.me!;
  const { data: c } = await db.from("p2p_mission_collections").select("*").eq("id", req.params.id).maybeSingle();
  if (!c) return bad(res, "Not found.", 404);
  const role = await accountRole(me, c.profile_id);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the account owner and administrators can change this collection.", 403);
  const postId = String(req.body?.postId ?? "");
  const { data: p } = await db.from("p2p_mission_posts").select("*").eq("id", postId).maybeSingle();
  if (!p || p.status !== "published" || !(await canViewPost(me, p))) return bad(res, "That post can't be added.", 404);
  const { error } = await db.from("p2p_mission_collection_items").upsert({ collection_id: c.id, post_id: p.id, added_by: me }, { onConflict: "collection_id,post_id", ignoreDuplicates: true });
  if (error) return fail(res, error);
  await logActivity(c.profile_id, me, "collection_item_added", { postId: p.id, detail: { collectionId: c.id } });
  return res.json({ ok: true });
});
router.delete("/collections/:id/items/:postId", async (req: Req, res) => {
  const me = req.me!;
  const { data: c } = await db.from("p2p_mission_collections").select("*").eq("id", req.params.id).maybeSingle();
  if (!c) return bad(res, "Not found.", 404);
  const role = await accountRole(me, c.profile_id);
  if (role !== "owner" && role !== "admin") return bad(res, "Only the account owner and administrators can change this collection.", 403);
  const { error } = await db.from("p2p_mission_collection_items").delete().eq("collection_id", c.id).eq("post_id", req.params.postId);
  if (error) return fail(res, error);
  await logActivity(c.profile_id, me, "collection_item_removed", { postId: req.params.postId, detail: { collectionId: c.id } });
  return res.json({ ok: true });
});

// ── P2P admin (Admin Centre only): verify church / organisation profiles ─────────────────────────────────────
router.get("/admin/verifications", requireAdmin, requireRole("super_admin", "admin_verification"), async (_req, res) => {
  const { data, error } = await db.from("p2p_mission_profiles").select("*").eq("verification_status", "pending").order("created_at");
  if (error) return fail(res, error);
  return res.json({ profiles: (data ?? []).map((p: any) => publicProfile(p, new Map())) });
});
router.post("/admin/verifications/:id", requireAdmin, requireRole("super_admin", "admin_verification"), async (req, res) => {
  const ok = req.body?.approve === true;
  const { error } = await db.from("p2p_mission_profiles").update({ verification_status: ok ? "verified" : "rejected", verified_by: ok ? (req as any).adminUserId : null, verified_at: ok ? new Date().toISOString() : null }).eq("id", String(req.params.id)).eq("verification_status", "pending");
  if (error) return fail(res, error);
  await logActivity(String(req.params.id), (req as any).adminUserId ?? null, ok ? "verified_by_p2p" : "verification_declined");
  await notify(await accountOwners(String(req.params.id)), ok ? "Mission profile verified" : "Verification not approved", ok ? "P2P verified your mission profile." : "P2P could not verify your mission profile yet.", "mission_account_activity", { profileId: String(req.params.id) });
  return res.json({ ok: true });
});

export default router;
