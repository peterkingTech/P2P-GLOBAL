import { apiRequest } from "@/lib/apiClient";
import { APP_SCHEME } from "@/lib/sharing";

// Missions: like, comment (comments can be liked) and share — owner 2026-12-12. Server: routes/missionsSocial.ts.
// Likes and comments need migration 274; until then `enabled` is false and only Share is offered.

export interface MissionComment { id: string; body: string; createdAt: string; authorName: string; isMine: boolean; likeCount: number; iLike: boolean }
export interface MissionStorySocial { enabled: boolean; likeCount: number; iLike: boolean; comments: MissionComment[] }

export async function getStorySocial(storyId: string): Promise<MissionStorySocial> {
  try {
    const r = await apiRequest<Partial<MissionStorySocial>>(`/missions/social/stories/${storyId}`);
    return { enabled: !!r.enabled, likeCount: r.likeCount ?? 0, iLike: !!r.iLike, comments: r.comments ?? [] };
  } catch {
    return { enabled: false, likeCount: 0, iLike: false, comments: [] };
  }
}
export const likeStory = (storyId: string, on: boolean) => apiRequest(`/missions/social/stories/${storyId}/like`, { method: "POST", body: JSON.stringify({ on }) });
export const commentOnStory = (storyId: string, body: string) => apiRequest(`/missions/social/stories/${storyId}/comments`, { method: "POST", body: JSON.stringify({ body }) });
export const deleteMissionComment = (commentId: string) => apiRequest(`/missions/social/comments/${commentId}`, { method: "DELETE" });
export const likeMissionComment = (commentId: string, on: boolean) => apiRequest(`/missions/social/comments/${commentId}/like`, { method: "POST", body: JSON.stringify({ on }) });

/** In-app link to a mission story (opens the story for anyone with P2P). */
export const missionStoryLink = (id: string) => `${APP_SCHEME}://missions/story/${id}`;
export function missionShareMessage(story: { id: string; title: string; summary?: string | null }) {
  return `🌍 P2P Missions — ${story.title}${story.summary ? `\n${story.summary}` : ""}\n${missionStoryLink(story.id)}`;
}
