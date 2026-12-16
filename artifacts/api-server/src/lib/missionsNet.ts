import { supabaseServiceRole as db } from "./supabase";
import { MUSIC_FEATURE_AVAILABLE } from "./music/catalogue";
import { officialProfileId, officialTeamRole } from "./missionsOfficial";

// Shared rules for the Missions network (migrations 274 + 277). Every permission is decided HERE, on the server.
//   Account roles: 'owner' = the account creator (individual profile owner, or the creator of a church/organisation
//   profile) — ownership actions only; 'admin' = Account Administrator (publishes and manages content under the
//   account's name with their OWN login); 'editor' (reserved). Invited / revoked people have no rights.
//   Project roles: owner / admin / contributor (+ can_publish) / viewer. Managers of the project's account act as admin.

export const UUID = /^[0-9a-f-]{36}$/i;
export type AccountRole = "owner" | "admin" | "editor";
export type ProjectRole = "owner" | "admin" | "contributor" | "viewer";

/** Tables/columns from 274/277 not there yet → the network answers "not ready" instead of failing. */
export const notReady = (e: any) => !!e && (e.code === "42P01" || e.code === "42703" || e.code === "PGRST204" || e.code === "PGRST205" || /does not exist|Could not find the (table|column)/i.test(e.message ?? ""));

export async function accountRole(userId: string, profileId: string): Promise<AccountRole | null> {
  if (!UUID.test(profileId)) return null;
  // "*" (not a column list) so this keeps working before migration 283 adds is_official.
  const { data: p } = await db.from("p2p_mission_profiles").select("*").eq("id", profileId).maybeSingle();
  if (!p || p.archived_at) return null;
  if (p.kind === "individual" && p.owner_user_id === userId) return "owner";
  // The official P2P Global Missions Team: operated by Admin Centre roles (lib/missionsOfficial.ts).
  const official = p.is_official ? await officialTeamRole(userId) : null;
  if (official === "owner") return "owner";
  const { data: m } = await db.from("p2p_mission_profile_managers").select("role,status").eq("profile_id", profileId).eq("user_id", userId).maybeSingle();
  const managed = m && m.status === "active" ? (m.role as AccountRole) : null;
  return managed ?? official;
}

/** Every account the person may act as (their own + accounts they administer). */
export async function myAccounts(userId: string) {
  const { data: own } = await db.from("p2p_mission_profiles").select("id").eq("owner_user_id", userId).is("archived_at", null);
  const { data: managed } = await db.from("p2p_mission_profile_managers").select("profile_id,role").eq("user_id", userId).eq("status", "active");
  const roles = new Map<string, AccountRole>();
  for (const p of own ?? []) roles.set(p.id, "owner");
  for (const m of managed ?? []) if (!roles.has(m.profile_id) || m.role === "owner") roles.set(m.profile_id, m.role as AccountRole);
  // The official team appears among the accounts of the admins who operate it.
  const officialId = await officialProfileId();
  if (officialId && !roles.has(officialId)) { const r = await officialTeamRole(userId); if (r) roles.set(officialId, r); }
  return roles;
}

export async function projectRole(userId: string, project: { id: string; profile_id: string }): Promise<ProjectRole | null> {
  const acct = await accountRole(userId, project.profile_id);
  if (acct === "owner") return "owner";
  if (acct === "admin") return "admin";
  const { data: m } = await db.from("p2p_mission_project_members").select("role,status").eq("project_id", project.id).eq("user_id", userId).maybeSingle();
  return m && m.status === "active" ? (m.role as ProjectRole) : null;
}
export async function canPublishInProject(userId: string, project: { id: string; profile_id: string }, asProfileId: string) {
  if (project.profile_id === asProfileId && (await accountRole(userId, asProfileId))) return true;
  const r = await projectRole(userId, project);
  if (r === "owner" || r === "admin") return true;
  if (r !== "contributor") return false;
  const { data: m } = await db.from("p2p_mission_project_members").select("can_publish").eq("project_id", project.id).eq("user_id", userId).maybeSingle();
  return !!m?.can_publish;
}

/** May this person see this post? Drafts/archived: only people who manage the account. */
export async function canViewPost(userId: string, post: { id: string; profile_id: string; project_id: string | null; status: string; visibility: string }) {
  const manages = !!(await accountRole(userId, post.profile_id));
  if (post.status === "removed") return false;
  if (post.status !== "published") return manages;
  if (manages || post.visibility === "public") return true;
  if (post.visibility === "followers") {
    const { data } = await db.from("p2p_mission_follows").select("profile_id").eq("follower_id", userId).eq("profile_id", post.profile_id).maybeSingle();
    return !!data;
  }
  if (post.visibility === "project" && post.project_id) {
    const { data } = await db.from("p2p_mission_projects").select("id,profile_id").eq("id", post.project_id).maybeSingle();
    return !!data && !!(await projectRole(userId, data));
  }
  return false;
}

export async function canViewProject(userId: string, p: { id: string; profile_id: string; visibility: string }) {
  if (p.visibility !== "private") return true;
  return !!(await projectRole(userId, p));
}

export async function logActivity(profileId: string, actorId: string | null, action: string, extra: { postId?: string | null; projectId?: string | null; subjectUserId?: string | null; detail?: Record<string, unknown> } = {}) {
  try {
    await db.from("p2p_mission_profile_activity").insert({ profile_id: profileId, actor_id: actorId, action, post_id: extra.postId ?? null,
      project_id: extra.projectId ?? null, subject_user_id: extra.subjectUserId ?? null, detail: extra.detail ?? null });
  } catch { /* history is best-effort; never blocks the action */ }
}

export async function journey(projectId: string, actorId: string | null, kind: string, fields: { title?: string | null; body?: string | null; postId?: string | null; occurredAt?: string | null } = {}) {
  try {
    await db.from("p2p_mission_project_events").insert({ project_id: projectId, actor_id: actorId, kind, title: fields.title ?? null, body: fields.body ?? null,
      post_id: fields.postId ?? null, ...(fields.occurredAt ? { occurred_at: fields.occurredAt } : {}) });
  } catch { /* best-effort */ }
}

export async function notify(userIds: (string | null | undefined)[], title: string, message: string, type: string, data: Record<string, unknown>) {
  const rows = [...new Set(userIds.filter((x): x is string => !!x))].map((user_id) => ({ user_id, title, message, notification_type: type, data }));
  if (rows.length) { try { await db.from("p2p_notifications").insert(rows); } catch { /* notifications never block */ } }
}

/** People who may decide for an account (owner + active administrators). */
export async function accountDeciders(profileId: string): Promise<string[]> {
  const { data: p } = await db.from("p2p_mission_profiles").select("owner_user_id").eq("id", profileId).maybeSingle();
  const { data: m } = await db.from("p2p_mission_profile_managers").select("user_id,role,status").eq("profile_id", profileId).eq("status", "active").in("role", ["owner", "admin"]);
  return [...new Set([p?.owner_user_id, ...(m ?? []).map((x) => x.user_id)].filter((x): x is string => !!x))];
}
export async function accountOwners(profileId: string): Promise<string[]> {
  const { data: p } = await db.from("p2p_mission_profiles").select("owner_user_id").eq("id", profileId).maybeSingle();
  const { data: m } = await db.from("p2p_mission_profile_managers").select("user_id").eq("profile_id", profileId).eq("status", "active").eq("role", "owner");
  return [...new Set([p?.owner_user_id, ...(m ?? []).map((x) => x.user_id)].filter((x): x is string => !!x))];
}

/** Short-lived links for private 'mission-media' files (never stored). */
export async function signPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const uniq = [...new Set(paths.filter(Boolean))];
  if (!uniq.length) return out;
  const { data } = await db.storage.from("mission-media").createSignedUrls(uniq, 3600);
  for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
  return out;
}

export function publicProfile(p: any, logos: Map<string, string>) {
  return {
    id: p.id, kind: p.kind, name: p.name, description: p.description ?? null, focus: p.focus ?? [], countryCode: p.country_code ?? null,
    region: p.region ?? null, website: p.website ?? null, verification: p.verification_status,
    verified: p.verification_status === "verified", logoUrl: p.logo_path ? logos.get(p.logo_path) ?? null : null,
    churchLinked: !!p.church_id, allowCollabInvites: p.allow_collab_invites !== false,
    // Mission Spotlights (281) — absent before the migration, so always optional for the app.
    isSpotlight: !!p.is_spotlight, curated: p.management === "p2p_curated",
    // The official P2P Global Missions Team (283) — absent before the migration.
    official: !!p.is_official,
  };
}

/** Posts → what the app shows: media links, account, accepted collaborators, likes/comments, saved, may manage. */
export async function hydratePosts(userId: string, posts: any[]) {
  if (!posts.length) return [];
  const ids = posts.map((p) => p.id);
  const [media, collabs, likes, comments, saves] = await Promise.all([
    db.from("p2p_mission_post_media").select("*").in("post_id", ids).order("position"),
    db.from("p2p_mission_post_collaborators").select("post_id,profile_id,status").in("post_id", ids),
    db.from("p2p_mission_likes").select("post_id,user_id").in("post_id", ids),
    db.from("p2p_mission_comments").select("post_id").in("post_id", ids).is("removed_at", null),
    db.from("p2p_mission_post_saves").select("post_id").eq("user_id", userId).in("post_id", ids),
  ]);
  const profileIds = [...new Set([...posts.map((p) => p.profile_id), ...(collabs.data ?? []).map((c) => c.profile_id)])];
  const projectIds = [...new Set(posts.map((p) => p.project_id).filter(Boolean))];
  const authorIds = [...new Set(posts.map((p) => p.author_user_id).filter(Boolean))];
  const [profiles, projects, authors, mine] = await Promise.all([
    db.from("p2p_mission_profiles").select("*").in("id", profileIds),
    projectIds.length ? db.from("p2p_mission_projects").select("id,title").in("id", projectIds) : Promise.resolve({ data: [] as any[] }),
    authorIds.length ? db.from("p2p_profiles").select("id,full_name").in("id", authorIds) : Promise.resolve({ data: [] as any[] }),
    myAccounts(userId),
  ]);
  const audioPaths = posts.map((p) => (p.music?.status === "ready" ? p.music.audioPath : null)).filter((x): x is string => typeof x === "string");
  const signed = await signPaths([...audioPaths, ...(media.data ?? []).map((m) => m.storage_path), ...(profiles.data ?? []).map((p) => p.logo_path).filter(Boolean)]);
  const prof = new Map((profiles.data ?? []).map((p) => [p.id, publicProfile(p, signed)]));
  const proj = new Map((projects.data ?? []).map((p: any) => [p.id, p.title]));
  const auth = new Map((authors.data ?? []).map((a: any) => [a.id, a.full_name]));
  return posts.map((p) => {
    const manages = mine.has(p.profile_id);
    const cs = (collabs.data ?? []).filter((c) => c.post_id === p.id && (c.status === "accepted" || (manages && c.status === "invited")));
    const ls = (likes.data ?? []).filter((l) => l.post_id === p.id);
    return {
      id: p.id, kind: p.kind, caption: p.caption, category: p.category, countryCode: p.country_code, placeLabel: p.place_label,
      visibility: p.visibility, status: p.status, commentsEnabled: p.comments_enabled, createdAt: p.created_at, publishedAt: p.published_at,
      account: prof.get(p.profile_id) ?? null,
      // Who actually pressed publish — shown to people who manage the account (activity), not as public credit.
      publishedBy: manages ? auth.get(p.author_user_id) ?? null : null,
      project: p.project_id ? { id: p.project_id, title: proj.get(p.project_id) ?? null } : null,
      collaborators: cs.map((c) => ({ ...(prof.get(c.profile_id) ?? { id: c.profile_id, name: "Account" }), status: c.status })),
      media: (media.data ?? []).filter((m) => m.post_id === p.id).map((m) => ({ id: m.id, type: m.media_type, url: signed.get(m.storage_path) ?? null,
        width: m.width, height: m.height, durationSeconds: m.duration_seconds,
        trimStart: m.trim_start_seconds ?? null, trimEnd: m.trim_end_seconds ?? null })),
      likeCount: ls.length, iLike: ls.some((l) => l.user_id === userId),
      commentCount: (comments.data ?? []).filter((c) => c.post_id === p.id).length,
      saved: (saves.data ?? []).some((s) => s.post_id === p.id),
      canManage: manages,
      // Map location (migration 279): only the PUBLIC point; the chosen point (geo_lat/lng) never leaves the server.
      location: typeof p.public_lat === "number" && typeof p.public_lng === "number" && !p.map_hidden_at
        ? { lat: p.public_lat, lng: p.public_lng, label: p.location_label ?? null, approximate: p.location_visibility !== "exact" }
        : null,
      locationVisibility: manages ? p.location_visibility ?? null : undefined,
      locationLabel: manages ? p.location_label ?? null : undefined,
      // Gospel music (lib/music/mixer.ts): everyone sees the song once it is in the video; the account's managers
      // also see "adding…" / "couldn't be added".
      music: p.music && (p.music.status === "ready" || (manages && MUSIC_FEATURE_AVAILABLE))
        ? { title: p.music.title ?? null, artist: p.music.artist ?? null, status: p.music.status ?? null,
            // Photo posts: the one-minute song clip the app plays while the post is on screen.
            audioUrl: p.music.status === "ready" && p.music.audioPath ? signed.get(p.music.audioPath) ?? null : null,
            hasExport: manages ? !!p.music.exportPath : undefined }
        : null,
    };
  });
}

/**
 * "Turn on post notifications" (migration 278, owner 2026-12-14): tell followers who asked to be notified that an
 * account posted. Only for posts everyone or followers may see; never the people who manage the account. A post
 * with music is announced when the song is in the video (lib/music/mixer.ts), so nobody opens it half-finished.
 * Sent once per post (activity log is the record). Before 278 is applied the column is missing → silently nothing.
 */
export async function notifyNewPost(postId: string) {
  try {
    const { data: p } = await db.from("p2p_mission_posts").select("id,profile_id,kind,caption,visibility,status").eq("id", postId).maybeSingle();
    if (!p || p.status !== "published" || !["public", "followers"].includes(p.visibility)) return;
    const { data: already } = await db.from("p2p_mission_profile_activity").select("id").eq("profile_id", p.profile_id).eq("action", "followers_notified").eq("post_id", postId).limit(1);
    if (already?.length) return;
    const { data: fans, error } = await db.from("p2p_mission_follows").select("follower_id").eq("profile_id", p.profile_id).eq("notify_posts", true);
    if (error || !fans?.length) return;
    const managers = new Set(await accountDeciders(p.profile_id));
    const to = fans.map((f) => f.follower_id).filter((u) => !managers.has(u));
    if (!to.length) return;
    const { data: prof } = await db.from("p2p_mission_profiles").select("name").eq("id", p.profile_id).maybeSingle();
    const what = p.kind === "reel" ? "a new Reel" : p.kind === "photo" ? "new photos" : "an update";
    const snippet = (p.caption ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
    await notify(to, `${prof?.name ?? "A mission"} shared ${what}`, snippet || "Tap to see it.", "mission_new_post", { postId: p.id, profileId: p.profile_id });
    await db.from("p2p_mission_profile_activity").insert({ profile_id: p.profile_id, actor_id: null, action: "followers_notified", post_id: p.id, detail: { count: to.length } });
  } catch { /* notifications never block publishing */ }
}
