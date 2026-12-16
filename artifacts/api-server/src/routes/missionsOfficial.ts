import { Router, type Request, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import { requireAdmin, requireRole } from "../middleware/adminAuth";
import { audit } from "../lib/adminIdentity";
import { logActivity, publicProfile, signPaths } from "../lib/missionsNet";
import { OFFICIAL_TEAM_NAME, OFFICIAL_TEAM_ROLES, forgetOfficialProfile, officialProfileId } from "../lib/missionsOfficial";

// The official P2P Global Missions Team, run from the Admin Centre (owner 2026-12-16). Mounted at /missions/official.
// Creating it and seeing who operates it happens here; posting, editing and projects use the normal Missions screens,
// where the server grants the team's admins their role (lib/missionsNet accountRole).
const router = Router();
type Req = Request & { me?: string };
const bad = (res: Response, error: string, status = 400) => res.status(status).json({ error });
const operators = [requireAdmin, requireRole("admin_content", "admin_marketing")] as const;
const actor = (req: Request) => ((req as any).adminUserId as string | undefined) ?? null;
const role = (req: Request) => ((req as any).adminRole as string | undefined) ?? null;

async function columnReady() {
  const { error } = await db.from("p2p_mission_profiles").select("is_official").limit(1);
  return !error;
}

// Admin Centre: the team's profile (or none yet), who operates it, and its post count.
router.get("/admin", ...operators, async (_req, res) => {
  if (!(await columnReady())) return res.json({ ready: false, profile: null, team: [], posts: 0 });
  const id = await officialProfileId(true);
  let profile = null, posts = 0;
  if (id) {
    const { data: p } = await db.from("p2p_mission_profiles").select("*").eq("id", id).maybeSingle();
    if (p) profile = publicProfile(p, await signPaths(p.logo_path ? [p.logo_path] : []));
    posts = (await db.from("p2p_mission_posts").select("id", { count: "exact", head: true }).eq("profile_id", id).eq("status", "published")).count ?? 0;
  }
  // Operators: anyone whose profile role or active Admin Centre account holds one of the team roles.
  const roles = [...OFFICIAL_TEAM_ROLES];
  const [{ data: byProfile }, { data: byAccount }] = await Promise.all([
    db.from("p2p_profiles").select("id,full_name,username,role").in("role", roles),
    db.from("p2p_admin_accounts").select("auth_user_id,display_name,roles,status").eq("status", "active").overlaps("roles", roles),
  ]);
  const team = new Map<string, { id: string; name: string; roles: string[] }>();
  for (const p of byProfile ?? []) team.set(p.id, { id: p.id, name: p.full_name || p.username || "Admin", roles: [p.role] });
  for (const a of byAccount ?? []) {
    const r = (a.roles ?? []).filter((x: string) => (roles as string[]).includes(x));
    const cur = team.get(a.auth_user_id);
    team.set(a.auth_user_id, { id: a.auth_user_id, name: cur?.name ?? a.display_name ?? "Admin", roles: [...new Set([...(cur?.roles ?? []), ...r])] });
  }
  return res.json({ ready: true, profile, posts, team: [...team.values()].sort((a, b) => a.name.localeCompare(b.name)), roles });
});

// Create the team's profile once: an organisation profile, verified by P2P, marked official.
router.post("/admin", ...operators, async (req, res) => {
  if (!(await columnReady())) return bad(res, "The official team opens once the database update (migration 283) is applied.", 503);
  if (await officialProfileId(true)) return bad(res, "The P2P Global Missions Team profile already exists.", 409);
  const name = String(req.body?.name ?? OFFICIAL_TEAM_NAME).trim().slice(0, 120) || OFFICIAL_TEAM_NAME;
  const description = String(req.body?.description ?? "").trim().slice(0, 2000) || null;
  const now = new Date().toISOString();
  const { data: p, error } = await db.from("p2p_mission_profiles").insert({
    kind: "organisation", owner_user_id: null, name, description, focus: [], verification_status: "verified", verified_by: actor(req), verified_at: now,
    created_by: actor(req), allow_collab_invites: true, is_official: true,
  }).select("*").single();
  if (error) return bad(res, error.code === "23505" ? "The P2P Global Missions Team profile already exists." : "The profile couldn't be created.", error.code === "23505" ? 409 : 500);
  forgetOfficialProfile();
  await logActivity(p.id, actor(req), "profile_created", { detail: { official: true } });
  await audit({ adminUserId: actor(req), adminRole: role(req), action: "mission_official_profile_created", targetType: "mission_profile", targetId: p.id, detail: { name } });
  return res.json({ id: p.id });
});

// Members: where the official team's profile is, so any screen can link to it.
router.get("/", async (req: Req, res) => {
  if (!(await verifyCaller(req))) return bad(res, "Sign in required.", 401);
  return res.json({ id: await officialProfileId() });
});

export default router;
