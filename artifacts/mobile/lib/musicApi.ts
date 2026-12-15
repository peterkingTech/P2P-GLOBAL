import { apiRequest } from "@/lib/apiClient";

// P2P Gospel Music (server: api-server routes/music.ts + lib/music/*). Owner 2026-12-14: members pick songs freely,
// like Instagram — search a Gospel collection, tap to preview, choose the part, add it to a Reel. The server adds the
// song to the video once, on publish. Preview links last about an hour and are never saved on the phone.

/**
 * TEMPORARY OFF SWITCH (owner brief 2026-12-15): no music controls anywhere in the app — no Add music, catalogue,
 * search, preview, start point or volumes, and no "switched on later" box. Reels keep their own sound. Songs already in
 * published posts still play as part of those posts. Reactivate with the server's MUSIC_FEATURE_AVAILABLE.
 */
export const MUSIC_UI_ENABLED = false;

export interface MusicCollection { key: string; label: string; about: string }
export interface MusicStatus { enabled: boolean; collections: MusicCollection[]; dailySearchLimit: number; canRemoveSongs?: boolean }
export interface MusicTrack { id: string; title: string; artist: string | null; durationSeconds: number | null; previewUrl: string | null; vocals: string | null }
export interface MusicSearch { collection: string; cached: boolean; total: number | null; page: number; pageSize: number; tracks: MusicTrack[] }

/** What the member chose for their Reel (sent with the post). Volumes 0–1. */
export interface MusicChoice { track: MusicTrack; startSeconds: number; musicVolume: number; originalVolume: number }

export const getMusicStatus = (): Promise<MusicStatus> => apiRequest("/music/status");
export const searchMusic = (collection: string, q: string, page = 1): Promise<MusicSearch> =>
  apiRequest(`/music/search?collection=${encodeURIComponent(collection)}&q=${encodeURIComponent(q.trim())}&page=${page}`);
/** super_admin / admin_content: take a song out of the picker for everyone. */
export const removeSong = (trackId: string) => apiRequest("/music/admin/remove-song", { method: "POST", body: JSON.stringify({ trackId }) });
export const freshPreview = (trackId: string): Promise<{ url: string }> => apiRequest(`/music/preview/${encodeURIComponent(trackId)}`);

export function clock(sec: number | null | undefined): string {
  const s = Math.max(0, Math.round(sec ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** One line for a post's music, like Instagram's "♪ Song · Artist". Managers also see progress. */
export function musicLine(m: { title: string | null; artist: string | null; status: string | null } | null | undefined): string | null {
  if (!m || !m.title) return null;
  const song = [m.title, m.artist].filter(Boolean).join(" · ");
  if (m.status === "ready") return `♪ ${song}`;
  if (m.status === "queued" || m.status === "processing") return `♪ Adding music: ${song}…`;
  if (m.status === "draft") return `♪ ${song} (added when you publish)`;
  if (m.status === "failed") return `♪ Music couldn't be added (${m.title}). The original sound is kept.`;
  return null;
}
