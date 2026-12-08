import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? "https://omkqkasniakcnmfcwrvs.supabase.co";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ta3FrYXNuaWFrY25tZmN3cnZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4ODM5MzYsImV4cCI6MjA5ODQ1OTkzNn0.093jpH0sX9gAcCBirXunIL0i1qNm6jzIZm8JqwVnIxM";

// Use the SUPABASE_DB_URL if it's an HTTP URL, else fall back to env vars
const supabaseUrl =
  process.env.SUPABASE_DB_URL?.startsWith("https://")
    ? process.env.SUPABASE_DB_URL
    : SUPABASE_URL;

export const supabase = createClient(supabaseUrl, SUPABASE_ANON_KEY);
/** The project's public base URL (trusted host for storage links, e.g. voice previews). */
export const SUPABASE_PUBLIC_URL: string = supabaseUrl;

// p2p_lesson_progress, p2p_modules, and several other tables' RLS policies
// are scoped to the `authenticated` role only (owner/auth checks via
// auth.uid()) — the anon client above carries no forwarded user session, so
// routes doing real data reads/writes need this instead, matching the
// service-role-for-server-reads pattern already used throughout this
// codebase (curriculum.ts's supabaseRead, calls.ts's supabaseWrite, etc.).
export const supabaseServiceRole = createClient(
  supabaseUrl,
  process.env.SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY
);

// A client that acts AS the signed-in user: requests carry their own verified
// access token, so the database sees auth.uid() = that user and applies their
// grants and RLS. Used for writes whose identity must come from the session,
// never from a parameter (the Publishing Studio functions, migration 188) —
// the service key cannot act as an arbitrary user through these.
export function supabaseAsUser(accessToken: string) {
  return createClient(supabaseUrl, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Study Together C2 introduced this as a scoped exception to the rest of
// this API's "trust the caller-supplied id" pattern (see calls.ts):
// verifies a real Supabase session via its access token rather than
// trusting request.body/params. C7 needs the same real-identity guarantee
// for notification access, so this is promoted here to be shared rather
// than re-duplicated a third time.
//
// Every request is checked with Supabase Auth — nothing is remembered afterwards, so a signed-out or revoked token
// is refused at once (owner 2026-12-08: "remove the extra 1 minute"). The only sharing: requests that arrive with
// the SAME token WHILE its check is still in flight wait for that one check instead of starting another (keyed by
// a hash; the token itself is never stored). Once the check answers, the next request checks again.
const verifyingTokens = new Map<string, Promise<string | null>>();
export async function verifyCaller(req: import("express").Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7);
  const key = createHash("sha256").update(token).digest("base64");
  const pending = verifyingTokens.get(key);
  if (pending) return pending;
  const check = (async () => {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return null;
    return data.user.id;
  })().finally(() => verifyingTokens.delete(key));
  verifyingTokens.set(key, check);
  return check;
}
