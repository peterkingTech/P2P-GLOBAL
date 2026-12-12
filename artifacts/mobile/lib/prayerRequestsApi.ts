import { supabase } from "@/contexts/AuthContext";

// Prayer Requests + Pray Together (owner brief 2026-12-12 "Complete Prayer Tab Redesign", parts 2, 3 and 8).
// ONE request system: the existing Prayer Wall tables. Who can see a request is decided on the server
// (migration 272: p2p_can_see_prayer_post + the read functions below) — never only in this file.
//
//   • Private  — only the person who asked.
//   • Selected — only the chosen peers and/or the chosen groups the asker belongs to.
//   • Global   — the wider P2P community; may be anonymous (the author is then never returned to anyone else).
//
// Until migration 272 is applied, the server functions do not exist yet: this file then falls back to the
// existing table reads (Global and older peer-group requests only) and `requestsV2()` reports false, so the
// form offers Global only. Nothing breaks either way.

export type RequestVisibility = "private" | "selected" | "global" | "peer_group";
export type RequestScope = "global" | "peer" | "mine";

export interface AudienceEntry { kind: "person" | "group"; id: string; name: string; photoUrl?: string | null }

export interface PrayerRequestItem {
  id: string;
  postType: "request" | "testimony";
  title: string | null;
  body: string;
  visibility: RequestVisibility;
  isAnonymous: boolean;
  isMine: boolean;
  authorId: string | null;
  authorName: string;
  authorPhoto: string | null;
  nationCode: string | null;
  createdAt: string;
  updatedAt: string | null;
  progressNote: string | null;
  progressUpdatedAt: string | null;
  /** Only for the person who asked (no counts shown to others — prayer is not a competition). */
  prayingCount: number | null;
  iAmPraying: boolean;
  commentCount: number;
  notifyPraying: boolean | null;
  notifyComments: boolean | null;
  /** Owner only: exactly who can see a Selected request. */
  audience: AudienceEntry[] | null;
  /** Someone in the audience: the groups of theirs it was shared with. */
  sharedGroups: string[] | null;
}

export interface PrayerRequestComment {
  id: string; body: string; createdAt: string; authorId: string | null; authorName: string; isMine: boolean; byRequester: boolean;
}

let v2: boolean | null = null;
const isMissingFunction = (e: any) => !!e && (e.code === "PGRST202" || e.code === "42883" || /Could not find the function/i.test(e.message ?? ""));

/** True once migration 272 is live (Private / Selected peers available). */
export async function requestsV2(): Promise<boolean> {
  if (v2 !== null) return v2;
  const { error } = await supabase.rpc("p2p_prayer_requests_list", { p_scope: "mine", p_post: null, p_limit: 1 });
  v2 = !isMissingFunction(error);
  return v2;
}

function mapRow(r: any): PrayerRequestItem {
  return {
    id: r.id, postType: r.post_type ?? "request", title: r.title ?? null, body: r.body ?? "", visibility: r.visibility,
    isAnonymous: !!r.is_anonymous, isMine: !!r.is_mine, authorId: r.author_id ?? null, authorName: r.author_name ?? "A believer",
    authorPhoto: r.author_photo ?? null, nationCode: r.nation_code ?? null, createdAt: r.created_at, updatedAt: r.updated_at ?? null,
    progressNote: r.progress_note ?? null, progressUpdatedAt: r.progress_updated_at ?? null,
    prayingCount: typeof r.praying_count === "number" ? r.praying_count : null, iAmPraying: !!r.i_am_praying,
    commentCount: r.comment_count ?? 0, notifyPraying: r.notify_praying ?? null, notifyComments: r.notify_comments ?? null,
    audience: Array.isArray(r.audience) ? r.audience : null, sharedGroups: Array.isArray(r.shared_groups) ? r.shared_groups : null,
  };
}

// Before 272: the existing table read (Global + older peer-group posts; the server's row rules already apply).
async function legacyList(scope: RequestScope, myId: string, postId?: string): Promise<PrayerRequestItem[]> {
  let q = supabase.from("p2p_prayer_wall_posts")
    .select("id,user_id,post_type,body,is_anonymous,visibility,status,created_at,nation_code, p2p_profiles ( full_name ), p2p_prayer_wall_reactions ( user_id, reaction_type ), p2p_prayer_wall_comments ( id )")
    .order("created_at", { ascending: false }).limit(200);
  if (postId) q = q.eq("id", postId);
  else if (scope === "mine") q = q.eq("user_id", myId);
  else q = q.eq("visibility", scope === "global" ? "global" : "peer_group");
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((r: any) => {
    const mine = r.user_id === myId;
    const praying = (r.p2p_prayer_wall_reactions ?? []).filter((x: any) => x.reaction_type === "praying");
    return mapRow({
      ...r, is_mine: mine, author_id: r.is_anonymous && !mine ? null : r.user_id,
      author_name: r.is_anonymous ? "Anonymous" : r.p2p_profiles?.full_name || "A believer",
      praying_count: mine ? praying.length : null, i_am_praying: praying.some((x: any) => x.user_id === myId),
      comment_count: (r.p2p_prayer_wall_comments ?? []).length,
    });
  });
}

export async function listPrayerRequests(scope: RequestScope, myId: string): Promise<PrayerRequestItem[]> {
  if (await requestsV2()) {
    const { data, error } = await supabase.rpc("p2p_prayer_requests_list", { p_scope: scope, p_post: null, p_limit: 100 });
    if (error) throw error;
    return (data ?? []).map(mapRow);
  }
  return legacyList(scope, myId);
}

/** One request, or null when it was deleted or is no longer shared with this person. */
export async function getPrayerRequest(id: string, myId: string): Promise<PrayerRequestItem | null> {
  if (await requestsV2()) {
    const { data, error } = await supabase.rpc("p2p_prayer_requests_list", { p_scope: "one", p_post: id, p_limit: 1 });
    if (error) throw error;
    return data?.[0] ? mapRow(data[0]) : null;
  }
  return (await legacyList("global", myId, id))[0] ?? null;
}

export interface SaveRequestInput {
  id?: string | null; title?: string | null; body: string; visibility: "private" | "selected" | "global";
  isAnonymous: boolean; memberIds: string[]; groupIds: string[]; notifyPraying: boolean; notifyComments: boolean; nationCode?: string | null;
}

export async function savePrayerRequest(input: SaveRequestInput, myId: string): Promise<string> {
  if (await requestsV2()) {
    const { data, error } = await supabase.rpc("p2p_prayer_request_save", {
      p_id: input.id ?? null, p_title: input.title ?? null, p_body: input.body, p_visibility: input.visibility,
      p_is_anonymous: input.isAnonymous, p_member_ids: input.memberIds, p_group_ids: input.groupIds,
      p_notify_praying: input.notifyPraying, p_notify_comments: input.notifyComments, p_nation_code: input.nationCode ?? null,
    });
    if (error) throw error;
    return data as string;
  }
  // Before 272 only Global exists on the server; the form does not offer anything else then.
  if (input.visibility !== "global") throw new Error("Private and selected requests are not available yet.");
  if (input.id) {
    const { error } = await supabase.from("p2p_prayer_wall_posts").update({ body: input.body, is_anonymous: input.isAnonymous }).eq("id", input.id);
    if (error) throw error;
    return input.id;
  }
  const { data, error } = await supabase.from("p2p_prayer_wall_posts").insert({
    user_id: myId, post_type: "request", body: input.body, is_anonymous: input.isAnonymous, visibility: "global", status: "open",
    nation_code: input.nationCode ?? null,
  }).select("id").single();
  if (error) throw error;
  return (data as any).id;
}

/** Deletes my own request (its comments and responses go with it; the server refuses anyone else's). */
export async function deletePrayerRequest(id: string): Promise<void> {
  const { error } = await supabase.from("p2p_prayer_wall_posts").delete().eq("id", id);
  if (error) throw error;
}

/** A progress note or testimony on my own request. Empty text removes it. Never marks the request answered. */
export async function setRequestProgress(id: string, note: string): Promise<void> {
  const { error } = await supabase.rpc("p2p_prayer_request_progress", { p_id: id, p_note: note });
  if (error) throw error;
}

/** "I'm praying" — one per person per request; calling with false takes it back. */
export async function setPraying(postId: string, myId: string, on: boolean): Promise<void> {
  if (on) {
    const { error } = await supabase.from("p2p_prayer_wall_reactions").insert({ post_id: postId, user_id: myId, reaction_type: "praying" });
    if (error && error.code !== "23505") throw error;
  } else {
    const { error } = await supabase.from("p2p_prayer_wall_reactions").delete().eq("post_id", postId).eq("user_id", myId).eq("reaction_type", "praying");
    if (error) throw error;
  }
}

export async function listRequestComments(postId: string, myId: string): Promise<PrayerRequestComment[]> {
  if (await requestsV2()) {
    const { data, error } = await supabase.rpc("p2p_prayer_request_comments", { p_post: postId });
    if (error) throw error;
    return (data ?? []).map((r: any) => ({ id: r.id, body: r.body, createdAt: r.created_at, authorId: r.author_id ?? null, authorName: r.author_name, isMine: !!r.is_mine, byRequester: !!r.by_requester }));
  }
  const { data, error } = await supabase.from("p2p_prayer_wall_comments").select("id,body,created_at,user_id, p2p_profiles ( full_name )").eq("post_id", postId).order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ id: r.id, body: r.body, createdAt: r.created_at, authorId: r.user_id, authorName: r.p2p_profiles?.full_name || "A believer", isMine: r.user_id === myId, byRequester: false }));
}

export async function addRequestComment(postId: string, myId: string, body: string): Promise<void> {
  const { error } = await supabase.from("p2p_prayer_wall_comments").insert({ post_id: postId, user_id: myId, body: body.trim() });
  if (error) throw error;
}

export async function deleteRequestComment(commentId: string): Promise<void> {
  const { error } = await supabase.from("p2p_prayer_wall_comments").delete().eq("id", commentId);
  if (error) throw error;
}

/** People and groups a request can be shared with (the server allows exactly these, nobody else). */
export async function getAudienceCandidates(): Promise<AudienceEntry[]> {
  if (!(await requestsV2())) return [];
  const { data, error } = await supabase.rpc("p2p_prayer_audience_candidates");
  if (error) throw error;
  const seen = new Set<string>();
  return (data ?? []).filter((r: any) => { const k = `${r.kind}:${r.id}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((r: any) => ({ kind: r.kind, id: r.id, name: r.name, photoUrl: r.photo_url ?? null }))
    .sort((a: AudienceEntry, b: AudienceEntry) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "group" ? -1 : 1));
}

/** Plain-language summary of who can see a request (shown before sending and on my own requests). */
export function visibilitySummary(t: (k: string, o?: any) => string, item: { visibility: RequestVisibility; isAnonymous: boolean; audience?: AudienceEntry[] | null }): string {
  if (item.visibility === "private") return t("prayer.v2.visPrivateSummary");
  if (item.visibility === "global") return item.isAnonymous ? t("prayer.v2.visGlobalAnonSummary") : t("prayer.v2.visGlobalSummary");
  if (item.visibility === "peer_group") return t("prayer.v2.visPeerLegacySummary");
  const names = (item.audience ?? []).map((a) => a.name);
  if (!names.length) return t("prayer.v2.visSelectedSummary");
  const shown = names.slice(0, 3).join(", ");
  return t("prayer.v2.visSelectedNames", { names: names.length > 3 ? t("prayer.v2.andMore", { names: shown, count: names.length - 3 }) : shown });
}
