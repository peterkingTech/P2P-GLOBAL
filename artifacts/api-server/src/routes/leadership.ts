// Unified Community Leadership Titles (owner brief 2026-12-09; migration 265; lib/communityLeadership).
// One set of routes for every community kind: family · church · circle · private_group · community.
//
//   GET    /leadership/titles                                   the central title library + the permission list
//   GET    /leadership/:type/:id                                leadership overview (members only)
//   POST   /leadership/:type/:id/assignments                    { userId, titleKey | customTitleId | customTitle, permissions? }
//   PATCH  /leadership/:type/:id/assignments/:assignmentId      { titleKey | customTitleId | customTitle ?, permissions? }
//   DELETE /leadership/:type/:id/assignments/:assignmentId      ends the title (membership is untouched)
//   POST   /leadership/:type/:id/titles                         { title } — a custom title for this community
//   PATCH  /leadership/:type/:id/titles/:titleId                { title } — rename (holders show the new name)
//   POST   /leadership/:type/:id/titles/:titleId/retire         { retired } — retire / bring back (never deleted)
//   GET    /leadership/:type/:id/history                        who changed what, when (managers only)
//
// Who may manage: anyone with "leadership.manage" — the community's existing owner-level role (always), or someone
// explicitly given that permission. NO PRIVILEGE ESCALATION: someone who manages through a granted permission (not the
// owner-level role) can only give permissions they hold themselves, can never give "leadership.manage", can't change
// their own assignment's permissions, and can't change the assignments of owner-level people or of other managers.
// Titles never change the existing role columns, so a community can never lose its owners or administrators here.
import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import {
  CAPABILITIES, CAPABILITY_INFO, CREATOR_TITLE, EVENT_TARGET, OWNER_ROLE_LABEL, STANDARD_TITLES, SUPPORTED, TITLE_CATEGORIES,
  activeAssignments, cleanCustomTitle, cleanPermissions, hasCapability, hasOwnerAuthority, isCommunityMember, isCommunityType,
  missingTable, standardMatch, type Assignment, type Capability, type CommunityType,
} from "../lib/communityLeadership";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TITLES_PER_PERSON = 5;
const MAX_ASSIGNMENTS = 300;
const MAX_CUSTOM_TITLES = 100;
class LeadError extends Error { constructor(message: string, public status = 400) { super(message); } }
const NOT_AVAILABLE = () => new LeadError("Leadership titles aren't available yet.", 503);
const fail = (res: Response, e: unknown) => {
  if (e instanceof LeadError) return res.status(e.status).json({ error: e.message });
  if (missingTable(e as { code?: string; message?: string })) return res.status(503).json({ error: "Leadership titles aren't available yet." });
  return res.status(500).json({ error: "That didn't work. Please try again." });
};
const must = <T,>(r: { data: T; error: { code?: string; message: string } | null }) => { if (r.error) throw r.error; return r.data; };

async function caller(req: Request, res: Response) {
  const id = await verifyCaller(req);
  if (!id) { res.status(401).json({ error: "Please sign in." }); return null; }
  return id;
}
/** The community from the URL, and the caller must be one of its members (otherwise it simply isn't there). */
async function community(req: Request, userId: string): Promise<{ type: CommunityType; id: string }> {
  const type = String(req.params.type), id = String(req.params.id);
  if (!isCommunityType(type) || !UUID.test(id)) throw new LeadError("This community isn't available.", 404);
  if (!(await isCommunityMember(type, id, userId))) throw new LeadError("This community isn't available.", 404);
  return { type, id };
}
interface Actor { userId: string; owner: boolean; manage: boolean; holds: Set<Capability> }
async function actorIn(type: CommunityType, id: string, userId: string): Promise<Actor> {
  const owner = await hasOwnerAuthority(type, id, userId);
  const holds = new Set<Capability>();
  for (const c of SUPPORTED[type]) if (owner || (await hasCapability(type, id, userId, c))) holds.add(c);
  return { userId, owner, manage: holds.has("leadership.manage"), holds };
}
const requireManager = (a: Actor) => { if (!a.manage) throw new LeadError("Only this community's leaders with permission to assign titles can do that.", 403); };
const event = async (type: CommunityType, id: string, actor: string, ev: string, subject: string | null, detail: Record<string, unknown>) => {
  await db.from("p2p_group_events").insert({ target_type: EVENT_TARGET[type], target_id: id, actor_id: actor, subject_id: subject, event: ev, detail });
};

// ── The people in a community (for choosing who to give a title) ───────────────────────────────────────────────
async function membersOf(type: CommunityType, id: string): Promise<{ userId: string; role: string }[]> {
  const rows = <T,>(r: { data: unknown }) => (r.data ?? []) as T[];
  if (type === "family") {
    const [f, m] = await Promise.all([db.from("p2p_families").select("shepherd_id").eq("id", id).is("deleted_at", null).maybeSingle(), db.from("p2p_family_members").select("user_id,role").eq("family_id", id).eq("status", "active")]);
    const list = rows<{ user_id: string; role: string }>(m).map((x) => ({ userId: x.user_id, role: x.role }));
    const sh = (f.data as { shepherd_id?: string } | null)?.shepherd_id;
    if (sh) { const me = list.find((x) => x.userId === sh); if (me) me.role = "shepherd"; else list.push({ userId: sh, role: "shepherd" }); }
    return list;
  }
  if (type === "church") return rows<{ user_id: string; role: string }>(await db.from("p2p_church_members").select("user_id,role").eq("church_id", id).eq("is_active", true)).map((x) => ({ userId: x.user_id, role: x.role }));
  if (type === "circle") {
    const [c, m] = await Promise.all([db.from("p2p_peer_circles").select("leader_id").eq("id", id).maybeSingle(), db.from("p2p_peer_circle_members").select("user_id,role").eq("circle_id", id).eq("status", "active")]);
    const list = rows<{ user_id: string; role: string }>(m).map((x) => ({ userId: x.user_id, role: x.role }));
    const ld = (c.data as { leader_id?: string } | null)?.leader_id;
    if (ld) { const me = list.find((x) => x.userId === ld); if (me) me.role = "leader"; else list.push({ userId: ld, role: "leader" }); }
    return list;
  }
  if (type === "private_group") return rows<{ user_id: string; role: string }>(await db.from("p2p_conversation_members").select("user_id,role").eq("conversation_id", id)).map((x) => ({ userId: x.user_id, role: x.role }));
  return rows<{ user_id: string; role: string }>(await db.from("p2p_community_members").select("user_id,role").eq("community_id", id)).map((x) => ({ userId: x.user_id, role: x.role }));
}
/** Is this existing role an owner-level / leadership role worth showing in the leadership overview? */
const isLeadershipRole = (type: CommunityType, role: string) =>
  type === "family" ? role === "shepherd" || role === "co_shepherd"
  : type === "church" ? role !== "member"
  : type === "circle" ? role === "leader"
  : type === "private_group" ? role === "admin"
  : role === "owner" || role === "admin";

async function profiles(ids: string[]) {
  if (!ids.length) return new Map<string, { name: string; photoUrl: string | null }>();
  const rows = must(await db.from("p2p_profiles").select("id,full_name,photo_url").in("id", ids.slice(0, 1000))) as { id: string; full_name: string | null; photo_url: string | null }[];
  return new Map(rows.map((p) => [p.id, { name: p.full_name || "P2P participant", photoUrl: p.photo_url }]));
}

// ── Library ──────────────────────────────────────────────────────────────────────────────────────────────────────
router.get("/leadership/titles", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  res.set("Cache-Control", "private, max-age=3600");
  return res.json({
    categories: TITLE_CATEGORIES,
    capabilities: CAPABILITIES.map((c) => ({ key: c, ...CAPABILITY_INFO[c] })),
    supported: SUPPORTED, creatorTitle: CREATOR_TITLE,
  });
});

// ── Overview ─────────────────────────────────────────────────────────────────────────────────────────────────────
router.get("/leadership/:type/:id", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId);
    let available = true;
    let assignments: Assignment[] = [];
    try { assignments = await activeAssignments(type, id); } catch { assignments = []; }
    const { error: probe } = await db.from("p2p_community_leaders").select("id").limit(1);
    if (missingTable(probe)) available = false;
    const members = await membersOf(type, id);
    const roleOf = new Map(members.map((m) => [m.userId, m.role]));
    const memberIds = new Set(members.map((m) => m.userId));
    // Only current members are shown as leaders (someone who left keeps their history, not a live title).
    const live = assignments.filter((a) => memberIds.has(a.user_id));
    const peopleIds = [...new Set([...members.filter((m) => isLeadershipRole(type, m.role)).map((m) => m.userId), ...live.map((a) => a.user_id)])];
    const prof = await profiles(actor.manage ? [...memberIds] : peopleIds);
    const owners = new Set<string>();
    for (const p of peopleIds) if (await hasOwnerAuthority(type, id, p)) owners.add(p);
    let customTitles: { id: string; title: string; retired: boolean; inUse: number }[] = [];
    if (available) {
      const ct = (await db.from("p2p_community_custom_titles").select("id,title,retired_at").eq("community_type", type).eq("community_id", id).order("title")).data as { id: string; title: string; retired_at: string | null }[] | null;
      customTitles = (ct ?? []).filter((t) => actor.manage || !t.retired_at)
        .map((t) => ({ id: t.id, title: t.title, retired: !!t.retired_at, inUse: live.filter((a) => a.custom_title_id === t.id).length }));
    }
    const retired = new Set(customTitles.filter((t) => t.retired).map((t) => t.id));
    const people = peopleIds.map((p) => {
      const role = roleOf.get(p) ?? null;
      const mine = live.filter((a) => a.user_id === p);
      // Permissions are administrative detail: only managers (and the person themselves) see them.
      const showPerms = actor.manage || p === userId;
      return {
        userId: p, name: prof.get(p)?.name ?? "P2P participant", photoUrl: prof.get(p)?.photoUrl ?? null, isMe: p === userId,
        roleLabel: role && isLeadershipRole(type, role) ? OWNER_ROLE_LABEL[role] ?? null : null,
        fullAccess: showPerms ? owners.has(p) : undefined,
        titles: mine.map((a) => ({ id: a.id, title: a.title, titleKey: a.title_key, customTitleId: a.custom_title_id, retiredTitle: !!a.custom_title_id && retired.has(a.custom_title_id),
          ...(showPerms ? { permissions: a.permissions } : {}) })),
      };
    }).sort((a, b) => Number(owners.has(b.userId)) - Number(owners.has(a.userId)) || a.name.localeCompare(b.name));
    return res.json({
      type, id, available, canManage: actor.manage && available, isOwner: actor.owner,
      // What I can do here (so the app shows the right controls; the API checks again on every action).
      myPermissions: [...actor.holds], supported: SUPPORTED[type],
      // Managers may give only what they hold; owners may give everything supported.
      grantable: actor.owner ? SUPPORTED[type] : SUPPORTED[type].filter((c) => actor.holds.has(c) && c !== "leadership.manage"),
      people, customTitles,
      ...(actor.manage ? { members: members.map((m) => ({ userId: m.userId, name: prof.get(m.userId)?.name ?? "P2P participant", photoUrl: prof.get(m.userId)?.photoUrl ?? null, fullAccess: owners.has(m.userId) || undefined })) } : {}),
    });
  } catch (e) { return fail(res, e); }
});

// ── Resolving a chosen title ─────────────────────────────────────────────────────────────────────────────────────
async function resolveTitle(type: CommunityType, id: string, actor: Actor, b: Record<string, unknown>): Promise<{ title_key: string | null; custom_title_id: string | null; title: string }> {
  if (typeof b.titleKey === "string") {
    const st = STANDARD_TITLES.get(b.titleKey);
    if (!st) throw new LeadError("Choose a title from the list.");
    return { title_key: st.key, custom_title_id: null, title: st.title };
  }
  if (typeof b.customTitleId === "string") {
    if (!UUID.test(b.customTitleId)) throw new LeadError("Choose a title from the list.");
    const t = must(await db.from("p2p_community_custom_titles").select("id,title,retired_at").eq("id", b.customTitleId).eq("community_type", type).eq("community_id", id).maybeSingle()) as { id: string; title: string; retired_at: string | null } | null;
    if (!t) throw new LeadError("Choose a title from the list.");
    if (t.retired_at) throw new LeadError("That title has been retired. Choose another.", 409);
    return { title_key: null, custom_title_id: t.id, title: t.title };
  }
  if (b.customTitle !== undefined) {
    const c = cleanCustomTitle(b.customTitle);
    if ("error" in c) throw new LeadError(c.error);
    const st = standardMatch(c.title);
    if (st) return { title_key: st.key, custom_title_id: null, title: st.title }; // "pastor" → the standard "Pastor"
    return { title_key: null, ...(await customTitleFor(type, id, actor, c.title)) };
  }
  throw new LeadError("Choose a title.");
}
/** This community's custom title of that name — the existing one (case-insensitive) or a new one. */
async function customTitleFor(type: CommunityType, id: string, actor: Actor, title: string): Promise<{ custom_title_id: string; title: string }> {
  const all = must(await db.from("p2p_community_custom_titles").select("id,title,retired_at").eq("community_type", type).eq("community_id", id)) as { id: string; title: string; retired_at: string | null }[];
  const same = all.find((t) => !t.retired_at && t.title.toLowerCase() === title.toLowerCase());
  if (same) return { custom_title_id: same.id, title: same.title };
  if (all.filter((t) => !t.retired_at).length >= MAX_CUSTOM_TITLES) throw new LeadError(`A community can have up to ${MAX_CUSTOM_TITLES} custom titles.`, 409);
  const row = must(await db.from("p2p_community_custom_titles").insert({ community_type: type, community_id: id, title, created_by: actor.userId, updated_by: actor.userId }).select("id,title").single()) as { id: string; title: string };
  await event(type, id, actor.userId, "title_created", null, { title });
  return { custom_title_id: row.id, title: row.title };
}

/** The anti-escalation rules for giving / changing a responsibility. */
async function checkGrant(type: CommunityType, id: string, actor: Actor, targetId: string, permissions: Capability[], existing?: Assignment) {
  requireManager(actor);
  if (actor.owner) return;
  if (targetId === actor.userId) throw new LeadError("Another leader needs to change your own responsibilities.", 403);
  if (await hasOwnerAuthority(type, id, targetId)) throw new LeadError("Only the community's owner or administrators can change their responsibilities.", 403);
  if (existing?.permissions.includes("leadership.manage")) throw new LeadError("Only the community's owner or administrators can change another manager's responsibilities.", 403);
  if (permissions.includes("leadership.manage")) throw new LeadError("Only the community's owner or administrators can give permission to assign titles.", 403);
  const extra = permissions.filter((p) => !actor.holds.has(p));
  if (extra.length) throw new LeadError("You can only give permissions you hold yourself.", 403);
}

// ── Assignments ──────────────────────────────────────────────────────────────────────────────────────────────────
router.post("/leadership/:type/:id/assignments", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const target = typeof b.userId === "string" && UUID.test(b.userId) ? b.userId : null;
    if (!target || !(await isCommunityMember(type, id, target))) throw new LeadError("Choose a member of this community.");
    // Owner-level people already hold every permission through their role; their titles carry none.
    const targetOwner = await hasOwnerAuthority(type, id, target);
    const permissions = targetOwner ? [] : cleanPermissions(type, b.permissions);
    // Anyone with owner-level authority may set their OWN title (e.g. right after creating the community).
    if (!(target === userId && actor.owner)) await checkGrant(type, id, actor, target, permissions);
    const t = await resolveTitle(type, id, actor, b);
    const current = await activeAssignments(type, id);
    if (current.length >= MAX_ASSIGNMENTS) throw new LeadError("This community has reached the number of leadership titles it can hold.", 409);
    const theirs = current.filter((a) => a.user_id === target);
    if (theirs.some((a) => a.title.toLowerCase() === t.title.toLowerCase())) throw new LeadError(`They already hold the title “${t.title}”.`, 409);
    if (theirs.length >= MAX_TITLES_PER_PERSON) throw new LeadError(`A person can hold up to ${MAX_TITLES_PER_PERSON} titles in one community.`, 409);
    const { data, error } = await db.from("p2p_community_leaders").insert({ community_type: type, community_id: id, user_id: target, ...t, permissions, assigned_by: userId, updated_by: userId }).select("*").single();
    if (error) { if (missingTable(error)) throw NOT_AVAILABLE(); if (error.code === "23505") throw new LeadError(`They already hold the title “${t.title}”.`, 409); throw error; }
    await event(type, id, userId, "leader_assigned", target, { title: t.title, titleKey: t.title_key, customTitleId: t.custom_title_id, permissions });
    return res.json({ assignment: data });
  } catch (e) { return fail(res, e); }
});

async function assignmentIn(type: CommunityType, id: string, aid: string): Promise<Assignment> {
  if (!UUID.test(aid)) throw new LeadError("That title isn't available.", 404);
  const a = must(await db.from("p2p_community_leaders").select("*").eq("id", aid).eq("community_type", type).eq("community_id", id).is("removed_at", null).maybeSingle()) as Assignment | null;
  if (!a) throw new LeadError("That title isn't available.", 404);
  return a;
}

router.patch("/leadership/:type/:id/assignments/:assignmentId", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId);
    const a = await assignmentIn(type, id, String(req.params.assignmentId));
    const b = (req.body ?? {}) as Record<string, unknown>;
    const targetOwner = await hasOwnerAuthority(type, id, a.user_id);
    const permissions = b.permissions === undefined ? a.permissions : targetOwner ? [] : cleanPermissions(type, b.permissions);
    if (!(a.user_id === userId && actor.owner)) await checkGrant(type, id, actor, a.user_id, permissions, a);
    const changingTitle = b.titleKey !== undefined || b.customTitleId !== undefined || b.customTitle !== undefined;
    const t = changingTitle ? await resolveTitle(type, id, actor, b) : { title_key: a.title_key, custom_title_id: a.custom_title_id, title: a.title };
    const patch = { ...t, permissions, updated_by: userId, updated_at: new Date().toISOString() };
    const { error } = await db.from("p2p_community_leaders").update(patch).eq("id", a.id).is("removed_at", null);
    if (error) { if (error.code === "23505") throw new LeadError(`They already hold the title “${t.title}”.`, 409); throw error; }
    if (t.title !== a.title) await event(type, id, userId, "leader_title_changed", a.user_id, { assignmentId: a.id, previous: a.title, next: t.title });
    const before = [...a.permissions].sort().join(","), after = [...permissions].sort().join(",");
    if (before !== after) await event(type, id, userId, "leader_permissions_changed", a.user_id, { assignmentId: a.id, title: t.title, previous: a.permissions, next: permissions });
    return res.json({ saved: true });
  } catch (e) { return fail(res, e); }
});

router.delete("/leadership/:type/:id/assignments/:assignmentId", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId);
    const a = await assignmentIn(type, id, String(req.params.assignmentId));
    // Anyone may step down from their own title; removing someone else's follows the same rules as changing it.
    if (a.user_id !== userId) await checkGrant(type, id, actor, a.user_id, [], a);
    must(await db.from("p2p_community_leaders").update({ removed_at: new Date().toISOString(), removed_by: userId }).eq("id", a.id).is("removed_at", null));
    await event(type, id, userId, a.user_id === userId ? "leader_stepped_down" : "leader_removed", a.user_id, { assignmentId: a.id, title: a.title, permissions: a.permissions });
    return res.json({ removed: true });
  } catch (e) { return fail(res, e); }
});

// ── Custom titles ────────────────────────────────────────────────────────────────────────────────────────────────
router.post("/leadership/:type/:id/titles", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId); requireManager(actor);
    const c = cleanCustomTitle(req.body?.title);
    if ("error" in c) throw new LeadError(c.error);
    const st = standardMatch(c.title);
    if (st) throw new LeadError(`“${st.title}” is already in the P2P title list — choose it there.`, 409);
    return res.json({ title: await customTitleFor(type, id, actor, c.title) });
  } catch (e) { return fail(res, e); }
});

router.patch("/leadership/:type/:id/titles/:titleId", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId); requireManager(actor);
    if (!UUID.test(String(req.params.titleId))) throw new LeadError("That title isn't available.", 404);
    const t = must(await db.from("p2p_community_custom_titles").select("id,title,retired_at").eq("id", String(req.params.titleId)).eq("community_type", type).eq("community_id", id).maybeSingle()) as { id: string; title: string; retired_at: string | null } | null;
    if (!t) throw new LeadError("That title isn't available.", 404);
    const c = cleanCustomTitle(req.body?.title);
    if ("error" in c) throw new LeadError(c.error);
    const st = standardMatch(c.title);
    if (st) throw new LeadError(`“${st.title}” is already in the P2P title list.`, 409);
    if (c.title === t.title) return res.json({ saved: true });
    const { error } = await db.from("p2p_community_custom_titles").update({ title: c.title, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", t.id);
    if (error) { if (error.code === "23505") throw new LeadError("This community already has a title with that name.", 409); throw error; }
    // Current holders show the new name; their history keeps the old one.
    must(await db.from("p2p_community_leaders").update({ title: c.title, updated_by: userId, updated_at: new Date().toISOString() }).eq("custom_title_id", t.id).is("removed_at", null));
    await event(type, id, userId, "title_renamed", null, { titleId: t.id, previous: t.title, next: c.title });
    return res.json({ saved: true });
  } catch (e) { return fail(res, e); }
});

router.post("/leadership/:type/:id/titles/:titleId/retire", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId); requireManager(actor);
    if (!UUID.test(String(req.params.titleId))) throw new LeadError("That title isn't available.", 404);
    const t = must(await db.from("p2p_community_custom_titles").select("id,title,retired_at").eq("id", String(req.params.titleId)).eq("community_type", type).eq("community_id", id).maybeSingle()) as { id: string; title: string; retired_at: string | null } | null;
    if (!t) throw new LeadError("That title isn't available.", 404);
    const retire = req.body?.retired !== false;
    // Retiring stops NEW use only; people who already hold it keep it (and their history) until a leader changes it.
    const { error } = await db.from("p2p_community_custom_titles").update(retire ? { retired_at: new Date().toISOString(), retired_by: userId } : { retired_at: null, retired_by: null, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", t.id);
    if (error) { if (error.code === "23505") throw new LeadError("An active title with that name already exists.", 409); throw error; }
    await event(type, id, userId, retire ? "title_retired" : "title_restored", null, { titleId: t.id, title: t.title });
    return res.json({ retired: retire });
  } catch (e) { return fail(res, e); }
});

// ── History ──────────────────────────────────────────────────────────────────────────────────────────────────────
const HISTORY_EVENTS = ["leader_assigned", "leader_title_changed", "leader_permissions_changed", "leader_removed", "leader_stepped_down", "title_created", "title_renamed", "title_retired", "title_restored"];
router.get("/leadership/:type/:id/history", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { type, id } = await community(req, userId);
    const actor = await actorIn(type, id, userId); requireManager(actor);
    const rows = must(await db.from("p2p_group_events").select("event,actor_id,subject_id,detail,created_at").eq("target_type", EVENT_TARGET[type]).eq("target_id", id).in("event", HISTORY_EVENTS).order("created_at", { ascending: false }).limit(200)) as { event: string; actor_id: string | null; subject_id: string | null; detail: Record<string, unknown>; created_at: string }[];
    const prof = await profiles([...new Set(rows.flatMap((r) => [r.actor_id, r.subject_id]).filter((x): x is string => !!x))]);
    return res.json({ events: rows.map((r) => ({ event: r.event, at: r.created_at, actor: r.actor_id ? prof.get(r.actor_id)?.name ?? "P2P participant" : null, subject: r.subject_id ? prof.get(r.subject_id)?.name ?? "P2P participant" : null, detail: r.detail })) });
  } catch (e) { return fail(res, e); }
});

export default router;
