// Reflection sharing for Learning Plan sessions and Kingdom Stories (owner 2026-12-09; migration 266).
//
// OWNER RULE: reflections are private to their writer. Someone else sees one only when the WRITER chooses to share it,
// with ONE group they belong to — its leaders, or its members (the same choices custom lessons have, migration 201).
// Titles, permissions and evaluation never open a reflection. Assignments are a separate thing and unaffected.
//
//   GET  /reflections/share-targets                    the writer's groups (to choose from)
//   GET  /reflections/sharing?kind=&ids=a,b            the writer's current choice for their own reflections
//   PUT  /reflections/sharing                          { kind, sourceId, audience: private|leaders|group, groupType?, groupId? }
//   GET  /reflections/plan-sessions/:sessionId/mine    my latest reflection on a Learning Plan session (+ its sharing)
//   POST /reflections/plan-sessions/:sessionId         { content, audience?, groupType?, groupId? } — saved to my Journal
//   GET  /reflections/shared/:groupType/:groupId       reflections shared with me in that group (never my own)
//
// Every read re-checks membership: the writer must still belong to the group, and the reader must belong to it (and
// lead it, for 'leaders'). A reflection shared with a group someone has left is simply not shown.
import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { canLeadDestination, destinationName, isDestinationMember, myGroupIds, profilesById } from "../lib/sharedStudy";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GROUP_TYPES = ["family", "church", "circle", "private_group"] as const;
type GroupType = (typeof GROUP_TYPES)[number];
type Kind = "submission" | "journal";
type Audience = "private" | "leaders" | "group";
class ShareError extends Error { constructor(message: string, public status = 400) { super(message); } }
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "42703" || e.code === "PGRST205" || e.code === "PGRST204" || /does not exist|schema cache/i.test(e.message ?? ""));
const fail = (res: Response, e: unknown) => {
  if (e instanceof ShareError) return res.status(e.status).json({ error: e.message });
  if (missing(e as { code?: string })) return res.status(503).json({ error: "Sharing reflections isn't available yet." });
  return res.status(500).json({ error: "That didn't work. Please try again." });
};
async function caller(req: Request, res: Response) {
  const id = await verifyCaller(req);
  if (!id) { res.status(401).json({ error: "Please sign in." }); return null; }
  return id;
}
const isGroupType = (v: unknown): v is GroupType => typeof v === "string" && (GROUP_TYPES as readonly string[]).includes(v);

/** The writer owns this reflection (and it really is a reflection — never a check or assignment answer). */
async function ownReflection(kind: Kind, sourceId: string, userId: string) {
  if (!UUID.test(sourceId)) throw new ShareError("That reflection isn't available.", 404);
  if (kind === "submission") {
    const { data } = await db.from("p2p_submissions").select("id,user_id,reflection_question_id").eq("id", sourceId).maybeSingle();
    const r = data as { user_id: string; reflection_question_id: string | null } | null;
    if (!r || r.user_id !== userId || !r.reflection_question_id) throw new ShareError("That reflection isn't available.", 404);
    return;
  }
  const { data } = await db.from("p2p_journal_reflections").select("id,user_id").eq("id", sourceId).maybeSingle();
  if (!data || (data as { user_id: string }).user_id !== userId) throw new ShareError("That reflection isn't available.", 404);
}

/** Set (or stop) sharing for one reflection. Private = no active share. */
async function setSharing(userId: string, kind: Kind, sourceId: string, audience: Audience, groupType?: unknown, groupId?: unknown) {
  await ownReflection(kind, sourceId, userId);
  if (audience !== "private") {
    if (!isGroupType(groupType) || typeof groupId !== "string" || !UUID.test(groupId)) throw new ShareError("Choose a group to share with.");
    if (!(await isDestinationMember(groupType, groupId, userId))) throw new ShareError("You can only share with a group you belong to.", 403);
  }
  const now = new Date().toISOString();
  const { error: e1 } = await db.from("p2p_reflection_shares").update({ revoked_at: now }).eq("source_kind", kind).eq("source_id", sourceId).eq("owner_id", userId).is("revoked_at", null);
  if (e1) throw e1;
  if (audience === "private") return { audience: "private" as const };
  const { error: e2 } = await db.from("p2p_reflection_shares").insert({ owner_id: userId, source_kind: kind, source_id: sourceId, audience, group_type: groupType, group_id: groupId });
  if (e2) throw e2;
  return { audience, groupType: groupType as GroupType, groupId: groupId as string, groupName: await destinationName(groupType as GroupType, groupId as string) };
}

// ── The writer's groups ─────────────────────────────────────────────────────────────────────────────────────────
router.get("/reflections/share-targets", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const ids = await myGroupIds(userId);
    const targets: { type: GroupType; id: string; name: string }[] = [];
    for (const type of GROUP_TYPES) for (const id of [...new Set(ids[type] ?? [])]) targets.push({ type, id, name: (await destinationName(type, id)) ?? "Group" });
    return res.json({ targets });
  } catch (e) { return fail(res, e); }
});

router.get("/reflections/sharing", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const kind = req.query.kind === "journal" ? "journal" : "submission";
    const ids = String(req.query.ids ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 100);
    if (!ids.length) return res.json({ sharing: {} });
    const { data, error } = await db.from("p2p_reflection_shares").select("source_id,audience,group_type,group_id").eq("owner_id", userId).eq("source_kind", kind).in("source_id", ids).is("revoked_at", null);
    if (error) { if (missing(error)) return res.json({ sharing: {}, available: false }); throw error; }
    const sharing: Record<string, { audience: Audience; groupType: GroupType; groupId: string; groupName: string | null }> = {};
    for (const r of (data ?? []) as { source_id: string; audience: Audience; group_type: GroupType; group_id: string }[])
      sharing[r.source_id] = { audience: r.audience, groupType: r.group_type, groupId: r.group_id, groupName: await destinationName(r.group_type, r.group_id) };
    return res.json({ sharing, available: true });
  } catch (e) { return fail(res, e); }
});

router.put("/reflections/sharing", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const kind: Kind = b.kind === "journal" ? "journal" : "submission";
    const audience = b.audience === "leaders" || b.audience === "group" ? b.audience : b.audience === "private" ? "private" : null;
    if (!audience) throw new ShareError("Choose who can see it.");
    return res.json(await setSharing(userId, kind, String(b.sourceId ?? ""), audience, b.groupType, b.groupId));
  } catch (e) { return fail(res, e); }
});

// ── Learning Plan session reflections (saved to the person's own Journal) ──────────────────────────────────────
async function sessionFor(sessionId: string, userId: string) {
  if (!UUID.test(sessionId)) throw new ShareError("That session isn't available.", 404);
  const { data: s } = await db.from("p2p_study_plan_sessions").select("id,plan_id,title,reflection").eq("id", sessionId).maybeSingle();
  const session = s as { id: string; plan_id: string; title: string; reflection: string | null } | null;
  if (!session) throw new ShareError("That session isn't available.", 404);
  const { data: p } = await db.from("p2p_study_plans").select("id,owner_id,origin,editorial_status,title").eq("id", session.plan_id).maybeSingle();
  const plan = p as { id: string; owner_id: string | null; origin: string; editorial_status: string; title: string } | null;
  if (!plan) throw new ShareError("That session isn't available.", 404);
  const live = plan.origin === "p2p" && plan.editorial_status === "published";
  if (!live && plan.owner_id !== userId) {
    const { data: en } = await db.from("p2p_study_plan_enrollments").select("id").eq("plan_id", plan.id).eq("user_id", userId).limit(1);
    if (!en?.length) throw new ShareError("That session isn't available.", 404);
  }
  return { session, plan };
}

router.get("/reflections/plan-sessions/:sessionId/mine", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    await sessionFor(String(req.params.sessionId), userId);
    const { data, error } = await db.from("p2p_journal_reflections").select("id,content,created_at").eq("user_id", userId).eq("plan_session_id", String(req.params.sessionId)).order("created_at", { ascending: false }).limit(1);
    if (error) { if (missing(error)) return res.json({ reflection: null, available: false }); throw error; }
    const r = (data ?? [])[0] as { id: string; content: string; created_at: string } | undefined;
    if (!r) return res.json({ reflection: null, available: true });
    const { data: sh } = await db.from("p2p_reflection_shares").select("audience,group_type,group_id").eq("source_kind", "journal").eq("source_id", r.id).is("revoked_at", null).maybeSingle();
    const share = sh as { audience: Audience; group_type: GroupType; group_id: string } | null;
    return res.json({ available: true, reflection: { id: r.id, content: r.content, savedAt: r.created_at,
      sharing: share ? { audience: share.audience, groupType: share.group_type, groupId: share.group_id, groupName: await destinationName(share.group_type, share.group_id) } : { audience: "private" } } });
  } catch (e) { return fail(res, e); }
});

router.post("/reflections/plan-sessions/:sessionId", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const { session, plan } = await sessionFor(String(req.params.sessionId), userId);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const content = typeof b.content === "string" ? b.content.trim().slice(0, 10000) : "";
    if (!content) throw new ShareError("Write your reflection first.");
    // A new journal entry each time (earlier versions are kept in the Journal, like other reflections).
    const id = crypto.randomUUID();
    const { error } = await db.from("p2p_journal_reflections").insert({ id, root_id: id, user_id: userId, content,
      prompt: (session.reflection ?? `Reflection — ${session.title}`).slice(0, 1000), plan_session_id: session.id, plan_id: plan.id });
    if (error) throw error;
    // Keep the writer's sharing choice (or the one sent with this reflection).
    const audience = b.audience === "leaders" || b.audience === "group" ? b.audience : "private";
    const sharing = await setSharing(userId, "journal", id, audience, b.groupType, b.groupId);
    return res.json({ id, sharing });
  } catch (e) { return fail(res, e); }
});

// ── Reflections shared with me in a group ──────────────────────────────────────────────────────────────────────
router.get("/reflections/shared/:groupType/:groupId", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  try {
    const groupType = String(req.params.groupType), groupId = String(req.params.groupId);
    if (!isGroupType(groupType) || !UUID.test(groupId)) throw new ShareError("This group isn't available.", 404);
    if (!(await isDestinationMember(groupType, groupId, userId))) throw new ShareError("This group isn't available.", 404);
    const lead = await canLeadDestination(groupType, groupId, userId);
    const { data, error } = await db.from("p2p_reflection_shares").select("id,owner_id,source_kind,source_id,audience,created_at")
      .eq("group_type", groupType).eq("group_id", groupId).is("revoked_at", null).neq("owner_id", userId)
      .in("audience", lead ? ["leaders", "group"] : ["group"]).order("created_at", { ascending: false }).limit(200);
    if (error) { if (missing(error)) return res.json({ reflections: [], available: false, isLeader: lead }); throw error; }
    const shares = (data ?? []) as { id: string; owner_id: string; source_kind: Kind; source_id: string; audience: Audience; created_at: string }[];
    // The writer must still belong to the group.
    const owners = [...new Set(shares.map((s) => s.owner_id))];
    const stillIn = new Set<string>();
    for (const o of owners) if (await isDestinationMember(groupType, groupId, o)) stillIn.add(o);
    const live = shares.filter((s) => stillIn.has(s.owner_id));
    const subIds = live.filter((s) => s.source_kind === "submission").map((s) => s.source_id);
    const jIds = live.filter((s) => s.source_kind === "journal").map((s) => s.source_id);
    const none = Promise.resolve({ data: [] as unknown[] });
    const [subs, journal] = await Promise.all([
      subIds.length ? db.from("p2p_submissions").select("id,user_id,lesson_id,reflection_question_id,submission_type,text_content,media_url,duration_seconds,created_at").in("id", subIds) : none,
      jIds.length ? db.from("p2p_journal_reflections").select("id,user_id,prompt,content,plan_session_id,plan_id,created_at").in("id", jIds) : none,
    ]);
    type SubRow = { id: string; user_id: string; lesson_id: string; reflection_question_id: string | null; submission_type: string | null; text_content: string | null; media_url: string | null; duration_seconds: number | null; created_at: string };
    type JRow = { id: string; user_id: string; prompt: string | null; content: string; plan_session_id: string | null; plan_id: string | null; created_at: string };
    const subRows = ((subs.data ?? []) as SubRow[]).filter((r) => r.reflection_question_id);
    const jRows = (journal.data ?? []) as JRow[];
    // Context: the story chapter (or lesson) and the question; the plan and session.
    const [qs, chs, lessons, sess, plans] = await Promise.all([
      subRows.length ? db.from("p2p_reflection_questions").select("id,question").in("id", subRows.map((r) => r.reflection_question_id!)) : none,
      subRows.length ? db.from("p2p_kingdom_story_chapters").select("lesson_id,story_id,chapter_number,title").in("lesson_id", subRows.map((r) => r.lesson_id)) : none,
      subRows.length ? db.from("p2p_lessons").select("id,title").in("id", subRows.map((r) => r.lesson_id)) : none,
      jRows.some((r) => r.plan_session_id) ? db.from("p2p_study_plan_sessions").select("id,title,position").in("id", jRows.map((r) => r.plan_session_id).filter(Boolean) as string[]) : none,
      jRows.some((r) => r.plan_id) ? db.from("p2p_study_plans").select("id,title").in("id", jRows.map((r) => r.plan_id).filter(Boolean) as string[]) : none,
    ]);
    const qBy = new Map(((qs.data ?? []) as { id: string; question: string }[]).map((q) => [q.id, q.question]));
    const chBy = new Map(((chs.data ?? []) as { lesson_id: string; story_id: string; chapter_number: number; title: string | null }[]).map((c) => [c.lesson_id, c]));
    const storyIds = [...new Set([...chBy.values()].map((c) => c.story_id))];
    const stories = storyIds.length ? ((await db.from("p2p_kingdom_stories").select("id,title").in("id", storyIds)).data ?? []) as { id: string; title: string }[] : [];
    const stBy = new Map(stories.map((s) => [s.id, s.title]));
    const lBy = new Map(((lessons.data ?? []) as { id: string; title: string }[]).map((l) => [l.id, l.title]));
    const sBy = new Map(((sess.data ?? []) as { id: string; title: string; position: number }[]).map((x) => [x.id, x]));
    const pBy = new Map(((plans.data ?? []) as { id: string; title: string }[]).map((x) => [x.id, x.title]));
    const people = await profilesById(owners);
    const shareOf = new Map(live.map((s) => [`${s.source_kind}:${s.source_id}`, s]));
    const out: Record<string, unknown>[] = [];
    for (const r of subRows) {
      const s = shareOf.get(`submission:${r.id}`)!;
      const ch = chBy.get(r.lesson_id);
      let mediaUrl: string | null = null;
      if (r.media_url && (r.submission_type === "audio" || r.submission_type === "video")) {
        const { data: signed } = await db.storage.from("submissions").createSignedUrl(r.media_url, 3600);
        mediaUrl = signed?.signedUrl ?? null;
      }
      out.push({ id: s.id, author: { id: r.user_id, ...(people.get(r.user_id) ?? { name: "Someone", photoUrl: null }) }, audience: s.audience, sharedAt: s.created_at, writtenAt: r.created_at,
        source: ch ? { kind: "kingdom_story", title: stBy.get(ch.story_id) ?? "Kingdom Story", detail: `Chapter ${ch.chapter_number}${ch.title ? `: ${ch.title}` : ""}`, storyId: ch.story_id, chapterNumber: ch.chapter_number }
          : { kind: "lesson", title: lBy.get(r.lesson_id) ?? "Lesson", detail: null },
        question: r.reflection_question_id ? qBy.get(r.reflection_question_id) ?? null : null,
        type: r.submission_type ?? "text", text: r.text_content, mediaUrl, durationSeconds: r.duration_seconds });
    }
    for (const r of jRows) {
      const s = shareOf.get(`journal:${r.id}`)!;
      const se = r.plan_session_id ? sBy.get(r.plan_session_id) : null;
      out.push({ id: s.id, author: { id: r.user_id, ...(people.get(r.user_id) ?? { name: "Someone", photoUrl: null }) }, audience: s.audience, sharedAt: s.created_at, writtenAt: r.created_at,
        source: { kind: "plan_session", title: r.plan_id ? pBy.get(r.plan_id) ?? "Learning Plan" : "Learning Plan", detail: se ? `Session ${se.position}: ${se.title}` : null, planId: r.plan_id, sessionId: r.plan_session_id },
        question: r.prompt, type: "text", text: r.content, mediaUrl: null, durationSeconds: null });
    }
    out.sort((a, b) => String(b.sharedAt).localeCompare(String(a.sharedAt)));
    return res.json({ available: true, isLeader: lead, groupName: await destinationName(groupType, groupId), reflections: out });
  } catch (e) { return fail(res, e); }
});

export default router;
