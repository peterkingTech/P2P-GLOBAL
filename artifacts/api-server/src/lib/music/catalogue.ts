import { supabaseServiceRole as db } from "../supabase";
import type { ProviderTrack } from "./provider";
import { rightsFoundry } from "./rightsFoundry";

// P2P Gospel Music catalogue (owner 2026-12-14: "picking and adding songs should function freely without admin
// approval, just like Instagram"). Members search The Rights Foundry live, but ONLY inside the Gospel collections
// below (their own tags, checked live 2026-12-14 via GET /v1/taxonomies) and never explicit tracks. Admins can
// still remove a song (p2p_music_tracks.review_status 'removed' / 'rejected' / 'restricted'), which hides it from
// search and blocks new posts with it. No approval step.
//
// Credits (rate card from GET /v1/credits): a first search page = 2, next page = 1, a track lookup = 1, adding
// a song to a post (sync) = 200. To keep members from spending the balance by accident:
//   • identical searches are answered from memory for 10 minutes (metadata only — signed links expire in an hour,
//     so a cached answer is never older than 10 minutes and is never written anywhere);
//   • each member has a daily allowance of provider searches (cached answers don't count);
//   • nothing searches while someone types — the app searches when they press search or change collection.

export const provider = rightsFoundry;

export interface MusicCollection { key: string; label: string; filter: { genre?: string; theme?: string; vocals?: string }; about: string }

// Chosen 2026-12-14 after sampling the catalogue: only the publisher's own editorial Gospel tags are reliably
// Christian music. "gospelreligion" (244 root tracks: worship, praise, Gospel, hymns) and "gospel hymns" (41).
// The broader tags (theme worship / faith / church, analysed genre "gospel", theme religionspirituality) were mostly
// secular pop, film and sports music, so they are NOT offered. Admins can still remove any single song.
export const COLLECTIONS: MusicCollection[] = [
  { key: "gospel", label: "Gospel and Worship", filter: { genre: "gospelreligion" }, about: "Gospel, worship and praise songs" },
  { key: "hymns", label: "Hymns", filter: { genre: "gospel hymns" }, about: "Hymns" },
  { key: "instrumental", label: "Instrumental", filter: { genre: "gospelreligion", vocals: "instrumental" }, about: "Gospel music without singing" },
  // Added 2026-12-14: sacred classical tagged Christian by the publisher (88 tracks: Handel, Orthodox choirs, psalms).
  { key: "sacred", label: "Sacred and Choir", filter: { genre: "classical", theme: "christianity" }, about: "Sacred classical and choir music" },
];
export const collectionByKey = (k: string) => COLLECTIONS.find((c) => c.key === k) ?? null;

export const DAILY_SEARCH_LIMIT = Number(process.env.MUSIC_DAILY_SEARCH_LIMIT || 60);
const CACHE_MS = 10 * 60 * 1000;
const PAGE_SIZE = 25;

export interface PublicTrack { id: string; title: string; artist: string | null; durationSeconds: number | null; previewUrl: string | null; vocals: string | null }

const searchCache = new Map<string, { at: number; tracks: ProviderTrack[]; total: number | null }>();
// Recently seen tracks by provider id — lets "add this song" check a track without paying for another lookup.
const seen = new Map<string, { at: number; track: ProviderTrack }>();
const searchesToday = new Map<string, { day: string; n: number }>();

function prune() {
  const now = Date.now();
  for (const [k, v] of searchCache) if (now - v.at > CACHE_MS) searchCache.delete(k);
  for (const [k, v] of seen) if (now - v.at > CACHE_MS) seen.delete(k);
  if (searchCache.size > 500) searchCache.clear();
  if (seen.size > 5000) seen.clear();
}

/** Track ids an admin has taken out of use. */
export async function blockedIds(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { data } = await db.from("p2p_music_tracks").select("provider_track_id,review_status").eq("provider", provider.key)
    .in("provider_track_id", ids).in("review_status", ["removed", "rejected", "restricted"]);
  return new Set((data ?? []).map((r: any) => String(r.provider_track_id)));
}

export function toPublic(t: ProviderTrack): PublicTrack {
  const v = (t.metadata as any)?.vocals;
  return { id: t.providerTrackId, title: t.title, artist: t.artist, durationSeconds: t.durationSeconds, previewUrl: t.previewUrl ?? null, vocals: typeof v === "string" ? v : null };
}

function countSearch(userId: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const cur = searchesToday.get(userId);
  const n = cur && cur.day === day ? cur.n : 0;
  if (n >= DAILY_SEARCH_LIMIT) return false;
  searchesToday.set(userId, { day, n: n + 1 });
  return true;
}

export class MusicLimitError extends Error { status = 429; }

export async function searchCatalogue(userId: string, collectionKey: string, text: string, page: number) {
  prune();
  const col = collectionByKey(collectionKey) ?? COLLECTIONS[0];
  const q = text.trim().slice(0, 100);
  const key = `${col.key}|${q.toLowerCase()}|${page}`;
  let hit = searchCache.get(key);
  let cached = true;
  if (!hit) {
    if (!countSearch(userId)) throw new MusicLimitError("You've reached today's music search limit. Try again tomorrow, or pick from the songs already shown.");
    const r = await provider.search({ text: q || undefined, ...col.filter, explicit: false, page, limit: PAGE_SIZE });
    hit = { at: Date.now(), tracks: r.tracks.filter((t) => t.explicit !== true), total: r.total };
    searchCache.set(key, hit);
    cached = false;
  }
  for (const t of hit.tracks) seen.set(t.providerTrackId, { at: Date.now(), track: t });
  const blocked = await blockedIds(hit.tracks.map((t) => t.providerTrackId));
  return {
    collection: col.key, cached, total: hit.total, page, pageSize: PAGE_SIZE,
    tracks: hit.tracks.filter((t) => !blocked.has(t.providerTrackId)).map(toPublic),
  };
}

/** A track from a recent search (no provider call). */
export function seenTrack(providerTrackId: string): ProviderTrack | null { return seen.get(providerTrackId)?.track ?? null; }

/** A track a member wants to add: from the recent-search memory, else one lookup (1 credit). Null = not usable. */
export async function trackForUse(providerTrackId: string): Promise<ProviderTrack | null> {
  if (!/^\d{1,12}$/.test(providerTrackId)) return null;
  prune();
  const t = seen.get(providerTrackId)?.track ?? (await provider.getTrack(providerTrackId));
  if (!t || t.explicit === true) return null;
  if ((await blockedIds([providerTrackId])).size) return null;
  return t;
}

/** Keep a record of every song used in a post (metadata only, no links, no audio). Returns P2P's track row id. */
export async function recordTrack(t: ProviderTrack): Promise<string | null> {
  const row = { provider: provider.key, provider_track_id: t.providerTrackId, title: t.title, artist: t.artist, album: t.album, duration_seconds: t.durationSeconds, metadata: t.metadata };
  await db.from("p2p_music_tracks").upsert(row, { onConflict: "provider,provider_track_id", ignoreDuplicates: true });
  const { data } = await db.from("p2p_music_tracks").select("id").eq("provider", provider.key).eq("provider_track_id", t.providerTrackId).maybeSingle();
  return data?.id ?? null;
}

/**
 * TEMPORARY OFF SWITCH (owner brief 2026-12-15 "Temporarily hide and disable the music feature"): music licensing,
 * provider choice and rights are not settled, so ALL music is off — member search, previews, adding a song, mixing,
 * new licences / master files, and admin catalogue calls to the provider — whatever MUSIC_ENABLED says on Railway.
 * Nothing is deleted: code, provider settings, tracks, licences and usage records stay. To reactivate after licensing
 * is approved: set this to true (and MUSIC_ENABLED=true on Railway), and MUSIC_UI_ENABLED in the app's lib/musicApi.ts.
 */
export const MUSIC_FEATURE_AVAILABLE = false;

export const musicEnabled = () => MUSIC_FEATURE_AVAILABLE && process.env.MUSIC_ENABLED === "true" && provider.configured();
