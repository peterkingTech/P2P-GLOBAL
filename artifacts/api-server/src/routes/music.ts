import { Router } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import { COLLECTIONS, DAILY_SEARCH_LIMIT, MUSIC_FEATURE_AVAILABLE, MusicLimitError, blockedIds, musicEnabled as catalogueEnabled, provider, recordTrack, searchCatalogue, seenTrack } from "../lib/music/catalogue";

// P2P Gospel Music API (owner brief 2026-12-12, parts 10–14). Mounted at /music. OFF by default.
//
// Switches (environment, names only — never values in code; changing them needs the owner's approval):
//   MUSIC_ENABLED=true          members can search Gospel music, preview it, and add a song to a Reel
//   RIGHTS_FOUNDRY_API_TOKEN    provider token (server only)
//   MUSIC_DAILY_SEARCH_LIMIT    optional, provider searches per member per day (default 60)
//
// Rules enforced HERE, not in the app (owner 2026-12-14: free picking like Instagram, no approval step):
//   • Members search only inside P2P's Gospel collections (lib/music/catalogue.ts) and never get explicit tracks.
//   • Admins can remove a song (review_status removed / rejected / restricted): it disappears from search and can't be
//     added to new posts. Posts already published keep it.
//   • No licence is requested when someone opens the picker or plays a preview — only when a Reel with music is
//     published (lib/music/mixer.ts adds the song to the video once; viewers cost nothing).
//   • Signed URLs are passed through, never stored; the WAV master is streamed into the mix and never kept.

const router = Router();
const musicAdmin = [requireAdmin, requireRole("super_admin", "admin_content")] as const;
// While music is paused (lib/music/catalogue.ts MUSIC_FEATURE_AVAILABLE) admins may only READ records: no provider
// calls (they spend credits) and no catalogue decisions.
const PAUSED = "Music is paused until licensing is confirmed. Records can be viewed but not changed.";
const musicWritesAllowed = (_req: unknown, res: import("express").Response, next: () => void) => { if (!MUSIC_FEATURE_AVAILABLE) { res.status(503).json({ error: PAUSED }); return; } next(); };

const tablesMissing = (e: any) => !!e && (e.code === "42P01" || /relation .* does not exist|Could not find the table/i.test(e.message ?? ""));

async function logUsage(kind: string, userId: string | null, extra: Record<string, unknown> = {}) {
  try { await db.from("p2p_music_usage_events").insert({ provider: provider.key, kind, user_id: userId, ...extra }); } catch { /* usage log is best-effort */ }
}

const MUSIC_ADMIN_ROLES = new Set(["super_admin", "admin_content"]);
async function canRemoveSongs(userId: string) {
  const { data } = await db.from("p2p_profiles").select("role").eq("id", userId).maybeSingle();
  return MUSIC_ADMIN_ROLES.has(String(data?.role ?? ""));
}

// ── Members ───────────────────────────────────────────────────────────────────────────────────────────────────
// Free picking (owner 2026-12-14): any Gospel song from the collections in lib/music/catalogue.ts, no approval step.
router.get("/status", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return res.status(401).json({ error: "Sign in required." });
  return res.json({
    enabled: catalogueEnabled(), syncEnabled: catalogueEnabled(),
    collections: COLLECTIONS.map((c) => ({ key: c.key, label: c.label, about: c.about })),
    dailySearchLimit: DAILY_SEARCH_LIMIT,
    canRemoveSongs: await canRemoveSongs(userId),
  });
});

// Search inside one Gospel collection. Previews come back as short-lived links (played only when the member taps).
router.get("/search", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return res.status(401).json({ error: "Sign in required." });
  if (!catalogueEnabled()) return res.status(503).json({ error: "Gospel music is not available yet.", enabled: false });
  const page = Math.min(20, Math.max(1, Number(req.query.page) || 1));
  try {
    const r = await searchCatalogue(userId, String(req.query.collection ?? "gospel"), String(req.query.q ?? ""), page);
    if (!r.cached) void logUsage("search", userId, { credits: page === 1 ? 2 : 1, detail: { collection: r.collection, q: String(req.query.q ?? "").slice(0, 100) || null, page } });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(r);
  } catch (e: any) {
    if (e instanceof MusicLimitError) return res.status(429).json({ error: e.message });
    void logUsage("error", userId, { detail: { op: "search", status: e.status ?? null } });
    return res.status(502).json({ error: "Music couldn't load right now. Please try again." });
  }
});

// A fresh preview link when the one from the search has expired (one track lookup = 1 credit). Not stored.
router.get("/preview/:trackId", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return res.status(401).json({ error: "Sign in required." });
  if (!catalogueEnabled()) return res.status(503).json({ error: "Gospel music is not available yet." });
  const id = String(req.params.trackId);
  if (!/^\d{1,12}$/.test(id) || (await blockedIds([id])).size) return res.status(404).json({ error: "This song can't be used." });
  try {
    const p = await provider.getPreview(id);
    if (!p) return res.status(404).json({ error: "No preview for this song." });
    void logUsage("track_detail", userId, { credits: 1, detail: { providerTrackId: id, for: "preview" } });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ url: p.url, expiresInSeconds: p.expiresInSeconds });
  } catch (e: any) {
    void logUsage("error", userId, { detail: { op: "preview", status: e.status ?? null } });
    return res.status(502).json({ error: "The preview couldn't load right now." });
  }
});

// ── Admin: provider, catalogue review ─────────────────────────────────────────────────────────────────────────
router.get("/admin/status", ...musicAdmin, async (_req, res) => {
  const configured = provider.configured();
  const health = await provider.health();
  let credits: unknown = null;
  if (configured) { try { credits = await provider.credits(); } catch (e: any) { credits = { error: e.message }; } }
  const { data: row, error } = await db.from("p2p_music_providers").select("*").eq("key", provider.key).maybeSingle();
  return res.json({
    paused: !MUSIC_FEATURE_AVAILABLE,
    provider: provider.name, configured, reachable: health.ok, credits,
    switches: { MUSIC_ENABLED: process.env.MUSIC_ENABLED === "true" },
    record: tablesMissing(error) ? null : row, migration275: !tablesMissing(error),
  });
});

// Admin-only provider search, for review. Each result is added as 'pending' (never visible to members until approved).
router.post("/admin/catalogue/search", ...musicAdmin, musicWritesAllowed, async (req, res) => {
  if (!provider.configured()) return res.status(503).json({ error: "The Rights Foundry is not connected (no API token on the server)." });
  const { text, genre, mood, theme, artist, page, limit } = req.body ?? {};
  try {
    const r = await provider.search({ text, genre, mood, theme, artist, page, limit });
    void logUsage("search", (req as any).adminUserId ?? null, { detail: { admin: true, text: text ?? null, genre: genre ?? null } });
    const rows = r.tracks.map((t) => ({ provider: provider.key, provider_track_id: t.providerTrackId, title: t.title, artist: t.artist, album: t.album, duration_seconds: t.durationSeconds, metadata: t.metadata }));
    if (rows.length) {
      const { error } = await db.from("p2p_music_tracks").upsert(rows, { onConflict: "provider,provider_track_id", ignoreDuplicates: true });
      if (tablesMissing(error)) return res.json({ tracks: r.tracks, saved: false, note: "Migration 275 is not applied, so results were not kept for review." });
    }
    return res.json({ tracks: r.tracks, saved: true });
  } catch (e: any) {
    return res.status(e.status === 403 ? 403 : 502).json({ error: e.message });
  }
});

router.get("/admin/tracks", ...musicAdmin, async (req, res) => {
  const status = String(req.query.status ?? "pending");
  const { data, error } = await db.from("p2p_music_tracks").select("*").eq("review_status", status).order("created_at", { ascending: false }).limit(200);
  if (tablesMissing(error)) return res.status(503).json({ error: "Migration 275 is not applied yet." });
  if (error) return res.status(500).json({ error: "Could not load tracks." });
  return res.json({ tracks: data ?? [] });
});

// Approve / reject / restrict / remove — every decision is logged with who and why. A track whose metadata only
// "sounds" Christian is not approved automatically: an admin decides, with a note.
router.post("/admin/tracks/:id/review", ...musicAdmin, musicWritesAllowed, async (req, res) => {
  const { status, note, categories, language } = req.body ?? {};
  if (!["approved", "rejected", "restricted", "removed", "pending"].includes(status)) return res.status(400).json({ error: "Unknown status." });
  if (status === "approved" && !(typeof note === "string" && note.trim().length >= 5)) return res.status(400).json({ error: "Write a short review note before approving." });
  const actor = (req as any).adminUserId ?? null;
  const { data: before, error: e1 } = await db.from("p2p_music_tracks").select("review_status").eq("id", req.params.id).maybeSingle();
  if (tablesMissing(e1)) return res.status(503).json({ error: "Migration 275 is not applied yet." });
  if (!before) return res.status(404).json({ error: "Track not found." });
  const updates: Record<string, unknown> = { review_status: status, review_note: note ?? null, reviewed_by: actor, reviewed_at: new Date().toISOString() };
  if (Array.isArray(categories)) updates.p2p_categories = categories.map(String).slice(0, 12);
  if (typeof language === "string") updates.language = language.slice(0, 12);
  const { error } = await db.from("p2p_music_tracks").update(updates).eq("id", req.params.id);
  if (error) return res.status(500).json({ error: "Could not save the review." });
  await db.from("p2p_music_review_log").insert({ track_id: req.params.id, from_status: before.review_status, to_status: status, note: note ?? null, actor_id: actor });
  return res.json({ ok: true });
});

// Remove a song straight from the picker (super_admin / admin_content). It disappears from search for everyone and
// can't be added to new posts; posts already published keep it. Undo: POST /admin/tracks/:id/review {status:"pending"}.
router.post("/admin/remove-song", ...musicAdmin, musicWritesAllowed, async (req, res) => {
  const id = String(req.body?.trackId ?? "");
  if (!/^\d{1,12}$/.test(id)) return res.status(400).json({ error: "Unknown song." });
  const actor = (req as any).adminUserId ?? null;
  try {
    const track = seenTrack(id) ?? (await provider.getTrack(id));
    if (!track) return res.status(404).json({ error: "Song not found." });
    const rowId = await recordTrack(track);
    if (!rowId) return res.status(500).json({ error: "Could not record the song." });
    const { data: before } = await db.from("p2p_music_tracks").select("review_status").eq("id", rowId).maybeSingle();
    const note = typeof req.body?.note === "string" && req.body.note.trim() ? req.body.note.trim().slice(0, 300) : "Removed from the picker";
    await db.from("p2p_music_tracks").update({ review_status: "removed", review_note: note, reviewed_by: actor, reviewed_at: new Date().toISOString() }).eq("id", rowId);
    await db.from("p2p_music_review_log").insert({ track_id: rowId, from_status: before?.review_status ?? null, to_status: "removed", note, actor_id: actor });
    return res.json({ ok: true });
  } catch (e: any) {
    return res.status(502).json({ error: e.message || "Could not remove the song." });
  }
});

// Licensed sync is not a route: it happens inside publishing a Reel with music (lib/music/mixer.ts).

export default router;
