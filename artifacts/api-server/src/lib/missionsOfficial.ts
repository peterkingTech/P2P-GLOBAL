import { supabaseServiceRole as db } from "./supabase";
import { activeAccount } from "./adminIdentity";

// The official "P2P Global Missions Team" mission profile (owner 2026-12-16: "let it be operated from the admin").
// It is a normal mission profile marked is_official (migration 283). Nobody owns it with a personal login: the
// people who hold these Admin Centre roles operate it, through the ordinary Missions screens.
//   super_admin                      → owner role on the profile
//   admin_content, admin_marketing   → administrator role (post, edit, manage projects)
export const OFFICIAL_TEAM_ROLES = ["super_admin", "admin_content", "admin_marketing"] as const;
export const OFFICIAL_TEAM_NAME = "P2P Global Missions Team";

/** Every admin role a person holds: their profile role plus an active Admin Centre account's roles. */
export async function adminRolesOf(userId: string): Promise<string[]> {
  const [{ data: p }, acct] = await Promise.all([
    db.from("p2p_profiles").select("role").eq("id", userId).maybeSingle(),
    activeAccount(userId).catch(() => null),
  ]);
  const roles = new Set<string>();
  if (p?.role) roles.add(String(p.role));
  if (acct && acct.status === "active") for (const r of acct.roles ?? []) roles.add(r);
  return [...roles];
}

/** The role this person has on the official profile because of their Admin Centre role, or null. */
export async function officialTeamRole(userId: string): Promise<"owner" | "admin" | null> {
  const roles = await adminRolesOf(userId);
  if (roles.includes("super_admin")) return "owner";
  return roles.some((r) => (OFFICIAL_TEAM_ROLES as readonly string[]).includes(r)) ? "admin" : null;
}

let cache: { at: number; id: string | null } | null = null;
/** The official profile's id, or null (none yet, or migration 283 not applied — never an error). */
export async function officialProfileId(fresh = false): Promise<string | null> {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.id;
  const { data, error } = await db.from("p2p_mission_profiles").select("id").eq("is_official", true).is("archived_at", null).maybeSingle();
  const id = error ? null : (data?.id ?? null);
  cache = { at: Date.now(), id };
  return id;
}
export const forgetOfficialProfile = () => { cache = null; };
