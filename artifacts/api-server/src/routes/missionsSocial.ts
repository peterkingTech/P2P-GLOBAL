import { Router } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";

// Missions interactions (owner 2026-12-12): only LIKE, COMMENT (comments can be liked) and SHARE — no Pray / Pray With
// Me / Kingdom School. Mounted at /missions/social. Needs migration 274 (p2p_mission_likes, p2p_mission_comments,
// p2p_mission_comment_likes — API-only tables); until it is applied every call answers {enabled:false} / 503 and the
// app shows Share only. Rules enforced here: signed in; the story must be published; one like per person per item;
// people delete only their own comments; comment text 1–1000 characters. Counts are returned plainly — no rankings.

const router = Router();
const UUID = /^[0-9a-f-]{36}$/i;
const missing = (e: any) => !!e && (e.code === "42P01" || /relation .* does not exist|Could not find the table/i.test(e.message ?? ""));
const off = (res: import("express").Response) => res.status(503).json({ enabled: false, error: "Likes and comments open with the next Missions update." });

async function publishedStory(id: string) {
  if (!UUID.test(id)) return false;
  const { data } = await db.from("p2p_mission_stories").select("id,status").eq("id", id).maybeSingle();
  return data?.status === "published";
}

router.get("/stories/:id", async (req, res) => {
  const me = await verifyCaller(req);
  if (!me) return res.status(401).json({ error: "Sign in required." });
  if (!(await publishedStory(req.params.id))) return res.status(404).json({ error: "Story not found." });
  const [likes, comments] = await Promise.all([
    db.from("p2p_mission_likes").select("user_id").eq("story_id", req.params.id),
    db.from("p2p_mission_comments").select("id,body,created_at,user_id, author:p2p_profiles!p2p_mission_comments_user_id_fkey ( full_name )").eq("story_id", req.params.id).is("removed_at", null).order("created_at", { ascending: true }).limit(200),
  ]);
  if (missing(likes.error) || missing(comments.error)) return res.json({ enabled: false });
  if (likes.error || comments.error) return res.status(500).json({ error: "Could not load." });
  const ids = (comments.data ?? []).map((c: any) => c.id);
  const { data: cl } = ids.length ? await db.from("p2p_mission_comment_likes").select("comment_id,user_id").in("comment_id", ids) : { data: [] as any[] };
  return res.json({
    enabled: true,
    likeCount: (likes.data ?? []).length,
    iLike: (likes.data ?? []).some((l: any) => l.user_id === me),
    comments: (comments.data ?? []).map((c: any) => {
      const mine = (cl ?? []).filter((x: any) => x.comment_id === c.id);
      return { id: c.id, body: c.body, createdAt: c.created_at, authorName: c.author?.full_name || "A believer", isMine: c.user_id === me,
        likeCount: mine.length, iLike: mine.some((x: any) => x.user_id === me) };
    }),
  });
});

router.post("/stories/:id/like", async (req, res) => {
  const me = await verifyCaller(req);
  if (!me) return res.status(401).json({ error: "Sign in required." });
  if (!(await publishedStory(req.params.id))) return res.status(404).json({ error: "Story not found." });
  const on = req.body?.on !== false;
  const r = on
    ? await db.from("p2p_mission_likes").upsert({ user_id: me, story_id: req.params.id }, { onConflict: "user_id,story_id", ignoreDuplicates: true })
    : await db.from("p2p_mission_likes").delete().eq("user_id", me).eq("story_id", req.params.id);
  if (missing(r.error)) return off(res);
  if (r.error && r.error.code !== "23505") return res.status(500).json({ error: "Could not save." });
  return res.json({ ok: true });
});

router.post("/stories/:id/comments", async (req, res) => {
  const me = await verifyCaller(req);
  if (!me) return res.status(401).json({ error: "Sign in required." });
  if (!(await publishedStory(req.params.id))) return res.status(404).json({ error: "Story not found." });
  const body = String(req.body?.body ?? "").trim();
  if (!body || body.length > 1000) return res.status(400).json({ error: "Write a comment (up to 1000 characters)." });
  const { data, error } = await db.from("p2p_mission_comments").insert({ story_id: req.params.id, user_id: me, body }).select("id").single();
  if (missing(error)) return off(res);
  if (error) return res.status(500).json({ error: "Could not post the comment." });
  return res.json({ id: data.id });
});

router.delete("/comments/:id", async (req, res) => {
  const me = await verifyCaller(req);
  if (!me) return res.status(401).json({ error: "Sign in required." });
  if (!UUID.test(req.params.id)) return res.status(404).json({ error: "Not found." });
  const { data, error } = await db.from("p2p_mission_comments").update({ removed_at: new Date().toISOString(), removed_by: me })
    .eq("id", req.params.id).eq("user_id", me).is("removed_at", null).select("id");
  if (missing(error)) return off(res);
  if (error) return res.status(500).json({ error: "Could not delete." });
  if (!data?.length) return res.status(403).json({ error: "You can only delete your own comments." });
  return res.json({ ok: true });
});

router.post("/comments/:id/like", async (req, res) => {
  const me = await verifyCaller(req);
  if (!me) return res.status(401).json({ error: "Sign in required." });
  if (!UUID.test(req.params.id)) return res.status(404).json({ error: "Not found." });
  const { data: c, error: e0 } = await db.from("p2p_mission_comments").select("id,story_id,removed_at").eq("id", req.params.id).maybeSingle();
  if (missing(e0)) return off(res);
  if (!c || c.removed_at || (c.story_id && !(await publishedStory(c.story_id)))) return res.status(404).json({ error: "Not found." });
  const on = req.body?.on !== false;
  const r = on
    ? await db.from("p2p_mission_comment_likes").upsert({ user_id: me, comment_id: c.id }, { onConflict: "user_id,comment_id", ignoreDuplicates: true })
    : await db.from("p2p_mission_comment_likes").delete().eq("user_id", me).eq("comment_id", c.id);
  if (r.error) return res.status(500).json({ error: "Could not save." });
  return res.json({ ok: true });
});

export default router;
