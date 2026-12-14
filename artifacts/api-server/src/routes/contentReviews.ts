import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import { audit } from "../lib/adminIdentity";

// P2P Content Review Portal (owner brief 2026-12-14; docs/content-review/plan.md; migration 280). Mounted at
// /content-reviews.
//
// Admins (super_admin, admin_content) build a review package from existing content — lessons, modules, plans /
// courses, categories, mixed — invite reviewers by their own P2P accounts, follow progress and manage feedback.
// Reviewers, after accepting, may READ the lessons inside an active package (the app opens them in the existing
// read-only preview: no answers, progress, completion or locks are touched for anyone) and write only their own
// feedback. Nothing here can change learning content. Every rule is enforced here, not in the app.

type Req = Request<Record<string, string>> & { me?: string };
const router = Router();
const bad = (res: Response, msg: string, code = 400) => res.status(code).json({ error: msg });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const notReady = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|Could not find the table/i.test(e.message ?? ""));
const NOT_READY = "The Content Review Portal opens with the next update.";

const ITEM_TYPES = ["category", "curriculum", "module", "lesson"] as const;
type ItemType = (typeof ITEM_TYPES)[number];
const FEEDBACK_CATEGORIES = ["spelling_grammar", "scripture_accuracy", "factual_accuracy", "clarity", "missing_information", "missing_scripture", "context", "structure", "resources", "improvement", "other"];
const ACTIVE = ["awaiting_review", "in_review", "feedback_submitted", "changes_required", "reviewed"];

async function event(reviewId: string, actorId: string | null, action: string, detail: Record<string, unknown> = {}) {
  try { await db.from("p2p_content_review_events").insert({ review_id: reviewId, actor_id: actorId, action, detail }); } catch { /* history never blocks */ }
}
async function notify(userIds: (string | null | undefined)[], title: string, message: string, type: string, data: Record<string, unknown>) {
  const rows = [...new Set(userIds.filter((x): x is string => !!x))].map((user_id) => ({ user_id, title, message, notification_type: type, data }));
  if (rows.length) { try { await db.from("p2p_notifications").insert(rows); } catch { /* never blocks */ } }
}

/** Package with its expiry applied (an overdue active package becomes 'expired'). */
async function loadReview(id: string) {
  const { data, error } = await db.from("p2p_content_reviews").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (data && data.expires_at && ACTIVE.includes(data.status) && Date.parse(data.expires_at) < Date.now()) {
    await db.from("p2p_content_reviews").update({ status: "expired", updated_at: new Date().toISOString() }).eq("id", id);
    await event(id, null, "expired");
    data.status = "expired";
  }
  return data;
}

// ── Content tree: expand package items into category → plan/course → module → lesson ────────────────────────────
interface Node { type: "category" | "curriculum" | "module" | "lesson"; id: string; title: string; status?: string | null; children?: Node[] }

async function curriculumNode(id: string, title?: string, status?: string | null): Promise<Node> {
  const { data: c } = title ? { data: { title, status } } : await db.from("p2p_curriculums").select("title,status").eq("id", id).maybeSingle();
  const { data: mods } = await db.from("p2p_modules").select("id,title,status,order_index").eq("curriculum_id", id).order("order_index");
  const modIds = (mods ?? []).map((m) => m.id);
  const { data: les } = modIds.length ? await db.from("p2p_lessons").select("id,module_id,title,status,order_index").in("module_id", modIds).order("order_index") : { data: [] as any[] };
  return {
    type: "curriculum", id, title: c?.title ?? "Untitled", status: c?.status ?? null,
    children: (mods ?? []).map((m) => ({ type: "module" as const, id: m.id, title: m.title, status: m.status,
      children: (les ?? []).filter((l: any) => l.module_id === m.id).map((l: any) => ({ type: "lesson" as const, id: l.id, title: l.title, status: l.status })) })),
  };
}
async function moduleNode(id: string): Promise<Node | null> {
  const { data: m } = await db.from("p2p_modules").select("id,title,status").eq("id", id).maybeSingle();
  if (!m) return null;
  const { data: les } = await db.from("p2p_lessons").select("id,title,status,order_index").eq("module_id", id).order("order_index");
  return { type: "module", id, title: m.title, status: m.status, children: (les ?? []).map((l) => ({ type: "lesson" as const, id: l.id, title: l.title, status: l.status })) };
}
async function categoryNode(id: string, depth = 0): Promise<Node | null> {
  const { data: cat } = await db.from("p2p_curriculums").select("id,title,status,type").eq("id", id).maybeSingle();
  if (!cat) return null;
  const { data: kids } = await db.from("p2p_curriculums").select("id,title,status,type").eq("parent_category_id", id).order("title");
  const children: Node[] = [];
  for (const k of kids ?? []) {
    if (k.type === "plan_category") { if (depth < 2) { const sub = await categoryNode(k.id, depth + 1); if (sub) children.push(sub); } }
    else children.push(await curriculumNode(k.id, k.title, k.status));
  }
  return { type: "category", id, title: cat.title, status: cat.status, children };
}
async function itemNode(type: ItemType, id: string): Promise<Node | null> {
  if (type === "lesson") {
    const { data: l } = await db.from("p2p_lessons").select("id,title,status").eq("id", id).maybeSingle();
    return l ? { type: "lesson", id, title: l.title, status: l.status } : null;
  }
  if (type === "module") return moduleNode(id);
  if (type === "curriculum") { const { data: c } = await db.from("p2p_curriculums").select("id").eq("id", id).maybeSingle(); return c ? curriculumNode(id) : null; }
  return categoryNode(id);
}
async function packageTree(reviewId: string): Promise<Node[]> {
  const { data: items } = await db.from("p2p_content_review_items").select("item_type,item_id").eq("review_id", reviewId).order("position");
  const out: Node[] = [];
  for (const it of items ?? []) { const n = await itemNode(it.item_type as ItemType, it.item_id); if (n) out.push(n); }
  return out;
}
const collect = (nodes: Node[], acc = { lessons: new Set<string>(), modules: new Set<string>(), curricula: new Set<string>(), categories: new Set<string>() }) => {
  for (const n of nodes) {
    if (n.type === "lesson") acc.lessons.add(n.id); else if (n.type === "module") acc.modules.add(n.id);
    else if (n.type === "curriculum") acc.curricula.add(n.id); else acc.categories.add(n.id);
    if (n.children) collect(n.children, acc);
  }
  return acc;
};
const lessonCount = (nodes: Node[]) => collect(nodes).lessons.size;

// Small cache: the set of ids inside a package (lessons are checked often while reading).
const scopeCache = new Map<string, { at: number; scope: ReturnType<typeof collect> }>();
async function packageScope(reviewId: string) {
  const hit = scopeCache.get(reviewId);
  if (hit && Date.now() - hit.at < 60_000) return hit.scope;
  const scope = collect(await packageTree(reviewId));
  scopeCache.set(reviewId, { at: Date.now(), scope });
  return scope;
}

/** May this person READ this package now? accepted (or finished) invitation, not revoked/expired; package active. */
async function reviewerAccess(userId: string, reviewId: string) {
  const review = await loadReview(reviewId);
  if (!review) return { ok: false as const, why: "Not found.", code: 404 };
  const { data: me } = await db.from("p2p_content_reviewers").select("*").eq("review_id", reviewId).eq("user_id", userId).maybeSingle();
  if (!me || me.status === "revoked" || me.status === "declined") return { ok: false as const, why: "You don't have access to this review.", code: 403 };
  if (me.status === "invited") return { ok: false as const, why: "Accept the invitation first.", code: 403, review, me };
  if (!ACTIVE.includes(review.status)) return { ok: false as const, why: review.status === "expired" ? "This review has ended." : review.status === "closed" ? "This review is closed." : "This review isn't open yet.", code: 403, review, me };
  return { ok: true as const, review, me };
}

router.use(async (req: Req, res, next) => {
  if (req.path.startsWith("/admin")) return next(); // admin routes use requireAdmin
  const me = await verifyCaller(req);
  if (!me) { bad(res, "Sign in required.", 401); return; }
  req.me = me; next();
});

// ═══ Reviewer ═══════════════════════════════════════════════════════════════════════════════════════════════════
router.get("/mine", async (req: Req, res) => {
  const { data, error } = await db.from("p2p_content_reviewers").select("review_id,status,invited_at,invite_expires_at,responded_at,completed_at").eq("user_id", req.me!).neq("status", "revoked");
  if (notReady(error)) return res.json({ ready: false, reviews: [] });
  if (error) return bad(res, "Reviews couldn't load.", 500);
  const ids = (data ?? []).map((r) => r.review_id);
  const reviews = [];
  for (const r of data ?? []) {
    const p = await loadReview(r.review_id);
    if (!p || p.status === "draft") continue;
    const inviteExpired = r.status === "invited" && r.invite_expires_at && Date.parse(r.invite_expires_at) < Date.now();
    reviews.push({ id: p.id, title: p.title, status: p.status, expiresAt: p.expires_at, myStatus: inviteExpired ? "invite_expired" : r.status, invitedAt: r.invited_at, completedAt: r.completed_at });
  }
  void ids;
  return res.json({ ready: true, reviews });
});

router.post("/:id/respond", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  const accept = req.body?.accept === true;
  const { data: me, error } = await db.from("p2p_content_reviewers").select("*").eq("review_id", req.params.id).eq("user_id", req.me!).maybeSingle();
  if (notReady(error)) return bad(res, NOT_READY, 503);
  if (!me || me.status !== "invited") return bad(res, "There's no open invitation.", 404);
  if (me.invite_expires_at && Date.parse(me.invite_expires_at) < Date.now()) return bad(res, "This invitation has expired.", 410);
  const review = await loadReview(req.params.id);
  if (!review || !ACTIVE.includes(review.status)) return bad(res, "This review isn't open.", 409);
  await db.from("p2p_content_reviewers").update({ status: accept ? "accepted" : "declined", responded_at: new Date().toISOString() }).eq("review_id", req.params.id).eq("user_id", req.me!);
  await event(req.params.id, req.me!, accept ? "invitation_accepted" : "invitation_declined");
  await notify([review.created_by], accept ? "Reviewer accepted" : "Reviewer declined", `${accept ? "A reviewer accepted" : "A reviewer declined"} "${review.title}".`, accept ? "content_review_accepted" : "content_review_declined", { reviewId: review.id });
  return res.json({ ok: true });
});

router.get("/:id", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  try {
    const a = await reviewerAccess(req.me!, req.params.id);
    if (!a.ok) {
      // An invited person may see what they're being asked to do before accepting (title, instructions, scope).
      if ("me" in a && a.me?.status === "invited" && a.review && ACTIVE.includes(a.review.status)) {
        const tree = await packageTree(a.review.id);
        return res.json({ review: { id: a.review.id, title: a.review.title, instructions: a.review.instructions, status: a.review.status, expiresAt: a.review.expires_at },
          myStatus: "invited", scope: tree.map((n) => ({ type: n.type, title: n.title })), lessonCount: lessonCount(tree), tree: [], feedback: [] });
      }
      return bad(res, a.why, a.code);
    }
    const { review, me } = a;
    if (!me.first_opened_at) {
      await db.from("p2p_content_reviewers").update({ first_opened_at: new Date().toISOString() }).eq("review_id", review.id).eq("user_id", req.me!);
      await event(review.id, req.me!, "opened");
      if (review.status === "awaiting_review") { await db.from("p2p_content_reviews").update({ status: "in_review", updated_at: new Date().toISOString() }).eq("id", review.id); review.status = "in_review"; }
    }
    const tree = await packageTree(review.id);
    const { data: fb } = await db.from("p2p_content_review_feedback").select("id,level,target_id,lesson_id,section_id,quoted_text,category,description,suggestion,comments,status,created_at,updated_at")
      .eq("review_id", review.id).eq("reviewer_id", req.me!).neq("status", "withdrawn").order("created_at", { ascending: false });
    return res.json({
      review: { id: review.id, title: review.title, instructions: review.instructions, status: review.status, expiresAt: review.expires_at },
      myStatus: me.status, tree, lessonCount: lessonCount(tree),
      feedback: (fb ?? []).map((f) => ({ id: f.id, level: f.level, targetId: f.target_id, lessonId: f.lesson_id, sectionId: f.section_id, quotedText: f.quoted_text, category: f.category,
        description: f.description, suggestion: f.suggestion, comments: f.comments, status: f.status, createdAt: f.created_at, updatedAt: f.updated_at })),
    });
  } catch (e: any) { return notReady(e) ? bad(res, NOT_READY, 503) : bad(res, "The review couldn't load.", 500); }
});

// Lesson screen in review mode asks: may I open this lesson read-only for this package?
router.get("/:id/lessons/:lessonId/access", async (req: Req, res) => {
  if (!UUID.test(req.params.id) || !UUID.test(req.params.lessonId)) return res.json({ allowed: false });
  try {
    const a = await reviewerAccess(req.me!, req.params.id);
    if (!a.ok) return res.json({ allowed: false, reason: a.why });
    const scope = await packageScope(a.review.id);
    if (!scope.lessons.has(req.params.lessonId)) return res.json({ allowed: false, reason: "This lesson isn't part of the review." });
    return res.json({ allowed: true, reviewTitle: a.review.title, reviewStatus: a.review.status });
  } catch { return res.json({ allowed: false }); }
});

async function validTarget(reviewId: string, level: string, targetId: string | null, lessonId: string | null) {
  const scope = await packageScope(reviewId);
  if (level === "lesson" || level === "section") return !!lessonId && scope.lessons.has(lessonId);
  if (!targetId) return false;
  if (level === "module") return scope.modules.has(targetId);
  if (level === "curriculum") return scope.curricula.has(targetId);
  if (level === "category") return scope.categories.has(targetId);
  return false;
}

router.post("/:id/feedback", async (req: Req, res) => {
  if (!UUID.test(req.params.id)) return bad(res, "Not found.", 404);
  try {
    const a = await reviewerAccess(req.me!, req.params.id);
    if (!a.ok) return bad(res, a.why, a.code);
    const b = req.body ?? {};
    const level = ["category", "curriculum", "module", "lesson", "section"].includes(b.level) ? b.level : "lesson";
    const lessonId = UUID.test(String(b.lessonId ?? "")) ? String(b.lessonId) : null;
    const targetId = UUID.test(String(b.targetId ?? "")) ? String(b.targetId) : lessonId;
    if (!(await validTarget(a.review.id, level, targetId, lessonId))) return bad(res, "That part isn't in this review.");
    const description = str(b.description, 4000), suggestion = str(b.suggestion, 4000), comments = str(b.comments, 4000);
    if (!description && !suggestion && !comments) return bad(res, "Write what you noticed or suggest a correction.");
    let sectionId = UUID.test(String(b.sectionId ?? "")) ? String(b.sectionId) : null;
    if (sectionId) { const { data: s } = await db.from("p2p_lesson_sections").select("lesson_id").eq("id", sectionId).maybeSingle(); if (!s || s.lesson_id !== lessonId) sectionId = null; }
    // Which version of the lesson the reviewer read (so later edits never make the feedback ambiguous).
    const { data: les } = lessonId ? await db.from("p2p_lessons").select("version,last_edited_at").eq("id", lessonId).maybeSingle() : { data: null };
    const { data: row, error } = await db.from("p2p_content_review_feedback").insert({
      review_id: a.review.id, reviewer_id: req.me!, level: sectionId ? "section" : level, target_id: targetId, lesson_id: lessonId, section_id: sectionId,
      quoted_text: str(b.quotedText, 2000) || null, category: FEEDBACK_CATEGORIES.includes(b.category) ? b.category : "other",
      description: description || null, suggestion: suggestion || null, comments: comments || null,
      content_version: les?.version ?? null, content_edited_at: les?.last_edited_at ?? null,
    }).select("id").single();
    if (error) return bad(res, "The feedback couldn't be saved.", 500);
    if (["awaiting_review", "in_review"].includes(a.review.status)) await db.from("p2p_content_reviews").update({ status: "feedback_submitted", updated_at: new Date().toISOString() }).eq("id", a.review.id);
    await event(a.review.id, req.me!, "feedback_submitted", { feedbackId: row.id, level, lessonId });
    await notify([a.review.created_by], "New review feedback", `New feedback on "${a.review.title}".`, "content_review_feedback", { reviewId: a.review.id });
    return res.json({ ok: true, id: row.id });
  } catch (e: any) { return notReady(e) ? bad(res, NOT_READY, 503) : bad(res, "The feedback couldn't be saved.", 500); }
});

// Own feedback: edit or withdraw, while the review is open and the feedback is still open.
router.patch("/:id/feedback/:fid", async (req: Req, res) => {
  const a = await reviewerAccess(req.me!, req.params.id).catch(() => null);
  if (!a?.ok) return bad(res, a?.why ?? "Not found.", a?.code ?? 404);
  const { data: f } = await db.from("p2p_content_review_feedback").select("id,reviewer_id,status,review_id").eq("id", req.params.fid).maybeSingle();
  if (!f || f.review_id !== a.review.id || f.reviewer_id !== req.me) return bad(res, "Not found.", 404);
  if (f.status !== "open") return bad(res, "This feedback has already been handled.", 409);
  const b = req.body ?? {};
  const u: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (b.withdraw === true) u.status = "withdrawn";
  for (const k of ["description", "suggestion", "comments"] as const) if (typeof b[k] === "string") u[k] = str(b[k], 4000) || null;
  if (FEEDBACK_CATEGORIES.includes(b.category)) u.category = b.category;
  await db.from("p2p_content_review_feedback").update(u).eq("id", f.id);
  await event(a.review.id, req.me!, b.withdraw === true ? "feedback_withdrawn" : "feedback_edited", { feedbackId: f.id });
  return res.json({ ok: true });
});

router.post("/:id/complete", async (req: Req, res) => {
  const a = await reviewerAccess(req.me!, req.params.id).catch(() => null);
  if (!a?.ok) return bad(res, a?.why ?? "Not found.", a?.code ?? 404);
  await db.from("p2p_content_reviewers").update({ status: "completed", completed_at: new Date().toISOString() }).eq("review_id", a.review.id).eq("user_id", req.me!);
  await event(a.review.id, req.me!, "reviewer_finished");
  await notify([a.review.created_by], "A reviewer has finished", `A reviewer finished "${a.review.title}".`, "content_review_completed", { reviewId: a.review.id });
  return res.json({ ok: true });
});

// ═══ Admin (super_admin + admin_content) ═══════════════════════════════════════════════════════════════════════
const admin = [requireAdmin, requireRole("admin_content")] as const;
const actor = (req: Request) => ((req as any).adminUserId as string | undefined) ?? null;
const role = (req: Request) => ((req as any).adminRole as string | undefined) ?? null;

router.get("/admin/list", ...admin, async (_req, res) => {
  const { data, error } = await db.from("p2p_content_reviews").select("*").order("created_at", { ascending: false }).limit(200);
  if (notReady(error)) return res.json({ ready: false, reviews: [] });
  if (error) return bad(res, "Reviews couldn't load.", 500);
  const ids = (data ?? []).map((r) => r.id);
  const [revs, fbs] = await Promise.all([
    ids.length ? db.from("p2p_content_reviewers").select("review_id,status").in("review_id", ids) : { data: [] as any[] },
    ids.length ? db.from("p2p_content_review_feedback").select("review_id,status").in("review_id", ids).neq("status", "withdrawn") : { data: [] as any[] },
  ]);
  return res.json({ ready: true, reviews: (data ?? []).map((r) => ({
    id: r.id, title: r.title, status: r.status, expiresAt: r.expires_at, createdAt: r.created_at,
    reviewers: (revs.data ?? []).filter((x: any) => x.review_id === r.id && x.status !== "revoked").length,
    feedbackOpen: (fbs.data ?? []).filter((x: any) => x.review_id === r.id && x.status === "open").length,
    feedbackTotal: (fbs.data ?? []).filter((x: any) => x.review_id === r.id).length,
  })) });
});

// Find content to add: categories, plans/courses, modules, lessons by title.
router.get("/admin/content-search", ...admin, async (req, res) => {
  const q = str(req.query.q, 100).replace(/[%_,()]/g, " ");
  if (q.length < 2) return res.json({ results: [] });
  const [cur, mods, les] = await Promise.all([
    db.from("p2p_curriculums").select("id,title,type,status").ilike("title", `%${q}%`).in("type", ["plan_category", "plan", "core"]).limit(20),
    db.from("p2p_modules").select("id,title,status,curriculum_id").ilike("title", `%${q}%`).limit(20),
    db.from("p2p_lessons").select("id,title,status,module_id").ilike("title", `%${q}%`).limit(25),
  ]);
  return res.json({ results: [
    ...(cur.data ?? []).map((c) => ({ type: c.type === "plan_category" ? "category" : "curriculum", id: c.id, title: c.title, status: c.status, kind: c.type === "plan_category" ? "Category" : c.type === "plan" ? "Plan" : "Course" })),
    ...(mods.data ?? []).map((m) => ({ type: "module", id: m.id, title: m.title, status: m.status, kind: "Module" })),
    ...(les.data ?? []).map((l) => ({ type: "lesson", id: l.id, title: l.title, status: l.status, kind: "Lesson" })),
  ] });
});

router.get("/admin/people-search", ...admin, async (req, res) => {
  const q = str(req.query.q, 60).replace(/^@/, "").replace(/[%_,()]/g, " ");
  if (q.length < 2) return res.json({ people: [] });
  const { data } = await db.from("p2p_profiles").select("id,full_name,username,photo_url").or(`username.ilike.%${q}%,full_name.ilike.%${q}%`).limit(12);
  return res.json({ people: (data ?? []).map((p) => ({ id: p.id, name: p.full_name, username: p.username, photoUrl: p.photo_url })) });
});

router.post("/admin", ...admin, async (req, res) => {
  const b = req.body ?? {};
  const title = str(b.title, 160);
  if (title.length < 3) return bad(res, "Give the review a title.");
  const items: { type: ItemType; id: string }[] = (Array.isArray(b.items) ? b.items : []).filter((i: any) => ITEM_TYPES.includes(i?.type) && UUID.test(String(i?.id))).slice(0, 200);
  if (!items.length) return bad(res, "Choose what should be reviewed.");
  const expiresAt = typeof b.expiresAt === "string" && !Number.isNaN(Date.parse(b.expiresAt)) ? new Date(b.expiresAt).toISOString() : null;
  const { data: r, error } = await db.from("p2p_content_reviews").insert({ title, instructions: str(b.instructions, 6000) || null, expires_at: expiresAt, created_by: actor(req) }).select("id").single();
  if (notReady(error)) return bad(res, NOT_READY, 503);
  if (error) return bad(res, "The review couldn't be created.", 500);
  const rows = [];
  for (let i = 0; i < items.length; i++) { const n = await itemNode(items[i].type, items[i].id); if (n) rows.push({ review_id: r.id, item_type: items[i].type, item_id: items[i].id, title: n.title, position: i }); }
  if (rows.length) await db.from("p2p_content_review_items").insert(rows);
  await event(r.id, actor(req), "created", { items: rows.map((x) => ({ type: x.item_type, id: x.item_id, title: x.title })) });
  await audit({ adminUserId: actor(req), adminRole: role(req), action: "content_review_created", targetType: "content_review", targetId: r.id, detail: { title, items: rows.length } });
  return res.json({ ok: true, id: r.id });
});

router.get("/admin/:id", ...admin, async (req, res) => {
  if (!UUID.test(String(req.params.id))) return bad(res, "Not found.", 404);
  try {
    const review = await loadReview(String(req.params.id));
    if (!review) return bad(res, "Not found.", 404);
    const [items, reviewers, feedback, events, tree] = await Promise.all([
      db.from("p2p_content_review_items").select("item_type,item_id,title,position").eq("review_id", review.id).order("position"),
      db.from("p2p_content_reviewers").select("*").eq("review_id", review.id),
      db.from("p2p_content_review_feedback").select("*").eq("review_id", review.id).order("created_at", { ascending: false }),
      db.from("p2p_content_review_events").select("actor_id,action,detail,created_at").eq("review_id", review.id).order("created_at", { ascending: false }).limit(300),
      packageTree(review.id),
    ]);
    const people = [...new Set([...(reviewers.data ?? []).map((r) => r.user_id), ...(feedback.data ?? []).map((f) => f.reviewer_id), ...(events.data ?? []).map((e) => e.actor_id), review.created_by].filter(Boolean))];
    const { data: profs } = people.length ? await db.from("p2p_profiles").select("id,full_name,username").in("id", people) : { data: [] as any[] };
    const name = new Map((profs ?? []).map((p: any) => [p.id, p.full_name || p.username || "Member"]));
    // Titles for feedback targets (lessons / modules / curricula / categories) and sections.
    const titleOf = new Map<string, string>();
    const walk = (ns: Node[], path: string[] = []) => { for (const n of ns) { titleOf.set(n.id, [...path, n.title].join(" › ")); if (n.children) walk(n.children, [...path, n.title]); } };
    walk(tree);
    const secIds = [...new Set((feedback.data ?? []).map((f) => f.section_id).filter(Boolean))];
    const { data: secs } = secIds.length ? await db.from("p2p_lesson_sections").select("id,title,section_order").in("id", secIds) : { data: [] as any[] };
    const secTitle = new Map((secs ?? []).map((s: any) => [s.id, s.title || `Section ${s.section_order}`]));
    const lessonIds = [...new Set((feedback.data ?? []).map((f) => f.lesson_id).filter(Boolean))];
    const { data: lesNow } = lessonIds.length ? await db.from("p2p_lessons").select("id,version").in("id", lessonIds) : { data: [] as any[] };
    const versionNow = new Map((lesNow ?? []).map((l: any) => [l.id, l.version]));
    return res.json({
      review: { id: review.id, title: review.title, instructions: review.instructions, status: review.status, expiresAt: review.expires_at, createdAt: review.created_at, createdBy: name.get(review.created_by) ?? null, closedAt: review.closed_at },
      items: (items.data ?? []).map((i) => ({ type: i.item_type, id: i.item_id, title: i.title })),
      tree, lessonCount: lessonCount(tree),
      reviewers: (reviewers.data ?? []).map((r) => ({ userId: r.user_id, name: name.get(r.user_id) ?? "Member", status: r.status, invitedAt: r.invited_at, inviteExpiresAt: r.invite_expires_at, respondedAt: r.responded_at, firstOpenedAt: r.first_opened_at, completedAt: r.completed_at, revokedAt: r.revoked_at })),
      feedback: (feedback.data ?? []).map((f) => ({
        id: f.id, reviewerId: f.reviewer_id, reviewer: name.get(f.reviewer_id) ?? "Reviewer", level: f.level, targetId: f.target_id, target: titleOf.get(f.target_id ?? f.lesson_id) ?? null,
        lessonId: f.lesson_id, section: f.section_id ? secTitle.get(f.section_id) ?? "A section" : null, quotedText: f.quoted_text, category: f.category,
        description: f.description, suggestion: f.suggestion, comments: f.comments, status: f.status, adminNote: f.admin_note,
        versionThen: f.content_version, versionNow: f.lesson_id ? versionNow.get(f.lesson_id) ?? null : null, lessonChangedSince: !!(f.lesson_id && f.content_version != null && versionNow.get(f.lesson_id) != null && versionNow.get(f.lesson_id) !== f.content_version),
        createdAt: f.created_at, addressedAt: f.addressed_at, addressedBy: f.addressed_by ? name.get(f.addressed_by) ?? null : null,
      })),
      history: (events.data ?? []).map((e) => ({ actor: e.actor_id ? name.get(e.actor_id) ?? "Someone" : "P2P", action: e.action, detail: e.detail, at: e.created_at })),
    });
  } catch (e: any) { return notReady(e) ? bad(res, NOT_READY, 503) : bad(res, "The review couldn't load.", 500); }
});

router.patch("/admin/:id", ...admin, async (req, res) => {
  const review = await loadReview(String(req.params.id)).catch(() => null);
  if (!review) return bad(res, "Not found.", 404);
  const b = req.body ?? {};
  const u: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof b.title === "string" && b.title.trim().length >= 3) u.title = str(b.title, 160);
  if (typeof b.instructions === "string") u.instructions = str(b.instructions, 6000) || null;
  if (b.expiresAt === null) u.expires_at = null;
  else if (typeof b.expiresAt === "string" && !Number.isNaN(Date.parse(b.expiresAt))) u.expires_at = new Date(b.expiresAt).toISOString();
  const transitions: Record<string, { to: string; from: string[] }> = {
    send: { to: "awaiting_review", from: ["draft"] },
    changes_required: { to: "changes_required", from: ACTIVE },
    reviewed: { to: "reviewed", from: ACTIVE },
    reopen: { to: "in_review", from: ["reviewed", "changes_required", "closed", "expired"] },
    close: { to: "closed", from: ["draft", ...ACTIVE, "expired"] },
  };
  const action = typeof b.action === "string" ? b.action : null;
  if (action) {
    const t = transitions[action];
    if (!t || !t.from.includes(review.status)) return bad(res, "That can't be done in the review's current state.", 409);
    u.status = t.to;
    if (t.to === "closed") { u.closed_at = new Date().toISOString(); u.closed_by = actor(req); }
    if (action === "reopen" && review.expires_at && Date.parse(review.expires_at) < Date.now() && !u.expires_at) return bad(res, "Set a new expiry date to reopen it.");
  }
  // Items: add / remove (not once closed).
  if ((Array.isArray(b.addItems) || Array.isArray(b.removeItems)) && review.status === "closed") return bad(res, "Reopen the review to change its content.", 409);
  await db.from("p2p_content_reviews").update(u).eq("id", review.id);
  if (Array.isArray(b.addItems)) {
    const { data: cur } = await db.from("p2p_content_review_items").select("position").eq("review_id", review.id).order("position", { ascending: false }).limit(1);
    let pos = (cur?.[0]?.position ?? -1) + 1;
    for (const it of b.addItems.slice(0, 100)) {
      if (!ITEM_TYPES.includes(it?.type) || !UUID.test(String(it?.id))) continue;
      const n = await itemNode(it.type, it.id); if (!n) continue;
      await db.from("p2p_content_review_items").upsert({ review_id: review.id, item_type: it.type, item_id: it.id, title: n.title, position: pos++ }, { onConflict: "review_id,item_type,item_id", ignoreDuplicates: true });
      await event(review.id, actor(req), "item_added", { type: it.type, id: it.id, title: n.title });
    }
  }
  if (Array.isArray(b.removeItems)) {
    for (const it of b.removeItems.slice(0, 100)) {
      if (!ITEM_TYPES.includes(it?.type) || !UUID.test(String(it?.id))) continue;
      await db.from("p2p_content_review_items").delete().eq("review_id", review.id).eq("item_type", it.type).eq("item_id", it.id);
      await event(review.id, actor(req), "item_removed", { type: it.type, id: it.id });
    }
  }
  scopeCache.delete(review.id);
  const { data: revs } = await db.from("p2p_content_reviewers").select("user_id,status").eq("review_id", review.id).in("status", ["invited", "accepted", "completed"]);
  const reviewerIds = (revs ?? []).map((r) => r.user_id);
  if (action) {
    await event(review.id, actor(req), `status_${u.status}`);
    await audit({ adminUserId: actor(req), adminRole: role(req), action: `content_review_${action}`, targetType: "content_review", targetId: review.id });
    if (action === "send") await notify((revs ?? []).filter((r) => r.status === "invited").map((r) => r.user_id), "You're invited to review content", `P2P asks you to review "${review.title}".`, "content_review_invite", { reviewId: review.id });
    if (action === "close") await notify(reviewerIds, "Review closed", `"${review.title}" is closed. Thank you for your help.`, "content_review_closed", { reviewId: review.id });
    if (action === "reopen" || action === "changes_required") await notify(reviewerIds, "More feedback requested", `"${review.title}" is open again for your feedback.`, "content_review_update", { reviewId: review.id });
  } else if (Array.isArray(b.addItems) || Array.isArray(b.removeItems) || u.instructions !== undefined) {
    await event(review.id, actor(req), "updated");
    if (ACTIVE.includes(review.status)) await notify(reviewerIds, "Review updated", `"${review.title}" was updated.`, "content_review_update", { reviewId: review.id });
  }
  return res.json({ ok: true });
});

router.post("/admin/:id/reviewers", ...admin, async (req, res) => {
  const review = await loadReview(String(req.params.id)).catch(() => null);
  if (!review) return bad(res, "Not found.", 404);
  if (["closed", "expired"].includes(review.status)) return bad(res, "Reopen the review first.", 409);
  const ids: string[] = (Array.isArray(req.body?.userIds) ? req.body.userIds : []).map(String).filter((x: string) => UUID.test(x)).slice(0, 30);
  if (!ids.length) return bad(res, "Choose someone to invite.");
  const inviteExpires = review.expires_at ?? new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  let invited = 0;
  for (const uid of ids) {
    const { data: p } = await db.from("p2p_profiles").select("id").eq("id", uid).maybeSingle();
    if (!p) continue;
    const { data: ex } = await db.from("p2p_content_reviewers").select("status").eq("review_id", review.id).eq("user_id", uid).maybeSingle();
    if (ex && ["invited", "accepted", "completed"].includes(ex.status)) continue;
    const row = { status: "invited", invited_by: actor(req), invited_at: new Date().toISOString(), invite_expires_at: inviteExpires, responded_at: null, revoked_at: null, revoked_by: null, completed_at: null };
    const r = ex ? await db.from("p2p_content_reviewers").update(row).eq("review_id", review.id).eq("user_id", uid) : await db.from("p2p_content_reviewers").insert({ review_id: review.id, user_id: uid, ...row });
    if (r.error) continue;
    invited++;
    await event(review.id, actor(req), "reviewer_invited", { userId: uid });
    if (review.status !== "draft") await notify([uid], "You're invited to review content", `P2P asks you to review "${review.title}".`, "content_review_invite", { reviewId: review.id });
  }
  await audit({ adminUserId: actor(req), adminRole: role(req), action: "content_review_invited", targetType: "content_review", targetId: review.id, detail: { invited } });
  return res.json({ ok: true, invited });
});

router.post("/admin/:id/reviewers/:userId/revoke", ...admin, async (req, res) => {
  const reviewId = String(req.params.id), userId = String(req.params.userId);
  const { data: ex } = await db.from("p2p_content_reviewers").select("status").eq("review_id", reviewId).eq("user_id", userId).maybeSingle();
  if (!ex || ex.status === "revoked") return bad(res, "Not found.", 404);
  await db.from("p2p_content_reviewers").update({ status: "revoked", revoked_at: new Date().toISOString(), revoked_by: actor(req) }).eq("review_id", reviewId).eq("user_id", userId);
  await event(reviewId, actor(req), "access_revoked", { userId });
  await audit({ adminUserId: actor(req), adminRole: role(req), action: "content_review_access_revoked", targetType: "content_review", targetId: reviewId, detail: { userId } });
  const review = await loadReview(reviewId).catch(() => null);
  await notify([userId], "Review access ended", `Your access to "${review?.title ?? "a review"}" has ended.`, "content_review_closed", { reviewId });
  return res.json({ ok: true });
});

router.patch("/admin/feedback/:fid", ...admin, async (req, res) => {
  const { data: f } = await db.from("p2p_content_review_feedback").select("id,review_id,status").eq("id", String(req.params.fid)).maybeSingle();
  if (!f) return bad(res, "Not found.", 404);
  const b = req.body ?? {};
  const u: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (["open", "addressed", "not_applied"].includes(b.status)) {
    u.status = b.status;
    u.addressed_at = b.status === "open" ? null : new Date().toISOString();
    u.addressed_by = b.status === "open" ? null : actor(req);
  }
  if (typeof b.adminNote === "string") u.admin_note = str(b.adminNote, 4000) || null;
  await db.from("p2p_content_review_feedback").update(u).eq("id", f.id);
  if (u.status) await event(f.review_id, actor(req), `feedback_${u.status}`, { feedbackId: f.id });
  return res.json({ ok: true });
});

export default router;
