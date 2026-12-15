import { apiRequest } from "@/lib/apiClient";
import type { MissionAccount } from "@/lib/missionsNetApi";

// Mission Spotlights client (server: api-server/src/routes/missionSpotlights.ts; migration 281). A Spotlight is a
// Missions profile shown in Mission Spotlights — posts, projects, collections and administrators stay the Missions ones.
// Every permission is checked on the server; this file only calls it.

export type SpotlightKind = "individual" | "church" | "ministry" | "organisation" | "movement";
export const SPOTLIGHT_KINDS: { value: SpotlightKind; label: string; icon: string; help: string }[] = [
  { value: "individual", label: "Individual", icon: "person-outline", help: "A preacher, evangelist, missionary, pastor or Christian leader." },
  { value: "church", label: "Church", icon: "home-outline", help: "A local church or a church network." },
  { value: "ministry", label: "Ministry", icon: "heart-outline", help: "A Christian ministry or independent Gospel initiative." },
  { value: "organisation", label: "Organisation", icon: "business-outline", help: "A Christian or mission organisation or institution." },
  { value: "movement", label: "Mission Movement", icon: "git-network-outline", help: "A recognised mission movement or initiative." },
];
export const spotlightKindLabel = (k: string) => SPOTLIGHT_KINDS.find((x) => x.value === k)?.label ?? (k === "other" ? "Mission Entity" : "Mission profile");
export const spotlightKindIcon = (k: string) => SPOTLIGHT_KINDS.find((x) => x.value === k)?.icon ?? "git-network-outline";
export const SOCIAL_NETWORKS = [
  { key: "facebook", label: "Facebook" }, { key: "instagram", label: "Instagram" }, { key: "youtube", label: "YouTube" },
  { key: "x", label: "X" }, { key: "tiktok", label: "TikTok" }, { key: "linkedin", label: "LinkedIn" }, { key: "other", label: "Other link" },
] as const;
export const REPORT_REASONS = [
  { value: "inaccurate", label: "Information is wrong" },
  { value: "impersonation", label: "Pretends to be someone" },
  { value: "unauthorised", label: "Published without permission" },
  { value: "copyright", label: "Uses someone else's sermons, photos, music or writing" },
  { value: "endorsement", label: "Suggests an endorsement that doesn't exist" },
  { value: "inappropriate", label: "Inappropriate" },
  { value: "other", label: "Something else" },
] as const;

export interface Spotlight extends MissionAccount {
  isSpotlight: boolean; management: "owner_managed" | "p2p_curated"; curated: boolean; status: "draft" | "published" | "hidden";
  publishedAt: string | null; coverUrl: string | null; biography: string | null; vision: string | null; yearEstablished: number | null;
  socialLinks: Record<string, string>; areas: string[]; attribution: string | null;
  /** Editorially Featured by P2P (never automatic). */
  featured?: boolean;
  contact: { email: string | null; phone: string | null; public: boolean } | null; hiddenReason?: string | null;
}
export interface SpotlightDetail {
  spotlight: Spotlight; myRole: string | null; canManage: boolean; canEditAsP2P: boolean; isSpotlightAdmin: boolean; canClaim: boolean;
  myClaim: { id: string; status: "pending" | "approved" | "rejected" | "withdrawn"; at: string; note: string | null } | null;
  readyToPublish: boolean; missing: string[];
}
export interface SpotlightOptions {
  ready: boolean;
  self: { profileId: string | null; isSpotlight: boolean };
  churches: { id: string; name: string; place: string; profileId: string | null; canManageProfile: boolean }[];
  accounts: { id: string; name: string; kind: string; isSpotlight: boolean; role: string }[];
  isSpotlightAdmin: boolean;
}
/** Fields the create / edit form sends. */
export interface SpotlightInput {
  name?: string; description?: string; biography?: string; vision?: string; focus?: string[]; areas?: string[]; countryCode?: string;
  region?: string; website?: string; socialLinks?: Record<string, string>; yearEstablished?: number | null; contactEmail?: string;
  contactPhone?: string; contactPublic?: boolean; logoPath?: string; coverPath?: string; attribution?: string;
}

const j = (body: unknown) => ({ body: JSON.stringify(body) });
/** Errors keep the server's extra fields: `duplicates` (possible existing profiles) and `id` (an existing profile). */
export type SpotlightError = Error & { status?: number; duplicates?: { id: string; name: string; kind: string; countryCode: string | null; isSpotlight: boolean; curated: boolean }[]; id?: string };
const sp = <T = any>(p: string, init?: RequestInit) => apiRequest<T>(`/missions/spotlights${p}`, init, {
  makeError: (message, status, b) => Object.assign(new Error(message), { status, duplicates: Array.isArray(b.duplicates) ? b.duplicates : undefined, id: typeof b.id === "string" ? b.id : undefined }),
});

// Members
export const getSpotlights = (f: { q?: string; type?: string | null; country?: string | null; category?: string | null; limit?: number; featured?: boolean } = {}) => {
  const qs = new URLSearchParams();
  if (f.q) qs.set("q", f.q); if (f.type) qs.set("type", f.type); if (f.country) qs.set("country", f.country);
  if (f.category) qs.set("category", f.category); if (f.limit) qs.set("limit", String(f.limit)); if (f.featured) qs.set("featured", "1");
  return sp<{ ready: boolean; spotlights: Spotlight[] }>(`/?${qs.toString()}`);
};
export const getSpotlightOptions = () => sp<SpotlightOptions>("/me/options");
export const createSpotlight = (b: SpotlightInput & { mode: "self" | "church" | "account" | "new"; kind?: SpotlightKind; churchId?: string; accountId?: string; confirmNotDuplicate?: boolean }) =>
  sp<{ id: string }>("/", { method: "POST", ...j(b) });
export const getSpotlight = (id: string) => sp<SpotlightDetail>(`/${id}`);
export const updateSpotlight = (id: string, b: SpotlightInput) => sp(`/${id}`, { method: "PATCH", ...j(b) });
export const publishSpotlight = (id: string, publish: boolean) => sp<{ ok: true; status: string }>(`/${id}/publish`, { method: "POST", ...j({ publish }) });
export const claimSpotlight = (id: string, b: { onBehalf: "self" | "church" | "organisation"; churchId?: string; relationship: string; evidence?: string; contactEmail?: string; contactPhone?: string }) =>
  sp<{ id: string; status: string }>(`/${id}/claims`, { method: "POST", ...j(b) });
export const withdrawClaim = (id: string, claimId: string) => sp(`/${id}/claims/${claimId}/withdraw`, { method: "POST", ...j({}) });
export const reportSpotlight = (id: string, reason: string, details?: string) => sp(`/${id}/reports`, { method: "POST", ...j({ reason, details }) });

// P2P administrators (Admin Centre session; the server checks the roles)
export const adminSpotlightOverview = () => sp<{ ready: boolean; spotlights: Spotlight[]; pendingClaims: number; openReports: number; pendingVerifications: number }>("/admin/overview");
export const adminCreateSpotlight = (b: SpotlightInput & { kind: SpotlightKind; name: string; confirmNotDuplicate?: boolean }) => sp<{ id: string }>("/admin/create", { method: "POST", ...j(b) });
export const adminUpdateSpotlight = (id: string, b: SpotlightInput & { kind?: SpotlightKind }) => sp(`/admin/${id}`, { method: "PATCH", ...j(b) });
export const adminSetVisibility = (id: string, status: "published" | "draft" | "hidden", reason?: string) => sp(`/admin/${id}/visibility`, { method: "POST", ...j({ status, reason }) });
/** P2P editorial choice: show in the Featured row of Mission Spotlights. */
export const adminSetFeatured = (id: string, featured: boolean, order?: number) => sp(`/admin/${id}/featured`, { method: "POST", ...j({ featured, order }) });
export const adminSetVerification = (id: string, decision: "verified" | "rejected" | "unverified", note?: string) => sp(`/admin/${id}/verification`, { method: "POST", ...j({ decision, note }) });
export const adminInviteCurator = (id: string, user: string) => sp(`/admin/${id}/curators`, { method: "POST", ...j({ user }) });
export const adminRevokeAccess = (id: string, userId: string, reason: string) => sp(`/admin/${id}/admins/${userId}/revoke`, { method: "POST", ...j({ reason }) });
export const adminSpotlightHistory = (id: string) => sp<{
  activity: { id: string; action: string; at: string; actor: string | null; subject: string | null; detail: any }[];
  managers: { userId: string; name: string; role: string; status: string; since: string }[];
  claims: { id: string; claimant: string; onBehalf: string; status: string; at: string; decidedBy: string | null; note: string | null }[];
  reports: { id: string; reason: string; status: string; at: string; resolution: string | null }[];
}>(`/admin/${id}/history`);
export interface AdminClaim {
  id: string; at: string; onBehalf: "self" | "church" | "organisation"; relationship: string; evidence: string | null; contactEmail: string | null; contactPhone: string | null;
  church: { id: string; name: string } | null; spotlight: { id: string; name: string; kind: string | null };
  claimant: { id: string; name: string; username: string | null; email: string | null };
}
export const adminClaims = () => sp<{ claims: AdminClaim[] }>("/admin/claims");
export const adminDecideClaim = (claimId: string, approve: boolean, note: string) => sp(`/admin/claims/${claimId}`, { method: "POST", ...j({ approve, note }) });
export const adminReports = () => sp<{ reports: { id: string; reason: string; details: string | null; at: string; spotlight: { id: string; name: string } }[] }>("/admin/reports");
export const adminResolveReport = (reportId: string, outcome: "resolved" | "dismissed", resolution: string) => sp(`/admin/reports/${reportId}`, { method: "POST", ...j({ outcome, resolution }) });
export const adminRemovePost = (postId: string, reason: string) => sp(`/admin/posts/${postId}/remove`, { method: "POST", ...j({ reason }) });

/** Wording for the profile header: who manages it and whether P2P verified it — never implies an endorsement. */
export function spotlightStatusLine(s: Pick<Spotlight, "curated" | "verified" | "verification">) {
  const managed = s.curated ? "Curated by P2P Global" : "Managed by its owner";
  const verified = s.verified ? "Verified" : s.verification === "pending" ? "Verification pending" : "Not verified";
  return `${managed} · ${verified}`;
}

// Spotlight Mission Journey (owner 2026-12-15)
export interface JourneyEntry { id: string; title: string; body: string | null; happenedOn: string | null; happenedUntil: string | null; placeLabel: string | null; source: string | null; photoUrl: string | null; postId: string | null; createdAt: string; updatedAt: string }
export const getJourney = (id: string) => sp<{ canEdit: boolean; entries: JourneyEntry[] }>(`/${id}/journey`);
export const addJourney = (id: string, b: Record<string, unknown>) => sp<{ ok: true; id: string }>(`/${id}/journey`, { method: "POST", ...j(b) });
export const editJourney = (entryId: string, b: Record<string, unknown>) => sp(`/journey/${entryId}`, { method: "PATCH", ...j(b) });
