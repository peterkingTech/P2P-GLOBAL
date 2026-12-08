// Previewing unpublished plans and curricula (2026-12-01).
//
// A plan or curriculum that is not published yet (draft / under review / archived) can be opened on the real
// learner screens by the people who can edit content — exactly as a learner would see it, with a
// "Preview" banner, and with nothing recorded: no answers, no completion, no study time, no sharing.
// Everyone else is told it isn't available.
//
// What counts is the status of the CURRICULUM (or plan) — never of its modules or lessons: published core
// courses still contain modules marked "draft" that learners use every day, so those must never turn into a
// preview.
import { useEffect, useState } from "react";
import { supabase } from "@/contexts/AuthContext";

/** The roles that may edit content (the server's requireContentAdmin, plus super admins). */
export const PREVIEW_ROLES: ReadonlySet<string> = new Set(["super_admin", "admin_content", "regional_admin", "church_leader", "peer_guide"]);
export const canPreviewDrafts = (role: string | null | undefined) => !!role && PREVIEW_ROLES.has(role);

/**
 * Admins reviewing content (owner 2026-12-02): every plan, module and lesson is open to them — no sequential locks,
 * so they can check anything without doing the assignments first. Only the real admin roles: peer guides and church
 * leaders are learners too, and keep the normal locks. The server applies the same rule (curriculum.ts
 * callerReviewsUnlocked).
 */
export const UNLOCKED_REVIEW_ROLES: ReadonlySet<string> = new Set(["super_admin", "admin_content"]);
export const reviewsUnlocked = (role: string | null | undefined) => !!role && UNLOCKED_REVIEW_ROLES.has(role);

/** Not published yet: shown only as a preview. A missing status is treated as published (older rows). */
export const isUnpublished = (status: string | null | undefined) => !!status && status !== "published";

/** Where a plan or curriculum opens on the learner screens. */
export const previewPath = (c: { id: string; type?: string | null }) => (c.type === "plan" ? `/plan/${c.id}` : `/curriculum/${c.id}`);

export const statusLabel = (status: string | null | undefined) =>
  !status ? "Draft" : status === "under_review" ? "Under review" : status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");

export interface ContainerStatus { status: string | null; type: string | null }

/**
 * The status of the curriculum (or plan) a module or lesson belongs to — `undefined` while loading, `null` if
 * it can't be found. Kingdom Stories chapters (their own hidden curriculum) are never a preview.
 */
export function useContainerStatus(target: { lessonId?: string | null; moduleId?: string | null; curriculumId?: string | null }): ContainerStatus | null | undefined {
  const { lessonId, moduleId, curriculumId } = target;
  const [state, setState] = useState<ContainerStatus | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setState(undefined);
    (async () => {
      let mod = moduleId ?? null, cur = curriculumId ?? null;
      if (!cur && !mod && lessonId) {
        const { data } = await supabase.from("p2p_lessons").select("module_id").eq("id", lessonId).maybeSingle();
        mod = (data?.module_id as string | undefined) ?? null;
      }
      if (!cur && mod) {
        const { data } = await supabase.from("p2p_modules").select("curriculum_id").eq("id", mod).maybeSingle();
        cur = (data?.curriculum_id as string | undefined) ?? null;
      }
      if (!cur) { if (live) setState(null); return; }
      const { data } = await supabase.from("p2p_curriculums").select("status,type").eq("id", cur).maybeSingle();
      if (live) setState(data ? { status: (data.status as string) ?? null, type: (data.type as string) ?? null } : null);
    })().catch(() => { if (live) setState(null); });
    return () => { live = false; };
  }, [lessonId, moduleId, curriculumId]);
  return state;
}

/**
 * For a screen: is this content a preview, and may this person see it?
 *   preview  — the curriculum/plan isn't published (and isn't a Kingdom Stories chapter), or Leader Preview is on
 *   blocked  — a preview, but this person can't edit content: show "not available"
 *   leader   — Leader Preview (read-only, confirmed by the server — see useLeaderPreview)
 */
export function previewState(container: ContainerStatus | null | undefined, role: string | null | undefined, leader = false) {
  if (leader) return { preview: true, blocked: false, status: container?.status ?? null, leader: true };
  const preview = !!container && container.type !== "kingdom_story" && isUnpublished(container.status);
  return { preview, blocked: preview && !canPreviewDrafts(role), status: container?.status ?? null, leader: false };
}

// ── Leader Preview (owner brief 2026-12-08 §1) ────────────────────────────────────────────────────────────────
// Shepherds, co-shepherds, church leaders, circle leaders and group-study hosts may READ the complete Learning
// Plans their community uses — every lesson, in any order — to prepare. It reuses the preview mode above: nothing
// is recorded (no answers, completion, study time or sharing) and nothing can be edited. The server decides who
// may (GET /leader-preview/...); the app only asks when a screen was opened in Leader Preview.
export interface LedCommunity { kind: "church" | "family" | "circle" | "group_study"; id: string; name: string }
export type LeaderPreview = { allowed: boolean; communities: LedCommunity[] };

const leaderCache = new Map<string, Promise<LeaderPreview>>();
async function askLeaderPreview(path: string): Promise<LeaderPreview> {
  const { apiFetch } = await import("@/lib/apiClient");
  const res = await apiFetch(path);
  if (!res.ok) return { allowed: false, communities: [] };
  const d = (await res.json()) as { allowed?: boolean; communities?: LedCommunity[] };
  return { allowed: !!d.allowed, communities: d.communities ?? [] };
}

/**
 * May the signed-in person open this curriculum/plan or lesson in Leader Preview? `undefined` while asking (or when
 * `enabled` is false — then nothing is requested). Answers are reused for a minute.
 */
export function useLeaderPreview(target: { curriculumId?: string | null; lessonId?: string | null }, enabled: boolean): LeaderPreview | undefined {
  const path = target.lessonId ? `/leader-preview/lessons/${target.lessonId}` : target.curriculumId ? `/leader-preview/curricula/${target.curriculumId}` : null;
  const [state, setState] = useState<LeaderPreview | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !path) { setState(undefined); return; }
    let live = true;
    let p = leaderCache.get(path);
    if (!p) {
      p = askLeaderPreview(path).catch(() => ({ allowed: false, communities: [] }));
      leaderCache.set(path, p);
      setTimeout(() => leaderCache.delete(path), 60_000);
    }
    p.then((r) => { if (live) setState(r); });
    return () => { live = false; };
  }, [path, enabled]);
  return state;
}

/** "the Grace Family", "Hope Church and Alpha Circle" — for the Leader Preview banner. */
export function communityNames(list: LedCommunity[]): string {
  const names = [...new Set(list.map((c) => c.name).filter(Boolean))];
  return names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}
