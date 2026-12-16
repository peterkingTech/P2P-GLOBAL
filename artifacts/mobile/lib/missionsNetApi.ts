import { apiRequest } from "@/lib/apiClient";
import { supabase } from "@/contexts/AuthContext";

// Missions network client (server: api-server/src/routes/missionsNetwork.ts + missionsSocial.ts; tables 274 + 277).
// Every permission is checked on the server — this file only calls it.

export type AccountKind = "individual" | "church" | "organisation" | "other" | "ministry" | "movement"; // ministry / movement: Mission Spotlights (281)
export interface MissionAccount {
  id: string; kind: AccountKind; name: string; description: string | null; focus: string[]; countryCode: string | null; region: string | null;
  website: string | null; verification: "unverified" | "pending" | "verified" | "rejected"; verified: boolean; logoUrl: string | null;
  churchLinked: boolean; allowCollabInvites: boolean; role?: "owner" | "admin" | "editor";
  /** Mission Spotlights (281): shown in Mission Spotlights · curated by P2P (nobody owns it yet). Absent on older servers. */
  isSpotlight?: boolean; curated?: boolean;
  /** The official P2P Global Missions Team (283), run by P2P administrators. Absent on older servers. */
  official?: boolean;
}
export interface PostMedia { id: string; type: "image" | "video"; url: string | null; width: number | null; height: number | null; durationSeconds: number | null; trimStart?: number | null; trimEnd?: number | null }
export interface MissionPost {
  id: string; kind: "reel" | "photo" | "update"; caption: string | null; category: string | null; countryCode: string | null; placeLabel: string | null;
  visibility: "public" | "followers" | "project" | "private"; status: "draft" | "published" | "archived" | "pending_review";
  commentsEnabled: boolean; createdAt: string; publishedAt: string | null; account: MissionAccount | null; publishedBy: string | null;
  project: { id: string; title: string | null } | null; collaborators: (MissionAccount & { status: "accepted" | "invited" })[];
  media: PostMedia[]; likeCount: number; iLike: boolean; commentCount: number; saved: boolean; canManage: boolean;
  /** Gospel music in the video. status: ready (in the video) · queued/processing (being added) · failed · draft. */
  /** Public map point (never the chosen point). Managers also get the visibility and label. */
  location?: { lat: number; lng: number; label: string | null; approximate: boolean } | null;
  locationVisibility?: string | null; locationLabel?: string | null;
  music?: { title: string | null; artist: string | null; status: "draft" | "queued" | "processing" | "ready" | "failed" | null; audioUrl?: string | null; hasExport?: boolean } | null;
}
export interface ProjectSummary { id: string; title: string; status: string; visibility?: string; category?: string | null; region?: string | null; countryCode?: string | null; role?: string; memberStatus?: string; canPublish?: boolean; profileId?: string }

const j = (body: unknown) => ({ body: JSON.stringify(body) });
const net = (p: string, init?: RequestInit) => apiRequest<any>(`/missions/net${p}`, init);

// Accounts
export const getMyAccounts = (): Promise<{ ready: boolean; accounts: MissionAccount[]; pendingAdminInvites: number }> => net("/me/accounts");
export const getMyChurches = (): Promise<{ churches: { id: string; name: string; place: string; verified: boolean; alreadyLinked: boolean }[] }> => net("/me/churches");
export const createAccount = (b: { kind: AccountKind; name?: string; description?: string; focus?: string[]; countryCode?: string; region?: string; website?: string; churchId?: string; allowCollabInvites?: boolean }) => net("/profiles", { method: "POST", ...j(b) }) as Promise<{ id: string }>;
/** before: the next page of older posts (the response's nextBefore; null/absent = no more). */
export const getAccount = (id: string, before?: string | null): Promise<{ profile: MissionAccount & { myRole: string | null; isFollowing: boolean; followers: number; notifyPosts?: boolean; notifyReady?: boolean }; posts: MissionPost[]; projects: ProjectSummary[]; nextBefore?: string | null }> =>
  net(`/profiles/${id}${before ? `?before=${encodeURIComponent(before)}` : ""}`);
export const updateAccount = (id: string, b: Record<string, unknown>) => net(`/profiles/${id}`, { method: "PATCH", ...j(b) });
export const requestVerification = (id: string) => net(`/profiles/${id}/request-verification`, { method: "POST" });
export const followAccount = (id: string, on: boolean) => net(`/profiles/${id}/follow`, { method: "POST", ...j({ on }) });
/** "Turn on post notifications" for an account (turning on also follows). Needs migration 278. */
export const setPostNotifications = (id: string, on: boolean) => net(`/profiles/${id}/notify`, { method: "POST", ...j({ on }) });
/** Public projects shown on the Missions map (country / region only). */
export const getMissionMap = (): Promise<{ ready: boolean; projects: { id: string; title: string; category: string | null; region: string | null; countryCode: string | null; status: string; account: { id: string; name: string } }[] }> => net("/map");
/** Owner/administrators: a download link for the Reel file (with music: Rights Foundry Export Sync, made once per post). */
export const exportPostVideo = (id: string): Promise<{ url: string; fileName: string; withMusic: boolean; creditsUsed: number }> => net(`/posts/${id}/export`, { method: "POST", ...j({}) });
export const searchAccounts = (q: string, forCollab = false): Promise<{ profiles: MissionAccount[] }> => net(`/profiles/search?q=${encodeURIComponent(q)}${forCollab ? "&forCollab=1" : ""}`);
export const getDashboard = (id: string) => net(`/profiles/${id}/dashboard`);
export const getActivity = (id: string): Promise<{ activity: { id: string; action: string; at: string; actor: string | null; subject: string | null; postId: string | null; projectId: string | null }[] }> => net(`/profiles/${id}/activity`);
// Administrators
export const getAdmins = (id: string): Promise<{ myRole: string; admins: { userId: string; name: string; username: string | null; role: string; status: string; since: string }[] }> => net(`/profiles/${id}/admins`);
export const inviteAdmin = (id: string, user: string) => net(`/profiles/${id}/admins`, { method: "POST", ...j({ user }) });
export const respondAdminInvite = (id: string, accept: boolean) => net(`/profiles/${id}/admins/respond`, { method: "POST", ...j({ accept }) });
export const removeAdmin = (id: string, userId: string) => net(`/profiles/${id}/admins/${userId}`, { method: "DELETE" });
// Posts
export const createPost = (b: { profileId: string; kind: string; caption?: string; category?: string | null; projectId?: string | null; countryCode?: string | null; placeLabel?: string; visibility: string; commentsEnabled: boolean; media: { path: string; mediaType: "image" | "video"; width?: number; height?: number; durationSeconds?: number; trimStartSeconds?: number; trimEndSeconds?: number }[]; publish: boolean; collaboratorIds: string[]; location?: import("@/lib/missionsMapApi").ChosenLocation | null; music?: { trackId: string; startSeconds: number; musicVolume: number; originalVolume: number } | null }) =>
  net("/posts", { method: "POST", ...j(b) }) as Promise<{ id: string; status: string; invited: number }>;
export const getPost = (id: string): Promise<{ post: MissionPost }> => net(`/posts/${id}`);
export const updatePost = (id: string, b: Record<string, unknown>) => net(`/posts/${id}`, { method: "PATCH", ...j(b) });
export const removePost = (id: string) => net(`/posts/${id}`, { method: "DELETE" });
export const savePost = (id: string, on: boolean) => net(`/posts/${id}/save`, { method: "POST", ...j({ on }) });
export const inviteCollaborators = (postId: string, profileIds: string[]) => net(`/posts/${postId}/collaborators`, { method: "POST", ...j({ profileIds }) });
export const respondCollab = (postId: string, profileId: string, accept: boolean) => net(`/posts/${postId}/collaborators/${profileId}/respond`, { method: "POST", ...j({ accept }) });
export const removeCollaborator = (postId: string, profileId: string) => net(`/posts/${postId}/collaborators/${profileId}`, { method: "DELETE" });
// Feed / mine
export const getFeed = (tab: "forYou" | "following", before?: string): Promise<{ ready: boolean; posts: MissionPost[]; following?: number }> => net(`/feed?tab=${tab}${before ? `&before=${encodeURIComponent(before)}` : ""}`);
export const getMyPosts = (status: "published" | "draft" | "archived", profileId?: string): Promise<{ posts: MissionPost[] }> => net(`/me/posts?status=${status}${profileId ? `&profileId=${profileId}` : ""}`);
export const getMySaved = (): Promise<{ posts: MissionPost[] }> => net("/me/saved");
export const getInvitations = (): Promise<{ adminInvites: { profileId: string; accountName: string; at: string }[]; collabInvites: { postId: string; forProfileId: string; forAccountName: string; at: string; post: MissionPost | null }[]; projectInvites: { projectId: string; title: string; role: string; canPublish: boolean; at: string }[] }> => net("/me/invitations");
// Projects
export const createProject = (b: { profileId: string; title: string; description?: string; category?: string | null; countryCode?: string | null; region?: string; visibility: string; showOnMap: boolean; location?: import("@/lib/missionsMapApi").ChosenLocation | null }) => net("/projects", { method: "POST", ...j(b) }) as Promise<{ id: string }>;
export const getProject = (id: string) => net(`/projects/${id}`);
export const updateProject = (id: string, b: Record<string, unknown>) => net(`/projects/${id}`, { method: "PATCH", ...j(b) });
export const inviteProjectMember = (id: string, user: string, role: string, canPublish: boolean) => net(`/projects/${id}/members`, { method: "POST", ...j({ user, role, canPublish }) });
export const respondProjectInvite = (id: string, accept: boolean) => net(`/projects/${id}/members/respond`, { method: "POST", ...j({ accept }) });
export const updateProjectMember = (id: string, userId: string, b: { role?: string; canPublish?: boolean }) => net(`/projects/${id}/members/${userId}`, { method: "PATCH", ...j(b) });
export const removeProjectMember = (id: string, userId: string) => net(`/projects/${id}/members/${userId}`, { method: "DELETE" });
export const addJourneyEntry = (id: string, b: { kind: string; title: string; body?: string; occurredAt?: string }) => net(`/projects/${id}/journey`, { method: "POST", ...j(b) });
export const getMyProjects = (): Promise<{ projects: ProjectSummary[] }> => net("/me/projects");
export const getMyCollaborations = (): Promise<{ projects: ProjectSummary[]; posts: MissionPost[] }> => net("/me/collaborations");
export const getPostableProjects = (profileId: string): Promise<{ projects: { id: string; title: string }[] }> => net(`/me/postable-projects?profileId=${profileId}`);
// Collections
export const getCollections = (profileId: string): Promise<{ canManage: boolean; collections: { id: string; title: string; description: string | null; visibility: string; count: number }[] }> => net(`/profiles/${profileId}/collections`);
export const createCollection = (b: { profileId: string; title: string; description?: string; visibility: string }) => net("/collections", { method: "POST", ...j(b) });
export const getCollection = (id: string) => net(`/collections/${id}`);
export const addToCollection = (id: string, postId: string) => net(`/collections/${id}/items`, { method: "POST", ...j({ postId }) });
export const removeFromCollection = (id: string, postId: string) => net(`/collections/${id}/items/${postId}`, { method: "DELETE" });

// Likes, comments (comments can be liked) — stories and posts alike.
export type SocialKind = "stories" | "posts";
export interface SocialComment { id: string; body: string; createdAt: string; authorName: string; authorPhoto: string | null; authorUsername?: string | null; isMine: boolean; canRemove: boolean; likeCount: number; iLike: boolean }
export const getCounts = (stories: string[], posts: string[]): Promise<{ enabled: boolean; stories: Record<string, { likeCount: number; iLike: boolean; commentCount: number }>; posts: Record<string, { likeCount: number; iLike: boolean; commentCount: number }> }> =>
  apiRequest(`/missions/social/counts?stories=${stories.join(",")}&posts=${posts.join(",")}`);
export const getSocial = (kind: SocialKind, id: string): Promise<{ enabled: boolean; commentsEnabled: boolean; canModerate: boolean; likeCount: number; iLike: boolean; comments: SocialComment[] }> => apiRequest(`/missions/social/${kind}/${id}`);
export const like = (kind: SocialKind, id: string, on: boolean) => apiRequest(`/missions/social/${kind}/${id}/like`, { method: "POST", ...j({ on }) });
export const comment = (kind: SocialKind, id: string, body: string) => apiRequest(`/missions/social/${kind}/${id}/comments`, { method: "POST", ...j({ body }) });
export const removeComment = (id: string) => apiRequest(`/missions/social/comments/${id}`, { method: "DELETE" });
export const likeComment = (id: string, on: boolean) => apiRequest(`/missions/social/comments/${id}/like`, { method: "POST", ...j({ on }) });

// Upload into the member's own folder of the private 'mission-media' bucket (existing storage rule: <uid>/...).
function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => { const r = (Math.random() * 16) | 0; return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16); });
}
export async function uploadPostMedia(userId: string, asset: { uri: string; mimeType?: string | null; type?: string | null; width?: number; height?: number; duration?: number | null }) {
  const isVideo = asset.type === "video" || (asset.mimeType ?? "").startsWith("video/");
  const mime = asset.mimeType || (isVideo ? "video/mp4" : "image/jpeg");
  let ext = (mime.split("/")[1] || (isVideo ? "mp4" : "jpg")).split("+")[0].toLowerCase();
  if (ext === "jpeg") ext = "jpg";
  if (ext === "quicktime") ext = "mov";
  const path = `${userId}/posts/${uuid()}.${ext}`;
  const buf = await (await fetch(asset.uri)).arrayBuffer();
  if (buf.byteLength > 200 * 1024 * 1024) throw new Error("That file is too large (200 MB at most).");
  const { error } = await supabase.storage.from("mission-media").upload(path, buf, { contentType: mime, upsert: false });
  if (error) throw new Error("The upload didn't finish. Please try again.");
  return { path, mediaType: (isVideo ? "video" : "image") as "image" | "video", width: asset.width, height: asset.height,
    durationSeconds: typeof asset.duration === "number" ? (asset.duration > 1000 ? asset.duration / 1000 : asset.duration) : undefined };
}

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = { individual: "Individual Missionary", church: "Church Mission", organisation: "Ministry / Organisation Mission", other: "Mission Entity", ministry: "Ministry", movement: "Mission Movement" };
