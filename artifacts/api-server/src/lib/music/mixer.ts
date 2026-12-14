import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { supabaseServiceRole as db } from "../supabase";
import { logger } from "../logger";
import { notifyNewPost } from "../missionsNet";
import { provider, musicEnabled } from "./catalogue";

// Adds a member's chosen Gospel song to their post ONCE, when it is published (owner 2026-12-14, "just like Instagram").
//
//   Reel:  licensed sync (standard, in-app) → ffmpeg mixes the song (from the chosen start, at the chosen volume) with
//          the video's own sound (muted by default) and copies the picture untouched → one MP4 next to the original
//          in the member's private mission-media folder; the post now plays it.
//   Photos: licensed sync → ffmpeg cuts one minute of the song from the chosen start (with a short fade) → one M4A next
//          to the photos; the app plays it while the post is on screen (music.audioPath).
// The WAV master is read straight from its signed link and never saved. Viewers cost nothing (no provider call).
// The original video stays where it was (music.originalPath), so the song can be taken off again.
// Failures retry 3 times, then the post keeps its own sound. Followers who turned on post notifications are told
// when the song is in (or when it finally couldn't be added), not before.
//
// Export (owner 2026-12-14, "sharing the video file itself outside P2P"): the account's owner/administrators can save
// the video file. With music, that use needs The Rights Foundry's Export Sync — made once per post and kept
// (music.exportPath); without music the member's own video is handed back as it is.
//
// State lives in p2p_mission_posts.music (jsonb, migration 274) — no new table:
//   { trackId, providerTrackId, title, artist, startSeconds, status: draft|queued|processing|ready|failed, attempts,
//     error, licenceId, originalPath, mixedPath, audioPath, exportPath, exportLicenceId, processingAt, readyAt }
// Needs ffmpeg + ffprobe on the server (Dockerfile installs them; FFMPEG_PATH / FFPROBE_PATH override).

const FFMPEG = () => process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = () => process.env.FFPROBE_PATH || "ffprobe";
const MAX_ATTEMPTS = 3;
const STUCK_MS = 15 * 60 * 1000;
const PHOTO_CLIP_SECONDS = 60;

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; if (out.length > 1e6) out = out.slice(-1e6); });
    p.stderr.on("data", (d) => { err += d; if (err.length > 2e5) err = err.slice(-2e5); });
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, out, err: String(e) }); });
    p.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? -1, out, err }); });
  });
}

async function probe(url: string): Promise<{ hasAudio: boolean; duration: number | null }> {
  const r = await run(FFPROBE(), ["-v", "error", "-show_entries", "stream=codec_type:format=duration", "-of", "json", url], 60_000);
  if (r.code !== 0) throw new Error(`Could not read the video (${r.err.slice(-200)})`);
  const j = JSON.parse(r.out || "{}");
  const d = Number(j?.format?.duration);
  return { hasAudio: (j?.streams ?? []).some((s: any) => s.codec_type === "audio"), duration: Number.isFinite(d) ? d : null };
}

const clamp01 = (n: unknown, d: number) => { const v = Number(n); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d; };

/** Reel: song + the video's own sound → MP4 (picture copied untouched). Returns the temp file. */
async function mixVideo(dir: string, videoUrl: string, wavUrl: string, o: { start: number; delayMs: number; ov: number; mv: number }) {
  const info = await probe(videoUrl);
  const out = join(dir, "out.mp4");
  const music = `[1:a]volume=${o.mv.toFixed(2)},adelay=${o.delayMs}|${o.delayMs}`;
  const filter = info.hasAudio && o.ov > 0
    ? `[0:a]volume=${o.ov.toFixed(2)}[a0];${music}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`
    : `${music}[a]`;
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", videoUrl, "-ss", String(o.start), "-i", wavUrl,
    "-filter_complex", filter, "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ac", "2",
    ...(info.duration ? ["-t", info.duration.toFixed(3)] : ["-shortest"]), "-movflags", "+faststart", out];
  const r = await run(FFMPEG(), args, 10 * 60_000);
  if (r.code !== 0) throw new Error(`Mixing failed (${r.err.slice(-300)})`);
  return out;
}

/** Photos: one minute of the song from the chosen start, faded out → M4A. */
async function cutClip(dir: string, wavUrl: string, o: { start: number; mv: number; trackSeconds: number | null }) {
  const out = join(dir, "clip.mp4");
  const len = Math.max(5, Math.min(PHOTO_CLIP_SECONDS, o.trackSeconds ? o.trackSeconds - o.start : PHOTO_CLIP_SECONDS));
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(o.start), "-t", len.toFixed(2), "-i", wavUrl,
    "-af", `volume=${o.mv.toFixed(2)},afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, len - 2.5).toFixed(2)}:d=2.5`,
    "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-movflags", "+faststart", out];
  const r = await run(FFMPEG(), args, 5 * 60_000);
  if (r.code !== 0) throw new Error(`Preparing the song failed (${r.err.slice(-300)})`);
  return out;
}

async function setMusic(postId: string, music: Record<string, unknown>) {
  await db.from("p2p_mission_posts").update({ music }).eq("id", postId);
}

function accountTypeFor(kind: string | null | undefined) {
  return kind === "individual" ? "personal" : kind === "church" ? "church" : kind === "organisation" ? "organisation" : "ministry";
}

async function license(post: { id: string; profile_id: string; author_user_id: string }, m: Record<string, any>, actor: string, exportUse: boolean) {
  const { data: prof } = await db.from("p2p_mission_profiles").select("kind").eq("id", post.profile_id).maybeSingle();
  const accountType = accountTypeFor(prof?.kind);
  const sync = await provider.requestSync(String(m.providerTrackId), { externalExport: exportUse });
  if (!sync.downloadUrl) throw new Error("The music service did not return the song.");
  const { data: lic } = await db.from("p2p_music_licences").insert({
    provider: provider.key, track_id: m.trackId, post_id: post.id, licensed_user_id: actor, account_type: accountType,
    licence_type: exportUse ? "export_sync" : accountType === "personal" ? "personal_sync" : "commercial_sync",
    provider_reference: sync.providerReference, credits_charged: sync.creditsCharged, status: "granted",
  }).select("id").single();
  await db.from("p2p_music_usage_events").insert({ provider: provider.key, kind: exportUse ? "export_sync" : "sync", user_id: actor, track_id: m.trackId, credits: sync.creditsCharged, detail: { postId: post.id, reissued: (sync.raw as any)?.reissued ?? null } });
  return { url: sync.downloadUrl, licenceId: lic?.id ?? null, credits: Number(sync.creditsCharged) || 0 };
}

async function upload(path: string, file: string, contentType: string) {
  const up = await db.storage.from("mission-media").upload(path, await readFile(file), { contentType, upsert: false });
  if (up.error) throw new Error(`Upload failed (${up.error.message})`);
}

async function processPost(postId: string) {
  // Claim: only a queued post, and only once (safe with several server instances).
  const { data: post } = await db.from("p2p_mission_posts").select("id,kind,profile_id,author_user_id,status,music,original_audio_volume,music_volume").eq("id", postId).maybeSingle();
  const m = (post?.music ?? null) as Record<string, any> | null;
  if (!post || !m || m.status !== "queued" || post.status !== "published") return;
  const claimed = await db.from("p2p_mission_posts").update({ music: { ...m, status: "processing", processingAt: new Date().toISOString() } })
    .eq("id", postId).eq("music->>status", "queued").select("id");
  if (!claimed.data?.length) return;

  let dir: string | null = null;
  try {
    const start = Math.max(0, Number(m.startSeconds) || 0);
    const mv = clamp01(post.music_volume, 0.8);
    dir = await mkdtemp(join(tmpdir(), "p2p-music-"));
    if (post.kind === "reel") {
      const { data: media } = await db.from("p2p_mission_post_media").select("id,storage_path,trim_start_seconds").eq("post_id", postId).eq("media_type", "video").order("position").limit(1).maybeSingle();
      if (!media) throw new Error("The post has no video.");
      const originalPath: string = m.originalPath || media.storage_path;
      const lic = await license(post, m, post.author_user_id, false);
      const { data: signed } = await db.storage.from("mission-media").createSignedUrl(originalPath, 1800);
      if (!signed?.signedUrl) throw new Error("Could not open the video.");
      const out = await mixVideo(dir, signed.signedUrl, lic.url, { start, mv, ov: clamp01(post.original_audio_volume, 0), delayMs: Math.round(Math.max(0, Number(media.trim_start_seconds) || 0) * 1000) });
      const mixedPath = `${post.author_user_id}/posts/music-${postId}-${Date.now()}.mp4`;
      await upload(mixedPath, out, "video/mp4");
      await db.from("p2p_mission_post_media").update({ storage_path: mixedPath }).eq("id", media.id);
      await setMusic(postId, { ...m, status: "ready", error: null, licenceId: lic.licenceId, originalPath, mixedPath, readyAt: new Date().toISOString() });
    } else {
      const lic = await license(post, m, post.author_user_id, false);
      const { data: tr } = await db.from("p2p_music_tracks").select("duration_seconds").eq("id", m.trackId).maybeSingle();
      const out = await cutClip(dir, lic.url, { start, mv, trackSeconds: tr?.duration_seconds ?? null });
      // Saved as an audio-only MP4: the private mission-media bucket accepts video/mp4 (not audio/mp4), and every
      // player (phones and browsers) plays an MP4 that has only sound.
      const audioPath = `${post.author_user_id}/posts/music-${postId}-${Date.now()}.mp4`;
      await upload(audioPath, out, "video/mp4");
      await setMusic(postId, { ...m, status: "ready", error: null, licenceId: lic.licenceId, audioPath, readyAt: new Date().toISOString() });
    }
    logger.info({ postId }, "music added to mission post");
    void notifyNewPost(postId);
  } catch (e: any) {
    const attempts = (Number(m.attempts) || 0) + 1;
    const final = attempts >= MAX_ATTEMPTS;
    await setMusic(postId, { ...m, status: final ? "failed" : "queued", attempts, error: String(e?.message ?? e).slice(0, 300) });
    await db.from("p2p_music_usage_events").insert({ provider: provider.key, kind: "error", user_id: post.author_user_id, track_id: m.trackId ?? null, detail: { op: "mix", postId, attempts, error: String(e?.message ?? e).slice(0, 300) } });
    logger.warn({ postId, attempts, err: String(e?.message ?? e).slice(0, 300) }, "music mix failed");
    if (final) void notifyNewPost(postId); // published with its own sound
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

let running = false;
/** Work through queued posts one at a time (one sync at a time also avoids paying twice for the same song). */
export async function runMusicQueue() {
  if (running || !musicEnabled()) return;
  running = true;
  try {
    // Re-queue anything left "processing" by a restart.
    const { data: stuck } = await db.from("p2p_mission_posts").select("id,music").eq("music->>status", "processing").limit(20);
    for (const s of stuck ?? []) {
      const at = Date.parse((s.music as any)?.processingAt ?? "");
      if (!Number.isFinite(at) || Date.now() - at > STUCK_MS) await setMusic(s.id, { ...(s.music as any), status: "queued" });
    }
    for (let i = 0; i < 10; i++) {
      const { data } = await db.from("p2p_mission_posts").select("id").eq("status", "published").eq("music->>status", "queued").order("published_at").limit(1);
      if (!data?.length) break;
      await processPost(data[0].id);
    }
  } catch (e: any) {
    logger.warn({ err: String(e?.message ?? e) }, "music queue error");
  } finally {
    running = false;
  }
}

/** Start straight away after a publish (the minute sweep catches anything missed). */
export function kickMusicQueue() { setImmediate(() => { void runMusicQueue(); }); }

const exporting = new Set<string>();
/**
 * A download link for the post's video, for saving or sharing outside P2P. Callers check that the person manages the
 * posting account. With music: one Export Sync copy per post, made on first request and kept.
 */
export async function exportPostVideo(postId: string, actor: string): Promise<{ url: string; fileName: string; withMusic: boolean; creditsUsed: number }> {
  const err = (msg: string, status = 400) => Object.assign(new Error(msg), { status });
  const { data: post } = await db.from("p2p_mission_posts").select("id,kind,profile_id,author_user_id,status,music,original_audio_volume,music_volume").eq("id", postId).maybeSingle();
  if (!post || post.status === "removed") throw err("Not found.", 404);
  if (post.kind !== "reel") throw err("Only a Reel has a video file to save.");
  const { data: media } = await db.from("p2p_mission_post_media").select("id,storage_path,trim_start_seconds").eq("post_id", postId).eq("media_type", "video").order("position").limit(1).maybeSingle();
  if (!media) throw err("This post has no video.", 404);
  const m = (post.music ?? null) as Record<string, any> | null;
  const fileName = `p2p-mission-${postId.slice(0, 8)}.mp4`;
  const sign = async (path: string) => {
    const { data } = await db.storage.from("mission-media").createSignedUrl(path, 600, { download: fileName });
    if (!data?.signedUrl) throw err("Could not prepare the file.", 502);
    return data.signedUrl;
  };
  // No song, or the song never made it into the video: the member's own video, as it plays in P2P.
  if (!m || m.status !== "ready") {
    if (m && (m.status === "queued" || m.status === "processing")) throw err("The song is still being added. Try again in a minute.", 409);
    return { url: await sign(m?.originalPath || media.storage_path), fileName, withMusic: false, creditsUsed: 0 };
  }
  if (m.exportPath) return { url: await sign(m.exportPath), fileName, withMusic: true, creditsUsed: 0 };
  if (!musicEnabled()) throw err("Saving videos with music isn't switched on yet.", 503);
  if (exporting.has(postId)) throw err("The file is being prepared. Try again in a minute.", 409);
  exporting.add(postId);
  let dir: string | null = null;
  try {
    const lic = await license(post, m, actor, true);
    const { data: signed } = await db.storage.from("mission-media").createSignedUrl(m.originalPath || media.storage_path, 1800);
    if (!signed?.signedUrl) throw err("Could not open the video.", 502);
    dir = await mkdtemp(join(tmpdir(), "p2p-export-"));
    const out = await mixVideo(dir, signed.signedUrl, lic.url, { start: Math.max(0, Number(m.startSeconds) || 0), mv: clamp01(post.music_volume, 0.8), ov: clamp01(post.original_audio_volume, 0), delayMs: Math.round(Math.max(0, Number(media.trim_start_seconds) || 0) * 1000) });
    const exportPath = `${post.author_user_id}/posts/export-${postId}-${Date.now()}.mp4`;
    await upload(exportPath, out, "video/mp4");
    const { data: fresh } = await db.from("p2p_mission_posts").select("music").eq("id", postId).maybeSingle();
    await setMusic(postId, { ...((fresh?.music as any) ?? m), exportPath, exportLicenceId: lic.licenceId });
    return { url: await sign(exportPath), fileName, withMusic: true, creditsUsed: lic.credits };
  } finally {
    exporting.delete(postId);
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
