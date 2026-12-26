// Voice messages are private to the chat (migration 287): each bubble plays
// through a short-lived signed link that only members of that conversation
// can get. Messages store the original storage link; this turns it into a
// signed one. Links last an hour and are reused for 50 minutes.
import type { SupabaseClient } from "@supabase/supabase-js";

const MARK = "/storage/v1/object/public/voice-messages/";
const SIGN_SECONDS = 60 * 60;
const REUSE_MS = 50 * 60 * 1000;
const cache = new Map<string, { url: string; at: number }>();

export function voicePath(mediaUrl: string): string | null {
  const i = mediaUrl.indexOf(MARK);
  if (i < 0) return null;
  const path = decodeURIComponent(mediaUrl.slice(i + MARK.length).split("?")[0]);
  return path && !path.includes("..") ? path : null;
}

export async function signedVoiceUrl(supabase: SupabaseClient, mediaUrl: string): Promise<string> {
  const path = voicePath(mediaUrl);
  if (!path) return mediaUrl;
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < REUSE_MS) return hit.url;
  const { data, error } = await supabase.storage.from("voice-messages").createSignedUrl(path, SIGN_SECONDS);
  if (error || !data?.signedUrl) return mediaUrl; // old public link still works until the storage is locked
  cache.set(path, { url: data.signedUrl, at: Date.now() });
  return data.signedUrl;
}
