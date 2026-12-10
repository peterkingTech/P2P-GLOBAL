// Writer-chosen reflection sharing — Learning Plan sessions and Kingdom Stories (owner 2026-12-09; api-server
// routes/reflectionSharing.ts, migration 266). Reflections are private unless their writer shares one with ONE group:
// its leaders, or its members. Titles, permissions and evaluation never open a reflection.
import { apiRequest } from "@/lib/apiClient";

export type ShareAudience = "private" | "leaders" | "group";
export type ShareGroupType = "family" | "church" | "circle" | "private_group";
export interface ShareTarget { type: ShareGroupType; id: string; name: string }
export interface Sharing { audience: ShareAudience; groupType?: ShareGroupType; groupId?: string; groupName?: string | null }
export interface SharedReflection {
  id: string; author: { id: string; name: string; photoUrl: string | null }; audience: "leaders" | "group"; sharedAt: string; writtenAt: string;
  source: { kind: "kingdom_story" | "lesson" | "plan_session"; title: string; detail: string | null; storyId?: string; chapterNumber?: number; planId?: string | null; sessionId?: string | null };
  question: string | null; type: string; text: string | null; mediaUrl: string | null; durationSeconds: number | null;
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
let targets: Promise<{ targets: ShareTarget[] }> | null = null;
/** The groups I belong to (kept for a minute). */
export function shareTargets(): Promise<{ targets: ShareTarget[] }> {
  if (!targets) {
    targets = apiRequest<{ targets: ShareTarget[] }>("/reflections/share-targets", {}, { fallbackError: "We couldn't load your groups." }).catch((e) => { targets = null; throw e; });
    setTimeout(() => { targets = null; }, 60_000);
  }
  return targets;
}
export const sharingFor = (kind: "submission" | "journal", ids: string[]) =>
  apiRequest<{ sharing: Record<string, Sharing>; available?: boolean }>(`/reflections/sharing?kind=${kind}&ids=${ids.map(encodeURIComponent).join(",")}`, {}, { fallbackError: "" });
export const setSharing = (kind: "submission" | "journal", sourceId: string, s: Sharing) =>
  apiRequest<Sharing>("/reflections/sharing", json("PUT", { kind, sourceId, audience: s.audience, groupType: s.groupType, groupId: s.groupId }), { fallbackError: "We couldn't change who can see it." });
export const myPlanSessionReflection = (sessionId: string) =>
  apiRequest<{ available: boolean; reflection: { id: string; content: string; savedAt: string; sharing: Sharing } | null }>(`/reflections/plan-sessions/${sessionId}/mine`, {}, { fallbackError: "" });
export const savePlanSessionReflection = (sessionId: string, content: string, s: Sharing) =>
  apiRequest<{ id: string; sharing: Sharing }>(`/reflections/plan-sessions/${sessionId}`, json("POST", { content, audience: s.audience, groupType: s.groupType, groupId: s.groupId }), { fallbackError: "We couldn't save your reflection." });
export const sharedReflections = (groupType: ShareGroupType, groupId: string) =>
  apiRequest<{ available: boolean; isLeader: boolean; groupName: string | null; reflections: SharedReflection[] }>(`/reflections/shared/${groupType}/${groupId}`, {}, { fallbackError: "We couldn't load the shared reflections." });
