import { Router } from "express";
import { supabaseServiceRole as db } from "../lib/supabase";

// P2P pictures offered as Scripture image backgrounds (owner 2026-12-25: "add all the good images we have to
// p2p pictures ... every time we make new images, always add it").
//   GET /verse-backgrounds  →  { pictures: [{ key, label, uri }] }
// Read live from where P2P Global | Creative Studios pictures are stored, so a picture added to a published plan,
// collection, journey or module shows up here by itself — no app update needed:
//   • plan-collections/…  the collection pictures (the 52 first offered on 2026-12-15)
//   • p2p-pictures/…      the 2026-12-24 redesign (plans, modules, journeys) and every picture made with that pipeline
// Only published items, only our own two picture folders (never member uploads, story covers with real likenesses,
// or avatars). Cached for 10 minutes.
const router = Router();

const OURS = /\/curriculum-media\/(p2p-pictures|plan-collections)\//;
// The five-panel sports collage crops badly behind a verse (owner left it out on 2026-12-15).
const SKIP = /sports-grid/;
type Pic = { key: string; label: string; uri: string };
let cache: { at: number; pictures: Pic[] } | null = null;
const TTL_MS = 10 * 60 * 1000;

function shortLabel(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  return t.length > 28 ? `${t.slice(0, 27).trimEnd()}…` : t;
}

async function load(): Promise<Pic[]> {
  const [cur, mod] = await Promise.all([
    db.from("p2p_curriculums").select("id,title,type,cover_image").eq("status", "published")
      .or("cover_image.like.%/p2p-pictures/%,cover_image.like.%/plan-collections/%").limit(5000),
    db.from("p2p_modules").select("id,title,image_url").like("image_url", "%/p2p-pictures/%").limit(5000),
  ]);
  if (cur.error) throw cur.error;
  if (mod.error) throw mod.error;
  const out: Pic[] = []; const seen = new Set<string>();
  const add = (uri: string | null, title: string | null) => {
    if (!uri || !OURS.test(uri) || SKIP.test(uri) || seen.has(uri)) return;
    seen.add(uri); out.push({ key: uri.split("/").pop() ?? uri, label: shortLabel(title ?? "P2P picture"), uri });
  };
  // Collections and journeys first (the broad, symbolic pictures), then plans, then modules.
  const rank = (t: string) => (t === "plan_category" ? 0 : t === "core" ? 1 : 2);
  for (const r of [...(cur.data ?? [])].sort((a, b) => rank(a.type) - rank(b.type) || String(a.title).localeCompare(String(b.title))))
    add(r.cover_image as string | null, r.title as string | null);
  for (const r of [...(mod.data ?? [])].sort((a, b) => String(a.title).localeCompare(String(b.title))))
    add(r.image_url as string | null, r.title as string | null);
  return out;
}

router.get("/verse-backgrounds", async (_req, res) => {
  try {
    if (!cache || Date.now() - cache.at > TTL_MS) cache = { at: Date.now(), pictures: await load() };
    res.set("Cache-Control", "public, max-age=600");
    res.json({ pictures: cache.pictures });
  } catch (e) {
    console.error("verse-backgrounds", e);
    if (cache) { res.json({ pictures: cache.pictures }); return; }
    res.status(500).json({ error: "Could not load P2P pictures" });
  }
});

export default router;
