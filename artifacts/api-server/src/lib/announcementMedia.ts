import { SUPABASE_PUBLIC_URL, supabaseServiceRole as db } from "./supabase";

// Church Announcements media (owner brief 2026-12-14; docs/content-review/plan.md). An announcement may carry an
// ordered list of photos and videos. Files live where announcement media always lived — the church-media bucket,
// <churchId>/announcements/... — whose storage policy lets only that church's leadership upload. They are never
// Missions files and never create a Mission post. image_url / video_url keep the first photo / video so app builds
// from before this change still show something.

export interface AnnouncementMedia { type: "image" | "video"; url: string; width?: number | null; height?: number | null; durationSeconds?: number | null }
export const MAX_ANNOUNCEMENT_MEDIA = 10;

const prefix = (churchId: string) => `${SUPABASE_PUBLIC_URL.replace(/\/+$/, "")}/storage/v1/object/public/church-media/${churchId}/announcements/`;

/** Clean the list sent by the app: only this church's announcement files, at most 10, known types. Throws on outsiders. */
export function cleanMedia(raw: unknown, churchId: string): AnnouncementMedia[] {
  if (!Array.isArray(raw)) return [];
  const p = prefix(churchId);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null);
  return raw.slice(0, MAX_ANNOUNCEMENT_MEDIA).map((m: any) => {
    const type = m?.type === "video" ? "video" : m?.type === "image" ? "image" : null;
    const url = typeof m?.url === "string" ? m.url.trim() : "";
    if (!type || !url.startsWith(p) || url.length > 600) {
      throw Object.assign(new Error("Media must be uploaded to this church's announcements first."), { status: 400 });
    }
    return { type, url, width: num(m.width), height: num(m.height), durationSeconds: num(m.durationSeconds) };
  });
}

/** The legacy single fields, from the list. */
export function legacyFields(media: AnnouncementMedia[]) {
  return { image_url: media.find((m) => m.type === "image")?.url ?? null, video_url: media.find((m) => m.type === "video")?.url ?? null };
}

/** Is migration 280 (announcements.media) applied? Checked once a minute. */
let ready: { at: number; v: boolean } | null = null;
export async function mediaColumnReady(): Promise<boolean> {
  if (ready && Date.now() - ready.at < 60_000) return ready.v;
  const { error } = await db.from("p2p_church_announcements").select("media").limit(1);
  ready = { at: Date.now(), v: !error };
  return ready.v;
}

/** The list for an announcement row: the stored list, or the old single photo / video. */
export function mediaOf(row: Record<string, unknown>): AnnouncementMedia[] {
  const list = Array.isArray(row.media) ? (row.media as AnnouncementMedia[]) : [];
  if (list.length) return list;
  const out: AnnouncementMedia[] = [];
  if (typeof row.image_url === "string" && row.image_url) out.push({ type: "image", url: row.image_url });
  if (typeof row.video_url === "string" && row.video_url) out.push({ type: "video", url: row.video_url });
  return out;
}
