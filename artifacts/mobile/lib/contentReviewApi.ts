import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/apiClient";

// P2P Content Review Portal client (server: api-server routes/contentReviews.ts; docs/content-review/plan.md).

export type ReviewStatus = "draft" | "awaiting_review" | "in_review" | "feedback_submitted" | "changes_required" | "reviewed" | "closed" | "expired";
export interface ReviewNode { type: "category" | "curriculum" | "module" | "lesson"; id: string; title: string; status?: string | null; children?: ReviewNode[] }
export interface MyFeedback {
  id: string; level: string; targetId: string | null; lessonId: string | null; sectionId: string | null; quotedText: string | null; category: string;
  description: string | null; suggestion: string | null; comments: string | null; status: string; createdAt: string; updatedAt: string;
}

export const REVIEW_STATUS_LABEL: Record<ReviewStatus, string> = {
  draft: "Draft", awaiting_review: "Awaiting review", in_review: "In review", feedback_submitted: "Feedback submitted",
  changes_required: "Changes required", reviewed: "Reviewed", closed: "Closed", expired: "Expired",
};
export const FEEDBACK_CATEGORIES: { key: string; label: string }[] = [
  { key: "spelling_grammar", label: "Spelling and grammar" }, { key: "scripture_accuracy", label: "Biblical or scriptural accuracy" },
  { key: "factual_accuracy", label: "Factual accuracy" }, { key: "clarity", label: "Clarity and explanation" },
  { key: "missing_information", label: "Missing information" }, { key: "missing_scripture", label: "Missing Scripture references" },
  { key: "context", label: "Contextual concerns" }, { key: "structure", label: "Learning structure" },
  { key: "resources", label: "Supporting resources" }, { key: "improvement", label: "Suggested improvement" }, { key: "other", label: "Other" },
];
export const feedbackCategoryLabel = (k: string) => FEEDBACK_CATEGORIES.find((c) => c.key === k)?.label ?? "Other";
export const LEVEL_LABEL: Record<string, string> = { category: "Category", curriculum: "Plan / course", module: "Module", lesson: "Lesson", section: "Lesson section" };

// Reviewer
export const getMyReviews = (): Promise<{ ready: boolean; reviews: { id: string; title: string; status: ReviewStatus; expiresAt: string | null; myStatus: string; invitedAt: string; completedAt: string | null }[] }> => apiRequest("/content-reviews/mine");
export const getReview = (id: string): Promise<{ review: { id: string; title: string; instructions: string | null; status: ReviewStatus; expiresAt: string | null }; myStatus: string; tree: ReviewNode[]; scope?: { type: string; title: string }[]; lessonCount: number; feedback: MyFeedback[] }> => apiRequest(`/content-reviews/${id}`);
export const respondToReview = (id: string, accept: boolean) => apiRequest(`/content-reviews/${id}/respond`, { method: "POST", body: JSON.stringify({ accept }) });
export const sendFeedback = (id: string, b: { level: string; targetId?: string | null; lessonId?: string | null; sectionId?: string | null; quotedText?: string; category: string; description?: string; suggestion?: string; comments?: string }) =>
  apiRequest<{ ok: boolean; id: string }>(`/content-reviews/${id}/feedback`, { method: "POST", body: JSON.stringify(b) });
export const editFeedback = (id: string, fid: string, b: Record<string, unknown>) => apiRequest(`/content-reviews/${id}/feedback/${fid}`, { method: "PATCH", body: JSON.stringify(b) });
export const finishReview = (id: string) => apiRequest(`/content-reviews/${id}/complete`, { method: "POST", body: "{}" });

/** Lesson screen (mode=review): may this person read this lesson for this package? undefined while asking. */
export function useReviewAccess(reviewId: string | undefined, lessonId: string | undefined, enabled: boolean) {
  const [state, setState] = useState<{ allowed: boolean; reviewTitle?: string; reason?: string } | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !reviewId || !lessonId) { setState(enabled ? { allowed: false } : undefined); return; }
    let live = true;
    apiRequest<{ allowed: boolean; reviewTitle?: string; reason?: string }>(`/content-reviews/${reviewId}/lessons/${lessonId}/access`)
      .then((r) => { if (live) setState(r); }).catch(() => { if (live) setState({ allowed: false }); });
    return () => { live = false; };
  }, [reviewId, lessonId, enabled]);
  return state;
}

// Admin
const adm = (p: string, init?: RequestInit) => apiRequest<any>(`/content-reviews/admin${p}`, init);
export const adminListReviews = () => adm("/list") as Promise<{ ready: boolean; reviews: { id: string; title: string; status: ReviewStatus; expiresAt: string | null; createdAt: string; reviewers: number; feedbackOpen: number; feedbackTotal: number }[] }>;
export const adminSearchContent = (q: string) => adm(`/content-search?q=${encodeURIComponent(q)}`) as Promise<{ results: { type: string; id: string; title: string; status: string | null; kind: string }[] }>;
export const adminSearchPeople = (q: string) => adm(`/people-search?q=${encodeURIComponent(q)}`) as Promise<{ people: { id: string; name: string | null; username: string | null; photoUrl: string | null }[] }>;
export const adminCreateReview = (b: { title: string; instructions?: string; expiresAt?: string | null; items: { type: string; id: string }[] }) => adm("", { method: "POST", body: JSON.stringify(b) }) as Promise<{ ok: boolean; id: string }>;
export const adminGetReview = (id: string) => adm(`/${id}`);
export const adminUpdateReview = (id: string, b: Record<string, unknown>) => adm(`/${id}`, { method: "PATCH", body: JSON.stringify(b) });
export const adminInvite = (id: string, userIds: string[]) => adm(`/${id}/reviewers`, { method: "POST", body: JSON.stringify({ userIds }) });
export const adminRevoke = (id: string, userId: string) => adm(`/${id}/reviewers/${userId}/revoke`, { method: "POST", body: "{}" });
export const adminUpdateFeedback = (fid: string, b: { status?: string; adminNote?: string }) => adm(`/feedback/${fid}`, { method: "PATCH", body: JSON.stringify(b) });
