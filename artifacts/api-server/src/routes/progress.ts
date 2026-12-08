import { Router } from "express";
import { supabaseServiceRole as supabase, verifyCaller } from "../lib/supabase";

// Only the signed-in person may read or write THEIR OWN lesson progress (owner brief 2026-12-08 §1D: a preview —
// or anyone else — must never create completion records for another person). Before this, these routes trusted
// the userId in the path. The app itself records progress through its own Supabase session, not these routes.
async function ownUser(req: import("express").Request, res: import("express").Response): Promise<string | null> {
  const caller = await verifyCaller(req);
  if (!caller) { res.status(401).json({ error: "Please sign in." }); return null; }
  if (caller !== req.params.userId) { res.status(403).json({ error: "Not allowed" }); return null; }
  return caller;
}

const router = Router();

function mapProgress(row: Record<string, unknown>) {
  return {
    id: row.id,
    userId: row.user_id,
    lessonId: row.lesson_id,
    isCompleted: row.is_completed ?? false,
    completedAt: row.completed_at ?? null,
    createdAt: row.created_at,
  };
}

// GET /progress/:userId
router.get("/:userId", async (req, res) => {
  const userId = await ownUser(req, res);
  if (!userId) return;
  const { data, error } = await supabase
    .from("p2p_lesson_progress")
    .select("*")
    .eq("user_id", userId);

  if (error) {
    return res.status(500).json({ error: error.message });
  }
  return res.json(((data ?? []) as Record<string, unknown>[]).map(mapProgress));
});

// PUT /progress/:userId/:lessonId — upsert completion
router.put("/:userId/:lessonId", async (req, res) => {
  const userId = await ownUser(req, res);
  if (!userId) return;
  const { lessonId } = req.params;
  const completedAt = new Date().toISOString();

  const { data, error } = await supabase
    .from("p2p_lesson_progress")
    .upsert(
      {
        user_id: userId,
        lesson_id: lessonId,
        is_completed: true,
        completed_at: completedAt,
      },
      { onConflict: "user_id,lesson_id" }
    )
    .select()
    .single();

  if (error || !data) {
    return res.status(500).json({ error: error?.message ?? "Upsert failed" });
  }
  return res.json(mapProgress(data as Record<string, unknown>));
});

export default router;
