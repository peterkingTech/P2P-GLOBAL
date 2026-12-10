// Unified Community Leadership Titles (owner brief 2026-12-09; api-server routes/leadership.ts, migration 265).
// One client for every community kind. TITLES are display only; PERMISSIONS are separate and explicitly given.
import { apiRequest } from "@/lib/apiClient";

export type CommunityKind = "family" | "church" | "circle" | "private_group" | "community";
export type Capability = "members.invite" | "community.edit" | "learning.manage" | "learning.preview" | "evaluation.evaluate" | "leadership.manage";
export interface TitleLibrary {
  categories: { key: string; name: string; titles: { key: string; title: string }[] }[];
  capabilities: { key: Capability; area: "community" | "learning" | "evaluation" | "administration"; label: string; description: string }[];
  supported: Record<CommunityKind, Capability[]>;
  creatorTitle: Record<CommunityKind, string>;
}
/** What a person chose in the title picker. */
export type TitleChoice =
  | { kind: "standard"; key: string; title: string }
  | { kind: "custom"; title: string; customTitleId?: string };
export interface CustomTitle { id: string; title: string; retired: boolean; inUse: number }
export interface LeaderTitle { id: string; title: string; titleKey: string | null; customTitleId: string | null; retiredTitle: boolean; permissions?: Capability[] }
export interface LeaderPerson { userId: string; name: string; photoUrl: string | null; isMe: boolean; roleLabel: string | null; fullAccess?: boolean; titles: LeaderTitle[] }
export interface Leadership {
  type: CommunityKind; id: string; available: boolean; canManage: boolean; isOwner: boolean;
  myPermissions: Capability[]; supported: Capability[]; grantable: Capability[];
  people: LeaderPerson[]; customTitles: CustomTitle[];
  members?: { userId: string; name: string; photoUrl: string | null; fullAccess?: boolean }[];
}
export interface LeadershipEvent { event: string; at: string; actor: string | null; subject: string | null; detail: Record<string, unknown> }

// The library rarely changes: keep one copy per app session.
let library: Promise<TitleLibrary> | null = null;
export function titleLibrary(): Promise<TitleLibrary> {
  if (!library) library = apiRequest<TitleLibrary>("/leadership/titles", {}, { fallbackError: "We couldn't load the leadership titles." }).catch((e) => { library = null; throw e; });
  return library;
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const base = (type: CommunityKind, id: string) => `/leadership/${type}/${encodeURIComponent(id)}`;
/** The title fields the API expects for a choice. */
export const titleBody = (c: TitleChoice) =>
  c.kind === "standard" ? { titleKey: c.key } : c.customTitleId ? { customTitleId: c.customTitleId } : { customTitle: c.title };

export const getLeadership = (type: CommunityKind, id: string) =>
  apiRequest<Leadership>(base(type, id), {}, { fallbackError: "We couldn't load this community's leadership." });
export const assignTitle = (type: CommunityKind, id: string, userId: string, choice: TitleChoice, permissions: Capability[] = []) =>
  apiRequest<{ assignment: { id: string } }>(`${base(type, id)}/assignments`, json("POST", { userId, ...titleBody(choice), permissions }), { fallbackError: "We couldn't give that title." });
export const updateAssignment = (type: CommunityKind, id: string, assignmentId: string, b: { choice?: TitleChoice; permissions?: Capability[] }) =>
  apiRequest<{ saved: boolean }>(`${base(type, id)}/assignments/${assignmentId}`, json("PATCH", { ...(b.choice ? titleBody(b.choice) : {}), ...(b.permissions ? { permissions: b.permissions } : {}) }), { fallbackError: "We couldn't save that change." });
export const removeAssignment = (type: CommunityKind, id: string, assignmentId: string) =>
  apiRequest<{ removed: boolean }>(`${base(type, id)}/assignments/${assignmentId}`, { method: "DELETE" }, { fallbackError: "We couldn't remove that title." });
export const createCustomTitle = (type: CommunityKind, id: string, title: string) =>
  apiRequest<{ title: { custom_title_id: string; title: string } }>(`${base(type, id)}/titles`, json("POST", { title }), { fallbackError: "We couldn't add that title." });
export const renameCustomTitle = (type: CommunityKind, id: string, titleId: string, title: string) =>
  apiRequest<{ saved: boolean }>(`${base(type, id)}/titles/${titleId}`, json("PATCH", { title }), { fallbackError: "We couldn't rename that title." });
export const retireCustomTitle = (type: CommunityKind, id: string, titleId: string, retired: boolean) =>
  apiRequest<{ retired: boolean }>(`${base(type, id)}/titles/${titleId}/retire`, json("POST", { retired }), { fallbackError: "We couldn't change that title." });
export const leadershipHistory = (type: CommunityKind, id: string) =>
  apiRequest<{ events: LeadershipEvent[] }>(`${base(type, id)}/history`, {}, { fallbackError: "We couldn't load the history." });

/**
 * After creating a community: give the creator the title they chose. The community already exists and the creator's
 * ownership comes from the existing role, so a failure here never undoes anything — it is reported, and the title
 * can be set later from the community's Leadership screen. Returns an error message, or null when saved.
 */
export async function saveCreatorTitle(type: CommunityKind, id: string, myUserId: string | null | undefined, choice: TitleChoice | null): Promise<string | null> {
  if (!choice || !myUserId) return null;
  try { await assignTitle(type, id, myUserId, choice, []); return null; }
  catch (e) { return (e as Error)?.message || "Your title couldn't be saved. You can set it on the Leadership screen."; }
}

/** The title suggested to the person creating each kind of community (they can change it in the picker). */
export const DEFAULT_CREATOR_TITLE: Record<CommunityKind, TitleChoice> = {
  family: { kind: "standard", key: "family_leader", title: "Family Leader" },
  church: { kind: "standard", key: "senior_pastor", title: "Senior Pastor" },
  circle: { kind: "standard", key: "leader", title: "Leader" },
  private_group: { kind: "standard", key: "leader", title: "Leader" },
  community: { kind: "standard", key: "founder", title: "Founder" },
};

/** Client-side check matching the server's (the server checks again). */
export function customTitleProblem(raw: string): string | null {
  const t = raw.replace(/\s+/g, " ").trim();
  if (t.length < 2) return "Enter a title of at least 2 characters.";
  if (t.length > 60) return "Keep the title to 60 characters or fewer.";
  if (/(https?|www\.)|[<>{}@#$%^*=_\\|~`]/i.test(t) || !/^[\p{L}\p{M}\p{N} '’\-&./()]+$/u.test(t)) return "Use letters, numbers, spaces and simple punctuation only.";
  if (!/\p{L}/u.test(t)) return "A title needs at least one letter.";
  return null;
}
