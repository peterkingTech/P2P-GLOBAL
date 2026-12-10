// Unified Community Leadership Titles (owner brief 2026-12-09; migration 265).
//
// ONE title library and ONE way of holding responsibilities for every learning community — Family, Church, Circle,
// private Group and Community. Three ideas, kept apart on purpose:
//
//   1. AUTHORITY (unchanged): the existing role columns decide ownership and today's powers —
//        Family:    p2p_families.shepherd_id + p2p_family_members.role shepherd / co_shepherd
//        Church:    p2p_churches.created_by + p2p_church_members.role (senior_pastor, discipleship_pastor, …)
//        Circle:    p2p_peer_circles.leader_id + p2p_peer_circle_members.role leader
//        Group:     p2p_conversation_members.role admin
//        Community: p2p_community_members.role owner / admin
//      Nothing here changes those columns or the checks that read them.
//   2. TITLE (display only): how a person is presented — a standard title from TITLE_LIBRARY or one of the
//      community's own custom titles. A title grants NOTHING. "Pastor", "Admin", "Apostle" are just words here.
//   3. EXTRA PERMISSIONS (explicit): an assignment may carry a few named permissions (CAPABILITIES), each enforced by
//      the API at exactly the actions it names. Only permissions the community type really supports are offered.
//
// Privacy (owner rule 2026-12-09): REFLECTIONS are private to their writer unless the WRITER chooses to share one
// (lessonWork sharing options: leaders / group) — no title or capability ever opens them. Only
// ASSIGNMENTS are seen, and only by the people chosen to evaluate them: "Evaluate participants" reviews group
// assignments exactly as a leader-led evaluator does today, never the person's own. No capability opens private
// messages or private family/church conversations. Leader Preview is read-only lesson content.
import { supabaseServiceRole as db } from "./supabase";
import { CHURCH_LEADERSHIP, canManageGroupLearning, isGroupMember } from "./groupLearning";
import { canLeadDestination, isDestinationMember } from "./sharedStudy";

// ── Community kinds ─────────────────────────────────────────────────────────────────────────────────────────────
export const COMMUNITY_TYPES = ["family", "church", "circle", "private_group", "community"] as const;
export type CommunityType = (typeof COMMUNITY_TYPES)[number];
export const isCommunityType = (v: unknown): v is CommunityType => typeof v === "string" && (COMMUNITY_TYPES as readonly string[]).includes(v);
/** p2p_group_events.target_type for each kind (history reuses the existing audit table). */
export const EVENT_TARGET: Record<CommunityType, string> = { family: "family", church: "church", circle: "circle", private_group: "group", community: "community" };

// ── The central P2P title library ───────────────────────────────────────────────────────────────────────────────
// Spelling and capitalisation are preserved exactly as approved. A title that appears in two categories (Shepherd,
// Representative, Volunteer Coordinator) is ONE title with ONE key, listed under both.
const CATEGORY_TITLES: { key: string; name: string; titles: string[] }[] = [
  { key: "general", name: "General Leadership", titles: ["Leader", "Co-Leader", "Deputy Leader", "Assistant Leader", "Team Leader", "Senior Leader", "Community Leader", "Director", "Co-Director", "Coordinator", "General Coordinator", "Administrator", "Admin", "Supervisor", "Representative"] },
  { key: "hosting", name: "Hosting and Facilitation", titles: ["Host", "Co-Host", "Assistant Host", "Meeting Host", "Gathering Host", "Facilitator", "Co-Facilitator", "Discussion Facilitator", "Session Leader", "Moderator", "Co-Moderator"] },
  { key: "mentorship", name: "Mentorship and Discipleship", titles: ["Mentor", "Co-Mentor", "Senior Mentor", "Assistant Mentor", "Discipleship Leader", "Discipleship Coordinator", "Discipleship Mentor", "Peer Guide", "Peer Mentor", "Spiritual Mentor", "Shepherd", "Spiritual Guide", "Discipleship Facilitator"] },
  { key: "pastoral", name: "Pastoral and Church Leadership", titles: ["Pastor", "Senior Pastor", "Lead Pastor", "Associate Pastor", "Assistant Pastor", "Executive Pastor", "Youth Pastor", "Family Pastor", "Campus Pastor", "Regional Pastor", "Mission Pastor", "Shepherd", "Elder", "Senior Elder", "Associate Elder", "Deacon", "Deaconess", "Bishop", "Archbishop", "Apostle", "Evangelist", "Minister", "Reverend", "Chaplain", "Church Leader", "Church Administrator", "Church Coordinator"] },
  { key: "ministry", name: "Ministry and Department Leadership", titles: ["Ministry Leader", "Ministry Director", "Ministry Coordinator", "Department Leader", "Department Director", "Department Coordinator", "Worship Leader", "Music Director", "Prayer Leader", "Prayer Coordinator", "Intercession Leader", "Outreach Leader", "Missions Director", "Missionary", "Evangelism Coordinator", "Bible Study Leader", "Teaching Leader", "Education Director", "Sunday School Leader", "Children's Ministry Leader", "Youth Leader", "Young Adults Leader", "Women's Ministry Leader", "Men's Ministry Leader", "Media Leader", "Communications Director", "Media Coordinator", "Volunteer Coordinator", "Service Leader"] },
  { key: "family", name: "Family Leadership", titles: ["Parent", "Co-Parent", "Guardian", "Family Leader", "Family Head", "Family Mentor", "Family Coordinator", "Family Administrator", "Family Elder", "Household Leader", "Spouse", "Caregiver"] },
  { key: "organisational", name: "Organisational and Regional Leadership", titles: ["Founder", "Co-Founder", "President", "Vice President", "Executive Director", "Managing Director", "Regional Director", "Regional Coordinator", "National Director", "National Coordinator", "International Director", "International Coordinator", "Ambassador", "Representative", "Programme Director", "Programme Coordinator", "Project Leader", "Operations Director", "Operations Coordinator", "Board Member", "Trustee", "Secretary", "Treasurer"] },
  { key: "learning", name: "Learning and Education Leadership", titles: ["Teacher", "Bible Teacher", "Instructor", "Educator", "Lecturer", "Learning Facilitator", "Learning Coordinator", "Learning Director", "Study Leader", "Study Coordinator", "Academic Director", "Academic Coordinator", "Training Leader", "Training Director", "Training Coordinator", "Curriculum Coordinator"] },
  { key: "support", name: "Community Support and Service", titles: ["Community Builder", "Community Coordinator", "Community Representative", "Care Leader", "Care Coordinator", "Welfare Coordinator", "Support Leader", "Support Coordinator", "Service Coordinator", "Volunteer Leader", "Volunteer Coordinator", "Member Representative", "Conflict Resolution Facilitator", "Safeguarding Lead"] },
];
/** A stable key for a title ("Children's Ministry Leader" → childrens_ministry_leader). */
export const titleKeyOf = (title: string) => title.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
export interface StandardTitle { key: string; title: string; categories: string[] }
export const STANDARD_TITLES: Map<string, StandardTitle> = (() => {
  const m = new Map<string, StandardTitle>();
  for (const c of CATEGORY_TITLES) for (const t of c.titles) {
    const key = titleKeyOf(t);
    const hit = m.get(key);
    if (hit) { if (!hit.categories.includes(c.key)) hit.categories.push(c.key); }
    else m.set(key, { key, title: t, categories: [c.key] });
  }
  return m;
})();
export const TITLE_CATEGORIES = CATEGORY_TITLES.map((c) => ({ key: c.key, name: c.name, titles: c.titles.map((t) => ({ key: titleKeyOf(t), title: t })) }));
/** Suggested title for the person who creates each kind of community (they can change it). */
export const CREATOR_TITLE: Record<CommunityType, string> = { family: "family_leader", church: "senior_pastor", circle: "leader", private_group: "leader", community: "founder" };

// ── Permissions an assignment may carry (each enforced where named) ────────────────────────────────────────────
export const CAPABILITIES = ["members.invite", "community.edit", "learning.manage", "learning.preview", "evaluation.evaluate", "leadership.manage"] as const;
export type Capability = (typeof CAPABILITIES)[number];
export const CAPABILITY_INFO: Record<Capability, { area: "community" | "learning" | "evaluation" | "administration"; label: string; description: string }> = {
  "members.invite": { area: "community", label: "Invite members", description: "Invite people, manage invite links and approve requests to join." },
  "community.edit": { area: "community", label: "Edit community details", description: "Change the name, description and photo." },
  "learning.manage": { area: "learning", label: "Assign Learning Plans", description: "Choose and change the learning this community studies together." },
  "learning.preview": { area: "learning", label: "Preview lessons", description: "Read every lesson of the plans this community uses, to prepare. Read-only." },
  "evaluation.evaluate": { area: "evaluation", label: "Evaluate participants", description: "Review members' group assignments as a leader-led evaluator. Never their own work." },
  "leadership.manage": { area: "administration", label: "Assign titles and permissions", description: "Give leadership titles and the permissions they already hold themselves." },
};
/** Only what the application really enforces for each kind (brief §5: "only expose permissions that are supported"). */
export const SUPPORTED: Record<CommunityType, Capability[]> = {
  family: ["members.invite", "learning.manage", "learning.preview", "evaluation.evaluate", "leadership.manage"],
  church: ["learning.manage", "learning.preview", "evaluation.evaluate", "leadership.manage"],
  circle: ["learning.manage", "learning.preview", "leadership.manage"],
  private_group: ["members.invite", "community.edit", "learning.manage", "learning.preview", "leadership.manage"],
  community: ["members.invite", "community.edit", "leadership.manage"],
};
export const cleanPermissions = (type: CommunityType, v: unknown): Capability[] =>
  [...new Set((Array.isArray(v) ? v : []).filter((x): x is Capability => SUPPORTED[type].includes(x as Capability)))];

// ── Existing authority (read-only; the same checks the rest of the API uses) ────────────────────────────────────
/** The person's existing role in this community (null = not an active member). */
export async function existingRole(type: CommunityType, id: string, userId: string): Promise<string | null> {
  if (type === "family") {
    const [{ data: f }, { data: m }] = await Promise.all([
      db.from("p2p_families").select("shepherd_id").eq("id", id).is("deleted_at", null).maybeSingle(),
      db.from("p2p_family_members").select("role").eq("family_id", id).eq("user_id", userId).eq("status", "active").maybeSingle(),
    ]);
    if ((f as { shepherd_id?: string } | null)?.shepherd_id === userId) return "shepherd";
    return (m as { role?: string } | null)?.role ?? null;
  }
  if (type === "church") {
    const { data } = await db.from("p2p_church_members").select("role").eq("church_id", id).eq("user_id", userId).eq("is_active", true).maybeSingle();
    return (data as { role?: string } | null)?.role ?? null;
  }
  if (type === "circle") {
    const [{ data: c }, { data: m }] = await Promise.all([
      db.from("p2p_peer_circles").select("leader_id").eq("id", id).maybeSingle(),
      db.from("p2p_peer_circle_members").select("role").eq("circle_id", id).eq("user_id", userId).eq("status", "active").maybeSingle(),
    ]);
    if ((c as { leader_id?: string } | null)?.leader_id === userId) return "leader";
    return (m as { role?: string } | null)?.role ?? null;
  }
  if (type === "private_group") {
    const [{ data: g }, { data: m }] = await Promise.all([
      db.from("p2p_conversations").select("id,archived_at").eq("id", id).eq("conversation_type", "private_group").maybeSingle(),
      db.from("p2p_conversation_members").select("role").eq("conversation_id", id).eq("user_id", userId).maybeSingle(),
    ]);
    if (!g || (g as { archived_at: string | null }).archived_at) return null;
    return (m as { role?: string } | null)?.role ?? null;
  }
  const { data } = await db.from("p2p_community_members").select("role").eq("community_id", id).eq("user_id", userId).maybeSingle();
  return (data as { role?: string } | null)?.role ?? null;
}

/** Owner-level authority from the EXISTING roles — these people already hold every permission today. */
export async function hasOwnerAuthority(type: CommunityType, id: string, userId: string): Promise<boolean> {
  const role = await existingRole(type, id, userId);
  if (!role) return false;
  if (type === "family") return role === "shepherd" || role === "co_shepherd";
  if (type === "church") {
    if (role === "senior_pastor") return true;
    const { data } = await db.from("p2p_churches").select("created_by").eq("id", id).maybeSingle();
    return (data as { created_by?: string } | null)?.created_by === userId;
  }
  if (type === "circle") return role === "leader";
  if (type === "private_group") return role === "admin";
  return role === "owner" || role === "admin";
}

/** Has the person this permission through their EXISTING role (today's behaviour, unchanged)? */
async function hasThroughRole(type: CommunityType, id: string, userId: string, cap: Capability): Promise<boolean> {
  switch (cap) {
    case "learning.manage": case "learning.preview":
      return type === "family" || type === "church" ? canManageGroupLearning(type, id, userId) : type === "community" ? false : canLeadDestination(type, id, userId);
    case "evaluation.evaluate":
      return type === "family" || type === "church" ? canManageGroupLearning(type, id, userId) : false;
    case "members.invite": case "community.edit": case "leadership.manage":
      return hasOwnerAuthority(type, id, userId);
  }
}

export async function isCommunityMember(type: CommunityType, id: string, userId: string): Promise<boolean> {
  if (type === "community") return !!(await existingRole(type, id, userId));
  if (type === "family" || type === "church") return isGroupMember(type, id, userId);
  return isDestinationMember(type, id, userId);
}

// ── Assignments ──────────────────────────────────────────────────────────────────────────────────────────────────
export interface Assignment {
  id: string; community_type: CommunityType; community_id: string; user_id: string; title_key: string | null; custom_title_id: string | null;
  title: string; permissions: Capability[]; assigned_by: string | null; created_at: string; updated_at: string;
}
/** True when migration 265 isn't applied yet (the feature then reads as "no titles yet" and saving says so). */
export const missingTable = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));
export async function activeAssignments(type: CommunityType, id: string): Promise<Assignment[]> {
  const { data, error } = await db.from("p2p_community_leaders").select("*").eq("community_type", type).eq("community_id", id).is("removed_at", null).order("created_at", { ascending: true });
  if (error) { if (missingTable(error)) return []; throw new Error(error.message); }
  return (data ?? []) as Assignment[];
}
/** Extra permissions this person holds through their titles here (only while they are still a member). */
export async function grantedPermissions(type: CommunityType, id: string, userId: string): Promise<Set<Capability>> {
  const { data, error } = await db.from("p2p_community_leaders").select("permissions").eq("community_type", type).eq("community_id", id).eq("user_id", userId).is("removed_at", null);
  if (error || !data?.length) return new Set();
  const caps = new Set<Capability>();
  for (const r of data as { permissions: string[] }[]) for (const p of r.permissions ?? []) if (SUPPORTED[type].includes(p as Capability)) caps.add(p as Capability);
  if (caps.size && !(await isCommunityMember(type, id, userId))) return new Set();
  return caps;
}

/**
 * THE permission check for leadership responsibilities: the existing role (unchanged), OR a permission explicitly
 * granted with a title in this community. A title on its own never passes this check.
 */
export async function hasCapability(type: CommunityType, id: string, userId: string, cap: Capability): Promise<boolean> {
  if (!SUPPORTED[type].includes(cap)) return false;
  if (await hasThroughRole(type, id, userId, cap)) return true;
  return (await grantedPermissions(type, id, userId)).has(cap);
}
/** Granted-only check (for routes that keep their own existing role check and just add the granted permission). */
export async function hasGranted(type: CommunityType, id: string, userId: string, cap: Capability): Promise<boolean> {
  if (!SUPPORTED[type].includes(cap)) return false;
  return (await grantedPermissions(type, id, userId)).has(cap);
}

/** Choosing a group's Learning Plan / starting a group study: its leaders (canLeadDestination, unchanged) or someone
 *  given "Assign Learning Plans" with a title. Never used for reading members' progress or work. */
export async function canLeadOrGranted(type: string, id: string, userId: string): Promise<boolean> {
  if (await canLeadDestination(type as Parameters<typeof canLeadDestination>[0], id, userId)) return true;
  return isCommunityType(type) && type !== "community" && hasGranted(type, id, userId, "learning.manage");
}

/** Communities where this person was GRANTED a permission (for Leader Preview). */
export async function communitiesGranted(userId: string, cap: Capability): Promise<{ type: CommunityType; id: string }[]> {
  const { data, error } = await db.from("p2p_community_leaders").select("community_type,community_id,permissions").eq("user_id", userId).is("removed_at", null).contains("permissions", [cap]);
  if (error) return [];
  const out: { type: CommunityType; id: string }[] = [];
  for (const r of (data ?? []) as { community_type: CommunityType; community_id: string }[]) {
    if (!SUPPORTED[r.community_type]?.includes(cap) || out.some((x) => x.type === r.community_type && x.id === r.community_id)) continue;
    if (await isCommunityMember(r.community_type, r.community_id, userId)) out.push({ type: r.community_type, id: r.community_id });
  }
  return out;
}

/** Titles to show beside each member in member lists (one entry per person, all their titles). */
export async function titlesByMember(type: CommunityType, id: string): Promise<Map<string, string[]>> {
  const m = new Map<string, string[]>();
  for (const a of await activeAssignments(type, id).catch(() => [] as Assignment[])) m.set(a.user_id, [...(m.get(a.user_id) ?? []), a.title]);
  return m;
}

// ── Custom title validation ─────────────────────────────────────────────────────────────────────────────────────
// Letters of any language, digits, spaces and ' ’ - & . / ( ) only; 2–60 characters; no links, no markup.
const ALLOWED = /^[\p{L}\p{M}\p{N} '’\-&./()]+$/u;
const BLOCKED = /\b(https?|www\.|\.com\b|\.net\b|\.org\b)|[<>{}@#$%^*=_\\|~`]/i;
// A short list of words never acceptable as a leadership title (others are caught by community reporting).
const UNSUITABLE = /\b(fuck|shit|bitch|bastard|cunt|dick|porn|sex|nazi|hitler|satan(ist)?|slave ?master)\b/i;
export function cleanCustomTitle(raw: unknown): { title: string } | { error: string } {
  const title = (typeof raw === "string" ? raw : "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (title.length < 2) return { error: "Enter a title of at least 2 characters." };
  if (title.length > 60) return { error: "Keep the title to 60 characters or fewer." };
  if (BLOCKED.test(title) || !ALLOWED.test(title)) return { error: "Use letters, numbers, spaces and simple punctuation only." };
  if (!/\p{L}/u.test(title)) return { error: "A title needs at least one letter." };
  if (UNSUITABLE.test(title)) return { error: "Please choose a respectful title." };
  return { title };
}
/** A custom title that is really a standard one ("pastor" → Pastor) uses the standard title instead. */
export const standardMatch = (title: string) => STANDARD_TITLES.get(titleKeyOf(title)) ?? null;

export const OWNER_ROLE_LABEL: Record<string, string> = {
  shepherd: "Family Shepherd", co_shepherd: "Co-Shepherd", senior_pastor: "Senior Pastor", discipleship_pastor: "Discipleship Pastor",
  small_group_leader: "Small Group Leader", peer_guide: "Peer Guide", leader: "Leader", admin: "Administrator", owner: "Owner",
};
export { CHURCH_LEADERSHIP };
