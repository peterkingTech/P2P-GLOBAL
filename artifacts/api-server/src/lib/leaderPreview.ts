import { supabaseServiceRole as db } from "./supabase";
import { CHURCH_LEADERSHIP } from "./groupLearning";
import { communitiesGranted } from "./communityLeadership";

// Leader Preview (owner brief 2026-12-08 §1): the people who lead a learning community may READ the complete
// Learning Plans that community uses — every module and lesson, without the participant's sequential locks — so
// they can prepare. It is read-only and separate from their own participation: nothing here grants any write,
// and the app shows these lessons in its existing preview mode (no answers, completion, study time or sharing).
//
// Who leads what — the same definitions the rest of the API already uses (no new roles):
//   Church  — active member with a leadership role (senior_pastor, discipleship_pastor, small_group_leader)
//   Family  — the Shepherd (p2p_families.shepherd_id) or an active Co-Shepherd
//   Circle  — its leader (p2p_peer_circles.leader_id) or an active member with role 'leader'
//   Group study — the host of a Study Together study shared with a family, church, circle or group
// Ordinary members are never included.
//
// What a community "uses":
//   • Family / Church learning journeys (p2p_group_learning_journeys.curriculum_id) — whole curriculum or plan
//   • Circles — their plan_id / curriculum_id (whole), and their current lesson
//   • Church / Family custom study plans — only the lessons they list (not the rest of those curricula)
//   • Hosted group studies — the shared lesson; for a shared P2P Plan, its elective lessons
// Admins keep their own, wider review access (curriculum.ts callerReviewsUnlocked); this never widens it.

export interface LedCommunity { kind: "church" | "family" | "circle" | "group_study"; id: string; name: string }
export interface LeaderScope {
  curricula: Map<string, LedCommunity[]>; // whole curricula / plans
  lessons: Map<string, LedCommunity[]>;   // single lessons (custom study plans, shared lessons)
}

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; scope: Promise<LeaderScope> }>();

const add = (m: Map<string, LedCommunity[]>, key: string | null | undefined, c: LedCommunity) => {
  if (!key) return;
  const list = m.get(key) ?? [];
  if (!list.some((x) => x.kind === c.kind && x.id === c.id)) list.push(c);
  m.set(key, list);
};
const rows = <T>(r: { data: unknown }) => ((r.data ?? []) as T[]);

async function compute(userId: string): Promise<LeaderScope> {
  const scope: LeaderScope = { curricula: new Map(), lessons: new Map() };
  const [churchRoles, ownFamilies, familyRoles, ownCircles, circleRoles, hosted] = await Promise.all([
    db.from("p2p_church_members").select("church_id").eq("user_id", userId).eq("is_active", true).in("role", CHURCH_LEADERSHIP),
    db.from("p2p_families").select("id").eq("shepherd_id", userId).is("deleted_at", null),
    db.from("p2p_family_members").select("family_id").eq("user_id", userId).eq("status", "active").in("role", ["shepherd", "co_shepherd"]),
    db.from("p2p_peer_circles").select("id").eq("leader_id", userId).neq("status", "deleted"),
    db.from("p2p_peer_circle_members").select("circle_id").eq("user_id", userId).eq("status", "active").eq("role", "leader"),
    db.from("p2p_shared_studies").select("id,title,content_type,content_id,destination_type,status").eq("host_id", userId).neq("destination_type", "peer"),
  ]);
  // Also: communities where the person was given "Preview lessons" with a leadership title (brief 2026-12-09).
  const granted = await communitiesGranted(userId, "learning.preview").catch(() => [] as { type: string; id: string }[]);
  const grantedOf = (t: string) => granted.filter((g) => g.type === t).map((g) => g.id);
  const churchIds = [...new Set([...rows<{ church_id: string }>(churchRoles).map((r) => r.church_id), ...grantedOf("church")])];
  const familyIds = [...new Set([...rows<{ id: string }>(ownFamilies).map((r) => r.id), ...rows<{ family_id: string }>(familyRoles).map((r) => r.family_id), ...grantedOf("family")])];
  const circleIds = [...new Set([...rows<{ id: string }>(ownCircles).map((r) => r.id), ...rows<{ circle_id: string }>(circleRoles).map((r) => r.circle_id), ...grantedOf("circle")])];
  type StudyLite = { id: string; title: string | null; content_type: string; content_id: string | null; destination_type: string; status: string | null };
  const groupIds = grantedOf("private_group");
  const groupStudies = groupIds.length
    ? rows<StudyLite>(await db.from("p2p_shared_studies").select("id,title,content_type,content_id,destination_type,status").eq("destination_type", "private_group").in("destination_id", groupIds))
    : [];
  const studies = [...rows<StudyLite>(hosted), ...groupStudies.filter((g) => !rows<StudyLite>(hosted).some((h) => h.id === g.id))];
  if (!churchIds.length && !familyIds.length && !circleIds.length && !studies.length) return scope;

  const none = Promise.resolve({ data: [] as unknown[] });
  const [churches, families, circles, journeys, churchPlans, familyPlans] = await Promise.all([
    churchIds.length ? db.from("p2p_churches").select("id,name").in("id", churchIds) : none,
    familyIds.length ? db.from("p2p_families").select("id,name").in("id", familyIds).is("deleted_at", null) : none,
    circleIds.length ? db.from("p2p_peer_circles").select("id,name,plan_id,curriculum_id,current_lesson_id").in("id", circleIds) : none,
    churchIds.length || familyIds.length
      ? db.from("p2p_group_learning_journeys").select("curriculum_id,family_id,church_id")
          .or([familyIds.length ? `family_id.in.(${familyIds.join(",")})` : "", churchIds.length ? `church_id.in.(${churchIds.join(",")})` : ""].filter(Boolean).join(","))
      : none,
    churchIds.length ? db.from("p2p_church_study_plans").select("id,church_id").in("church_id", churchIds).neq("status", "archived") : none,
    familyIds.length ? db.from("p2p_family_study_plans").select("id,family_id").in("family_id", familyIds).neq("status", "archived") : none,
  ]);
  const churchBy = new Map(rows<{ id: string; name: string }>(churches).map((c) => [c.id, { kind: "church" as const, id: c.id, name: c.name }]));
  const familyBy = new Map(rows<{ id: string; name: string }>(families).map((f) => [f.id, { kind: "family" as const, id: f.id, name: f.name }]));

  for (const j of rows<{ curriculum_id: string; family_id: string | null; church_id: string | null }>(journeys)) {
    const c = j.family_id ? familyBy.get(j.family_id) : j.church_id ? churchBy.get(j.church_id) : undefined;
    if (c) add(scope.curricula, j.curriculum_id, c);
  }
  for (const c of rows<{ id: string; name: string; plan_id: string | null; curriculum_id: string | null; current_lesson_id: string | null }>(circles)) {
    const led: LedCommunity = { kind: "circle", id: c.id, name: c.name };
    add(scope.curricula, c.plan_id, led);
    add(scope.curricula, c.curriculum_id, led);
    add(scope.lessons, c.current_lesson_id, led);
  }

  // Custom study plans list single lessons.
  const planOwner = new Map<string, LedCommunity>();
  for (const p of rows<{ id: string; church_id: string }>(churchPlans)) { const c = churchBy.get(p.church_id); if (c) planOwner.set(p.id, c); }
  for (const p of rows<{ id: string; family_id: string }>(familyPlans)) { const c = familyBy.get(p.family_id); if (c) planOwner.set(p.id, c); }
  const churchPlanIds = rows<{ id: string }>(churchPlans).map((p) => p.id);
  const familyPlanIds = rows<{ id: string }>(familyPlans).map((p) => p.id);
  const [churchItems, familyItems] = await Promise.all([
    churchPlanIds.length ? db.from("p2p_church_study_plan_items").select("plan_id,lesson_id").in("plan_id", churchPlanIds) : none,
    familyPlanIds.length ? db.from("p2p_family_study_plan_items").select("plan_id,lesson_id").in("plan_id", familyPlanIds) : none,
  ]);
  for (const it of [...rows<{ plan_id: string; lesson_id: string }>(churchItems), ...rows<{ plan_id: string; lesson_id: string }>(familyItems)]) {
    const c = planOwner.get(it.plan_id);
    if (c) add(scope.lessons, it.lesson_id, c);
  }

  // Hosted group studies: a shared lesson, or a shared P2P Plan's elective lessons.
  const planStudies = studies.filter((s) => s.content_type === "study_plan" && s.content_id);
  const { data: studyPlans } = planStudies.length
    ? await db.from("p2p_study_plans").select("id,focus_ref").in("id", planStudies.map((s) => s.content_id as string))
    : { data: [] };
  const electivesByPlan = new Map(((studyPlans ?? []) as { id: string; focus_ref: Record<string, unknown> | null }[])
    .map((p) => [p.id, Array.isArray(p.focus_ref?.electives) ? (p.focus_ref!.electives as unknown[]).filter((x): x is string => typeof x === "string") : []]));
  for (const s of studies) {
    if (s.status === "concluded" || s.status === "cancelled") continue;
    const led: LedCommunity = { kind: "group_study", id: s.id, name: s.title ?? "Group study" };
    if (s.content_type === "lesson") add(scope.lessons, s.content_id, led);
    if (s.content_type === "study_plan") for (const l of electivesByPlan.get(s.content_id as string) ?? []) add(scope.lessons, l, led);
  }
  return scope;
}

/** What this person leads, and which curricula / lessons those communities use (cached for a minute). */
export function leaderScope(userId: string): Promise<LeaderScope> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.scope;
  const scope = compute(userId).catch((e) => { cache.delete(userId); throw e; });
  cache.set(userId, { at: Date.now(), scope });
  if (cache.size > 2000) for (const [k, v] of cache) if (Date.now() - v.at >= TTL_MS) cache.delete(k);
  return scope;
}

/** The curriculum (or plan) a lesson belongs to. */
export async function curriculumOfLesson(lessonId: string): Promise<string | null> {
  const { data: l } = await db.from("p2p_lessons").select("module_id").eq("id", lessonId).maybeSingle();
  if (!l?.module_id) return null;
  const { data: m } = await db.from("p2p_modules").select("curriculum_id").eq("id", l.module_id as string).maybeSingle();
  return (m?.curriculum_id as string | undefined) ?? null;
}

/** May this leader preview this whole curriculum / plan? Returns the communities that give the right, or null. */
export async function leaderPreviewForCurriculum(userId: string, curriculumId: string): Promise<LedCommunity[] | null> {
  const scope = await leaderScope(userId);
  return scope.curricula.get(curriculumId) ?? null;
}

/** May this leader preview this lesson (its whole curriculum is used, or the lesson itself is)? */
export async function leaderPreviewForLesson(userId: string, lessonId: string): Promise<LedCommunity[] | null> {
  const scope = await leaderScope(userId);
  const direct = scope.lessons.get(lessonId);
  if (direct) return direct;
  if (!scope.curricula.size) return null;
  const cur = await curriculumOfLesson(lessonId);
  return cur ? scope.curricula.get(cur) ?? null : null;
}
