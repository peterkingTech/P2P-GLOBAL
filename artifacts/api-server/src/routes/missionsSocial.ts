import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { accountRole, canViewPost } from "../lib/missionsNet";

// Missions interactions (owner 2026-12-12): only LIKE, COMMENT (comments can be liked) and SHARE — on the existing
// mission STORIES and on member POSTS (274/277). Instagram-style: counts and "did I like it" come back for a whole
// page of cards in one call, and the comments sheet lists everyone's comments. Mounted at /missions/social.
// Rules: signed in; the story must be published / the post must be visible to the person; one like per person per
// item; comments only where the post allows them; people delete their own comments, and the posting account's
// owner/administrators may remove comments on their own posts. Counts are shown plainly — never ranked.

const router = Router();
const UUID = /^[0-9a-f-]{36}$/i;
const missing = (e: any) => !!e && (e.code === "42P01" || e.code === "42703" || /relation .* does not exist|Could not find the (table|column)/i.test(e.message ?? ""));
const off = (res: Response) => res.status(503).json({ enabled: false, error: "Likes and comments aren't available yet." });
type Target = { kind: "story" | "post"; id: string; commentsEnabled: boolean; profileId: string | null };

async function target(me: string, kind: string, id: string): Promise<Target | null> {
  if (!UUID.test(id)) return null;
  if (kind === "stories") {
    const { data } = await db.from("p2p_mission_stories").select("id,status").eq("id", id).maybeSingle();
    return data?.status === "published" ? { kind: "story", id, commentsEnabled: true, profileId: null } : null;
  }
  if (kind === "posts") {
    const { data } = await db.from("p2p_mission_posts").select("*").eq("id", id).maybeSingle();
    return data && (await canViewPost(me, data)) ? { kind: "post", id, commentsEnabled: data.comments_enabled !== false, profileId: data.profile_id } : null;
  }
  return null;
}
const col = (t: Target) => (t.kind === "story" ? "story_id" : "post_id");

async function me(req: Request, res: Response) {
  const id = await verifyCaller(req);
  if (!id) { res.status(401).json({ error: "Sign in required." }); return null; }
  return id;
}

// Batch counts for feed cards: ?stories=a,b&posts=c,d → { stories: {id:{likeCount,iLike,commentCount}}, posts: {...} }
router.get("/counts", async (req, res) => {
  const user = await me(req, res); if (!user) return;
  const ids = (v: unknown) => String(v ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 60);
  const out: Record<string, Record<string, { likeCount: number; iLike: boolean; commentCount: number }>> = { stories: {}, posts: {} };
  for (const [key, column, list] of [["stories", "story_id", ids(req.query.stories)], ["posts", "post_id", ids(req.query.posts)]] as const) {
    if (!list.length) continue;
    const [l, c] = await Promise.all([
      db.from("p2p_mission_likes").select(`${column},user_id`).in(column, list),
      db.from("p2p_mission_comments").select(column).in(column, list).is("removed_at", null),
    ]);
    if (missing(l.error) || missing(c.error)) return res.json({ enabled: false, stories: {}, posts: {} });
    for (const id of list) {
      const likes = (l.data ?? []).filter((x: any) => x[column] === id);
      out[key][id] = { likeCount: likes.length, iLike: likes.some((x: any) => x.user_id === user), commentCount: (c.data ?? []).filter((x: any) => x[column] === id).length };
    }
  }
  return res.json({ enabled: true, ...out });
});

// Everything for the comments sheet: like state + every visible comment (with its likes).
router.get("/:kind/:id", async (req, res) => {
  const user = await me(req, res); if (!user) return;
  const t = await target(user, req.params.kind, req.params.id);
  if (!t) return res.status(404).json({ error: "Not found." });
  const [likes, comments] = await Promise.all([
    db.from("p2p_mission_likes").select("user_id").eq(col(t), t.id),
    db.from("p2p_mission_comments").select("id,body,created_at,user_id, author:p2p_profiles!p2p_mission_comments_user_id_fkey ( full_name, photo_url, username )").eq(col(t), t.id).is("removed_at", null).order("created_at", { ascending: true }).limit(500),
  ]);
  if (missing(likes.error) || missing(comments.error)) return res.json({ enabled: false });
  if (likes.error || comments.error) return res.status(500).json({ error: "Could not load." });
  const ids = (comments.data ?? []).map((c: any) => c.id);
  const { data: cl } = ids.length ? await db.from("p2p_mission_comment_likes").select("comment_id,user_id").in("comment_id", ids) : { data: [] as any[] };
  const moderates = t.profileId ? ["owner", "admin"].includes((await accountRole(user, t.profileId)) ?? "") : false;
  return res.json({
    enabled: true, commentsEnabled: t.commentsEnabled, canModerate: moderates,
    likeCount: (likes.data ?? []).length,
    iLike: (likes.data ?? []).some((l: any) => l.user_id === user),
    comments: (comments.data ?? []).map((c: any) => {
      const mine = (cl ?? []).filter((x: any) => x.comment_id === c.id);
      return { id: c.id, body: c.body, createdAt: c.created_at, authorName: c.author?.full_name || "A believer", authorPhoto: c.author?.photo_url ?? null, authorUsername: c.author?.username ?? null,
        isMine: c.user_id === user, canRemove: c.user_id === user || moderates, likeCount: mine.length, iLike: mine.some((x: any) => x.user_id === user) };
    }),
  });
});

router.post("/:kind/:id/like", async (req, res) => {
  const user = await me(req, res); if (!user) return;
  const t = await target(user, req.params.kind, req.params.id);
  if (!t) return res.status(404).json({ error: "Not found." });
  const on = req.body?.on !== false;
  const r = on
    ? await db.from("p2p_mission_likes").insert({ user_id: user, [col(t)]: t.id })
    : await db.from("p2p_mission_likes").delete().eq("user_id", user).eq(col(t), t.id);
  if (missing(r.error)) return off(res);
  if (r.error && r.error.code !== "23505") return res.status(500).json({ error: "Could not save." });
  return res.json({ ok: true });
});

router.post("/:kind/:id/comments", async (req, res) => {
  const user = await me(req, res); if (!user) return;
  const t = await target(user, req.params.kind, req.params.id);
  if (!t) return res.status(404).json({ error: "Not found." });
  if (!t.commentsEnabled) return res.status(403).json({ error: "Comments are turned off for this post." });
  const body = String(req.body?.body ?? "").trim();
  if (!body || body.length > 1000) return res.status(400).json({ error: "Write a comment (up to 1000 characters)." });
  const { data, error } = await db.from("p2p_mission_comments").insert({ [col(t)]: t.id, user_id: user, body }).select("id").single();
  if (missing(error)) return off(res);
  if (error) return res.status(500).json({ error: "Could not post the comment." });
  return res.json({ id: data.id });
});

async function commentTarget(user: string, commentId: string) {
  const { data: c, error } = await db.from("p2p_mission_comments").select("id,user_id,story_id,post_id,removed_at").eq("id", commentId).maybeSingle();
  if (error || !c || c.removed_at) return { c: null, t: null, error };
  const t = c.story_id ? await target(user, "stories", c.story_id) : await target(user, "posts", c.post_id);
  return { c, t, error: null };
}

router.delete("/comments/:id", async (req, res) => {
  const user = await me(req, res); if (!user) return;
  if (!UUID.test(req.params.id)) return res.status(404).json({ error: "Not found." });
  const { c, t, error } = await commentTarget(user, req.params.id);
  if (missing(error)) return off(res);
  if (!c || !t) return res.status(404).json({ error: "Not found." });
  const moderates = t.profileId ? ["owner", "admin"].includes((await accountRole(user, t.profileId)) ?? "") : false;
  if (c.user_id !== user && !moderates) return res.status(403).json({ error: "You can only delete your own comments." });
  const { error: e2 } = await db.from("p2p_mission_comments").update({ removed_at: new Date().toISOString(), removed_by: user }).eq("id", c.id);
  if (e2) return res.status(500).json({ error: "Could not delete." });
  return res.json({ ok: true });
});

router.post("/comments/:id/like", async (req, res) => {
  const user = await me(req, res); if (!user) return;
  if (!UUID.test(req.params.id)) return res.status(404).json({ error: "Not found." });
  const { c, t, error } = await commentTarget(user, req.params.id);
  if (missing(error)) return off(res);
  if (!c || !t) return res.status(404).json({ error: "Not found." });
  const on = req.body?.on !== false;
  const r = on
    ? await db.from("p2p_mission_comment_likes").upsert({ user_id: user, comment_id: c.id }, { onConflict: "user_id,comment_id", ignoreDuplicates: true })
    : await db.from("p2p_mission_comment_likes").delete().eq("user_id", user).eq("comment_id", c.id);
  if (r.error) return res.status(500).json({ error: "Could not save." });
  return res.json({ ok: true });
});

export default router;
