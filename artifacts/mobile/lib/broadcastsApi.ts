import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiRequest } from "@/lib/apiClient";

// Official P2P announcements & broadcasts (server: api-server routes/broadcasts.ts; brief 2026-12-15).

export type BroadcastStatus = "draft" | "scheduled" | "sending" | "sent" | "cancelled" | "withdrawn";
export type AudienceCategory = "peers" | "churches" | "ministries" | "organisations" | "verified_organisations" | "missionaries" | "selected";
export type AudienceScope = "worldwide" | "continent" | "country" | "city";
export interface Segment { category: AudienceCategory; scope: AudienceScope; value?: string | null; userIds?: string[]; names?: string[] }
export interface Broadcast {
  id: string; kind: "announcement" | "service"; title: string; body: string; summary: string | null;
  links: { label: string; url: string }[]; channels: ("notification" | "mail")[]; audience: Segment[];
  media: { type: "image" | "video"; url: string | null; path: string; width: number | null; height: number | null }[];
  status: BroadcastStatus; pinned: boolean; important: boolean; scheduledAt: string | null; expiresAt: string | null;
  publishedAt: string | null; withdrawnAt: string | null; withdrawReason: string | null; recipientCount: number | null;
  audienceSnapshot: { unique: number; overlapRemoved: number; segments: { label: string; people: number; accounts: number; noLocation: number }[] } | null;
  createdAt: string; updatedAt: string;
}
export interface AudiencePreview { unique: number; overlapRemoved: number; inactiveRemoved: number; segments: { label: string; accounts: number; people: number; noLocation: number }[]; large: boolean; shareOfNetwork: number | null }

export const STATUS_LABEL: Record<BroadcastStatus, string> = { draft: "Draft", scheduled: "Scheduled", sending: "Sending", sent: "Sent", cancelled: "Cancelled", withdrawn: "Withdrawn" };

// Members
export const getMyAnnouncements = () => apiRequest<{ ready: boolean; announcements: Broadcast[] }>("/broadcasts/mine");
// The Messages-tab bell counts announcements published since the person last opened the announcements list
// (kept on this device). It never counts ordinary messages or notifications.
const SEEN_KEY = "p2p.announcements.seenAt";
export async function unseenAnnouncementCount(): Promise<number> {
  const [r, seen] = await Promise.all([getMyAnnouncements(), AsyncStorage.getItem(SEEN_KEY).catch(() => null)]);
  const since = seen ? Date.parse(seen) : 0;
  return r.announcements.filter((a) => a.status !== "withdrawn" && a.publishedAt && Date.parse(a.publishedAt) > since).length;
}
export const markAnnouncementsSeen = () => AsyncStorage.setItem(SEEN_KEY, new Date().toISOString()).catch(() => {});
export const getAnnouncement = (id: string) => apiRequest<{ announcement: Broadcast & { status: BroadcastStatus } }>(`/broadcasts/${id}`);

// Admin
const adm = <T = any>(p: string, init?: RequestInit) => apiRequest<T>(`/broadcasts/admin${p}`, init);
const j = (b: unknown) => ({ body: JSON.stringify(b) });
export const broadcastMeta = () => adm<{ categories: { key: AudienceCategory; label: string; help: string }[]; continents: Record<string, string>; knownCountries: string[]; canPublish: boolean }>("/meta");
export const listBroadcasts = () => adm<{ ready: boolean; broadcasts: Broadcast[] }>("/list");
export const previewAudience = (audience: Segment[]) => adm<AudiencePreview>("/preview", { method: "POST", ...j({ audience }) });
export const createBroadcast = (b: Partial<Broadcast> & Record<string, unknown>) => adm<{ ok: boolean; broadcast: Broadcast }>("", { method: "POST", ...j(b) });
export const getBroadcast = (id: string) => adm<{ broadcast: Broadcast; createdBy: string | null; publishedBy: string | null; delivery: { notification: { created: number; failed: number; queued: number; sentToProvider: number; read: number }; mail: { created: number; failed: number; queued: number } }; history: { actor: string; action: string; at: string; detail: any }[] }>(`/${id}`);
export const updateBroadcast = (id: string, b: Record<string, unknown>) => adm(`/${id}`, { method: "PATCH", ...j(b) });
export const publishBroadcast = (id: string, confirmUnique: number, confirmLarge: boolean) => adm<{ ok: boolean; status: string; unique: number }>(`/${id}/publish`, { method: "POST", ...j({ confirmUnique, confirmLarge }) });
export const cancelBroadcast = (id: string) => adm(`/${id}/cancel`, { method: "POST", ...j({}) });
export const withdrawBroadcast = (id: string, reason: string) => adm(`/${id}/withdraw`, { method: "POST", ...j({ reason }) });
export const listSavedAudiences = () => adm<{ audiences: { id: string; name: string; criteria: Segment[] }[] }>("/audiences/list");
export const saveAudience = (name: string, criteria: Segment[]) => adm("/audiences", { method: "POST", ...j({ name, criteria }) });
export const deleteSavedAudience = (id: string) => adm(`/audiences/${id}`, { method: "DELETE" });
export const searchPeople = (q: string) => adm<{ people: { id: string; name: string | null; username: string | null; countryCode: string | null }[] }>(`/people-search?q=${encodeURIComponent(q)}`);

/** Light formatting for announcement text: # heading, **bold**, *italic*, "- " bullets, blank line = new paragraph. */
export type Block = { kind: "h" | "p" | "li"; parts: { text: string; bold?: boolean; italic?: boolean }[] };
export function formatText(src: string): Block[] {
  const inline = (s: string) => {
    const out: Block["parts"] = [];
    const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
    let last = 0, m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push({ text: s.slice(last, m.index) });
      const t = m[0];
      out.push(t.startsWith("**") ? { text: t.slice(2, -2), bold: true } : { text: t.slice(1, -1), italic: true });
      last = m.index + t.length;
    }
    if (last < s.length) out.push({ text: s.slice(last) });
    return out;
  };
  return src.split(/\n/).map((line) => line.trimEnd()).filter((l, i, a) => l || (i > 0 && a[i - 1])).map((l) => {
    if (/^#{1,3}\s/.test(l)) return { kind: "h" as const, parts: inline(l.replace(/^#{1,3}\s/, "")) };
    if (/^[-•]\s/.test(l)) return { kind: "li" as const, parts: inline(l.replace(/^[-•]\s/, "")) };
    return { kind: "p" as const, parts: inline(l) };
  }).filter((b) => b.parts.some((p) => p.text.trim()));
}
