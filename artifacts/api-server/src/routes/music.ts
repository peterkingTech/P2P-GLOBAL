import { Router } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import { rightsFoundry } from "../lib/music/rightsFoundry";
import type { MusicProvider } from "../lib/music/provider";

// P2P Gospel Music API (owner brief 2026-12-12, parts 10–14). Mounted at /music. OFF by default.
//
// Switches (environment, names only — never values in code; changing them needs the owner's approval):
//   MUSIC_ENABLED=true          members may search/preview APPROVED tracks (needs migration 275 + approved tracks)
//   MUSIC_SYNC_ENABLED=true     licensed sync on publish (also needs the use confirmed in p2p_music_providers)
//   RIGHTS_FOUNDRY_API_TOKEN    provider token (server only)
// Today: no token, no switches → members get {enabled:false}; admin catalogue tools say "not connected".
//
// Rules enforced HERE, not in the app:
//   • Members only ever receive tracks whose review_status is 'approved' in P2P's own table — a track id that is not
//     approved is refused even if someone edits the request. Unknown = no.
//   • Catalogue search against the provider is ADMIN-ONLY (super_admin / admin_content — never Peer Guides or
//     organisation members), for review; results land as 'pending' and stay invisible until approved.
//   • No licence is requested when someone opens the picker or plays a preview — only when a post is published with
//     music, and only if the use is confirmed (p2p_music_providers.permitted_uses) and MUSIC_SYNC_ENABLED is on.
//   • Signed URLs are passed through, never stored; audio is never downloaded or kept by P2P.

const router = Router();
const PROVIDERS: Record<string, MusicProvider> = { rights_foundry: rightsFoundry };
const provider = PROVIDERS.rights_foundry;
const musicEnabled = () => process.env.MUSIC_ENABLED === "true";
const syncEnabled = () => process.env.MUSIC_SYNC_ENABLED === "true";
const musicAdmin = [requireAdmin, requireRole("super_admin", "admin_content")] as const;

const tablesMissing = (e: any) => !!e && (e.code === "42P01" || /relation .* does not exist|Could not find the table/i.test(e.message ?? ""));

async function logUsage(kind: string, userId: string | null, extra: Record<string, unknown> = {}) {
  try { await db.from("p2p_music_usage_events").insert({ provider: provider.key, kind, user_id: userId, ...extra }); } catch { /* usage log is best-effort */ }
}

// ── Members ───────────────────────────────────────────────────────────────────────────────────────────────────
router.get("/status", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return res.status(401).json({ error: "Sign in required." });
  return res.json({ enabled: musicEnabled() && provider.configured(), syncEnabled: musicEnabled() && syncEnabled() });
});

// Approved Gospel catalogue only (P2P's table), searchable by title / artist / P2P category.
router.get("/tracks", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return res.status(401).json({ error: "Sign in required." });
  if (!musicEnabled()) return res.status(503).json({ error: "Gospel music is not available yet.", enabled: false });
  const q = String(req.query.q ?? "").trim().slice(0, 100);
  const category = String(req.query.category ?? "").trim();
  let query = db.from("p2p_music_tracks").select("id,title,artist,album,duration_seconds,p2p_categories,language")
    .eq("review_status", "approved").order("title").limit(50);
  if (q) query = query.or(`title.ilike.%${q.replace(/[%,()]/g, " ")}%,artist.ilike.%${q.replace(/[%,()]/g, " ")}%`);
  if (category) query = query.contains("p2p_categories", [category]);
  const { data, error } = await query;
  if (tablesMissing(error)) return res.status(503).json({ error: "Gospel music is not available yet.", enabled: false });
  if (error) return res.status(500).json({ error: "Could not load music." });
  void logUsage("search", userId);
  return res.json({ tracks: data ?? [] });
});

// A preview the member asked for (tap to play) — approved tracks only; the signed link is not stored.
router.get("/tracks/:id/preview", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return res.status(401).json({ error: "Sign in required." });
  if (!musicEnabled() || !provider.configured()) return res.status(503).json({ error: "Gospel music is not available yet." });
  const { data: t, error } = await db.from("p2p_music_tracks").select("id,provider,provider_track_id,review_status").eq("id", req.params.id).maybeSingle();
  if (error || !t || t.review_status !== "approved") return res.status(404).json({ error: "This track can't be used." });
  try {
    const p = await provider.getPreview(t.provider_track_id);
    if (!p) return res.status(404).json({ error: "No preview for this track." });
    void logUsage("preview", userId, { track_id: t.id });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ url: p.url, expiresInSeconds: p.expiresInSeconds });
  } catch (e: any) {
    void logUsage("error", userId, { track_id: t.id, detail: { op: "preview", status: e.status ?? null } });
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
    provider: provider.name, configured, reachable: health.ok, credits,
    switches: { MUSIC_ENABLED: musicEnabled(), MUSIC_SYNC_ENABLED: syncEnabled() },
    record: tablesMissing(error) ? null : row, migration275: !tablesMissing(error),
  });
});

// Admin-only provider search, for review. Each result is added as 'pending' (never visible to members until approved).
router.post("/admin/catalogue/search", ...musicAdmin, async (req, res) => {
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
router.post("/admin/tracks/:id/review", ...musicAdmin, async (req, res) => {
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

// Licensed sync is deliberately NOT exposed as a route yet. It belongs inside "publish a mission post with music"
// (Missions network, migration 274) and will only run when: the track is approved, MUSIC_SYNC_ENABLED is on, and the
// needed use (personal_sync / commercial_sync for church, ministry or organisation accounts) is listed in
// p2p_music_providers.permitted_uses — confirmed in writing by the provider. See docs/music/rights-foundry-phase-a.md.

export default router;
