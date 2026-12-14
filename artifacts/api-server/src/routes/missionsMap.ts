import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import { UUID } from "../lib/missionsNet";
import { audit } from "../lib/adminIdentity";
import { approximateFromText, countryName, distanceKm, mapColumnsReady, reversePlace, searchPlaces, SENSITIVE_CATEGORIES } from "../lib/missionsGeo";

// Missions Discovery Map API (owner brief 2026-12-14). Mounted at /missions/map. Sign-in required.
// Returns ONLY what everyone may see: published public posts and public projects whose team chose "show on the map",
// never hidden by moderation, at their PUBLIC point (see lib/missionsGeo.ts — the chosen point never leaves the
// server). Activity labels come from real data: project active = ongoing; post within 30 days = recently documented;
// otherwise past. Distance sorting is by geography only (no likes, no popularity, no paid placement — ever).
// Scale note: today the server ranks the latest few hundred public items in memory; with migration 279 the
// (public_lat, public_lng) index serves bounding-box queries when volume grows.

type Req = Request<Record<string, string>> & { me?: string };
const router = Router();
const bad = (res: Response, msg: string, code = 400) => res.status(code).json({ error: msg });

router.use(async (req: Req, res, next) => {
  const me = await verifyCaller(req);
  if (!me) { bad(res, "Sign in required.", 401); return; }
  req.me = me; next();
});

export interface MapPoint {
  id: string; type: "post" | "project"; lat: number; lng: number; approximate: boolean;
  /** How precisely the public point is known — the map never zooms closer than this. */
  precision: "exact" | "general" | "city" | "country";
  title: string; kind: string | null; category: string | null; label: string | null;
  activity: "ongoing" | "recent" | "past"; date: string | null;
  account: { id: string; name: string; kind: string } | null;
  distanceKm?: number;
}

const RECENT_MS = 30 * 24 * 3600 * 1000;
let pointsCache: { at: number; points: MapPoint[] } | null = null;

/** Every public map point (cached 60 s — public data only, same for everyone). */
async function allPoints(): Promise<MapPoint[]> {
  if (pointsCache && Date.now() - pointsCache.at < 60_000) return pointsCache.points;
  const ready = await mapColumnsReady();
  const geo = ready ? ",public_lat,public_lng,location_label,location_visibility,map_hidden_at" : "";
  const [posts, projects] = await Promise.all([
    db.from("p2p_mission_posts").select(`id,profile_id,kind,caption,category,place_label,country_code,published_at${geo}`)
      .eq("status", "published").eq("visibility", "public").order("published_at", { ascending: false }).limit(400),
    db.from("p2p_mission_projects").select(`id,profile_id,title,category,region,country_code,status,created_at,updated_at${geo}`)
      .eq("show_on_map", true).eq("visibility", "public").neq("status", "archived").limit(400),
  ]);
  const profIds = [...new Set([...(posts.data ?? []), ...(projects.data ?? [])].map((x: any) => x.profile_id))];
  const { data: profs } = profIds.length ? await db.from("p2p_mission_profiles").select("id,name,kind,archived_at").in("id", profIds) : { data: [] as any[] };
  const acct = new Map((profs ?? []).filter((p: any) => !p.archived_at).map((p: any) => [p.id, { id: p.id, name: p.name, kind: p.kind }]));
  let lookups = 0;
  const where = async (r: any, text: string | null): Promise<{ lat: number; lng: number; approximate: boolean; precision: MapPoint["precision"] } | null> => {
    if (r.map_hidden_at || r.location_visibility === "hidden") return null;
    if (typeof r.public_lat === "number" && typeof r.public_lng === "number") return { lat: r.public_lat, lng: r.public_lng, approximate: r.location_visibility !== "exact", precision: (["exact", "general", "city", "country"].includes(r.location_visibility) ? r.location_visibility : "city") as MapPoint["precision"] };
    if (!text && !r.country_code) return null;
    if (lookups++ > 40) return null; // new place lookups per refresh are limited; the rest arrive on the next refresh
    const p = await approximateFromText(text, r.country_code);
    return p ? { lat: p.lat, lng: p.lng, approximate: true, precision: p.precision } : null;
  };
  const out: MapPoint[] = [];
  for (const r of (posts.data ?? []) as any[]) {
    if (!acct.has(r.profile_id)) continue;
    const pt = await where(r, r.place_label);
    if (!pt) continue;
    const date = r.published_at ?? null;
    out.push({ id: r.id, type: "post", ...pt, title: (r.caption ?? "").replace(/\s+/g, " ").trim().slice(0, 90) || "Mission post", kind: r.kind, category: r.category,
      label: r.location_label ?? ([r.place_label, countryName(r.country_code)].filter(Boolean).join(", ") || null),
      activity: date && Date.now() - Date.parse(date) < RECENT_MS ? "recent" : "past", date, account: acct.get(r.profile_id) ?? null });
  }
  for (const r of (projects.data ?? []) as any[]) {
    if (!acct.has(r.profile_id)) continue;
    const pt = await where(r, r.region);
    if (!pt) continue;
    out.push({ id: r.id, type: "project", ...pt, title: r.title, kind: null, category: r.category,
      label: r.location_label ?? ([r.region, countryName(r.country_code)].filter(Boolean).join(", ") || null),
      activity: r.status === "active" ? "ongoing" : "past", date: r.updated_at ?? r.created_at ?? null, account: acct.get(r.profile_id) ?? null });
  }
  pointsCache = { at: Date.now(), points: out };
  return out;
}

function filtered(points: MapPoint[], q: Request["query"]) {
  const cat = typeof q.category === "string" && q.category ? q.category : null;
  const kinds = typeof q.accountKind === "string" && q.accountKind ? q.accountKind.split(",") : null;
  const acts = typeof q.activity === "string" && q.activity ? q.activity.split(",") : null;
  const types = typeof q.type === "string" && q.type ? q.type.split(",") : null;
  const [w, s, e, n] = typeof q.bbox === "string" ? q.bbox.split(",").map(Number) : [];
  const box = [w, s, e, n].every(Number.isFinite) && w < e ? { w, s, e, n } : null;
  return points.filter((p) => (!cat || p.category === cat)
    && (!kinds || (p.account && kinds.includes(p.account.kind)))
    && (!acts || acts.includes(p.activity))
    && (!types || types.includes(p.type))
    && (!box || (p.lat >= box.s && p.lat <= box.n && p.lng >= box.w && p.lng <= box.e)));
}

// Markers for the visible area (clustered on the device). ?bbox=w,s,e,n &category &accountKind &activity &type
router.get("/points", async (req: Req, res) => {
  try {
    const pts = filtered(await allPoints(), req.query).slice(0, 2000);
    res.setHeader("Cache-Control", "private, max-age=30");
    return res.json({ ready: await mapColumnsReady(), points: pts });
  } catch { return bad(res, "The map couldn't load right now.", 502); }
});

// Nearby first: closest first by geography only. ?lat&lng (not stored, not logged) &radiusKm (default all) + filters.
router.get("/nearby", async (req: Req, res) => {
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return bad(res, "Choose a place first.");
  const radius = Number(req.query.radiusKm);
  try {
    const me = { lat, lng };
    const list = filtered(await allPoints(), { ...req.query, bbox: undefined } as any)
      .map((p) => ({ ...p, distanceKm: Math.round(distanceKm(me, p) * 10) / 10 }))
      .filter((p) => !Number.isFinite(radius) || radius <= 0 || p.distanceKm <= radius)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 150);
    return res.json({ points: list });
  } catch { return bad(res, "Nearby missions couldn't load right now.", 502); }
});

// Search: places (Photon, cached) and missions / accounts (P2P) kept apart.
router.get("/search", async (req: Req, res) => {
  const q = String(req.query.q ?? "").trim().slice(0, 120);
  if (q.length < 2) return res.json({ places: [], missions: [], accounts: [] });
  const near = Number.isFinite(Number(req.query.lat)) && Number.isFinite(Number(req.query.lng)) ? { lat: Number(req.query.lat), lng: Number(req.query.lng) } : null;
  const needle = q.toLowerCase();
  const [places, points, accounts] = await Promise.all([
    searchPlaces(q, near).catch((e) => { if (e?.status === 429) return [] as any[]; return [] as any[]; }),
    allPoints().catch(() => [] as MapPoint[]),
    db.from("p2p_mission_profiles").select("id,name,kind,region,country_code").is("archived_at", null).ilike("name", `%${q.replace(/[%_,()]/g, " ")}%`).limit(8),
  ]);
  const missions = points.filter((p) => p.title.toLowerCase().includes(needle) || (p.account?.name ?? "").toLowerCase().includes(needle) || (p.label ?? "").toLowerCase().includes(needle)).slice(0, 12);
  const onMap = new Set(points.map((p) => p.account?.id).filter(Boolean));
  return res.json({
    places,
    missions,
    accounts: (accounts.data ?? []).map((a: any) => ({ id: a.id, name: a.name, kind: a.kind, place: [a.region, countryName(a.country_code)].filter(Boolean).join(", ") || null, onMap: onMap.has(a.id) })),
  });
});

router.get("/status", async (_req, res) => res.json({ locationsReady: await mapColumnsReady() }));

// Location picker helpers: name a tapped point; places only (no missions) for the picker search.
router.get("/reverse", async (req: Req, res) => {
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return bad(res, "Choose a point on the map.");
  try { return res.json({ place: await reversePlace(lat, lng) }); } catch { return res.json({ place: null }); }
});
router.get("/places", async (req: Req, res) => {
  try { return res.json({ places: await searchPlaces(String(req.query.q ?? "")) }); } catch { return res.json({ places: [] }); }
});
router.get("/sensitive-categories", (_req, res) => res.json({ categories: [...SENSITIVE_CATEGORIES] }));

// Report a location (wrong place, sensitive, privacy, misleading…). Needs 279.
router.post("/report", async (req: Req, res) => {
  const type = req.body?.type === "project" ? "project" : "post";
  const id = String(req.body?.id ?? "");
  const reason = String(req.body?.reason ?? "");
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  if (!["inaccurate", "sensitive", "privacy", "misleading", "inappropriate", "fraudulent", "other"].includes(reason)) return bad(res, "Choose a reason.");
  const { error } = await db.from("p2p_mission_location_reports").insert({ [type === "post" ? "post_id" : "project_id"]: id, reporter_id: req.me, reason, details: typeof req.body?.details === "string" ? req.body.details.trim().slice(0, 1000) || null : null });
  if (error) return bad(res, /does not exist|Could not find/i.test(error.message ?? "") ? "Location reports open with the next update." : "The report couldn't be sent.", 503);
  return res.json({ ok: true });
});

// ── Moderation (super_admin / admin_moderation / admin_content) ── hide from the map without touching the post.
const mapAdmin = [requireAdmin, requireRole("admin_moderation", "admin_content")] as const;
router.get("/admin/reports", ...mapAdmin, async (_req, res) => {
  const { data, error } = await db.from("p2p_mission_location_reports").select("*").eq("status", "open").order("created_at", { ascending: false }).limit(200);
  if (error) return bad(res, "Location reports open with the next update.", 503);
  return res.json({ reports: data ?? [] });
});
router.post("/admin/visibility", ...mapAdmin, async (req, res) => {
  const type = req.body?.type === "project" ? "p2p_mission_projects" : "p2p_mission_posts";
  const id = String(req.body?.id ?? "");
  if (!UUID.test(id)) return bad(res, "Not found.", 404);
  const hide = req.body?.hide !== false;
  const actor = (req as any).adminUserId ?? null;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : null;
  const { error } = await db.from(type).update(hide ? { map_hidden_at: new Date().toISOString(), map_hidden_by: actor, map_hidden_reason: reason } : { map_hidden_at: null, map_hidden_by: null, map_hidden_reason: null }).eq("id", id);
  if (error) return bad(res, "Map moderation opens with the next update.", 503);
  if (req.body?.reportId && UUID.test(String(req.body.reportId))) {
    await db.from("p2p_mission_location_reports").update({ status: "resolved", handled_by: actor, handled_at: new Date().toISOString(), resolution: hide ? "hidden from map" : "kept on map" }).eq("id", String(req.body.reportId));
  }
  await audit({ adminUserId: actor, adminRole: (req as any).adminRole ?? null, action: hide ? "mission_map_hide" : "mission_map_unhide", targetType: type, targetId: id, reason });
  pointsCache = null;
  return res.json({ ok: true });
});
router.post("/admin/reports/:id/dismiss", ...mapAdmin, async (req, res) => {
  const { error } = await db.from("p2p_mission_location_reports").update({ status: "dismissed", handled_by: (req as any).adminUserId ?? null, handled_at: new Date().toISOString() }).eq("id", String(req.params.id));
  if (error) return bad(res, "Couldn't update the report.", 503);
  return res.json({ ok: true });
});

export function clearMapCache() { pointsCache = null; }
export default router;
