import { supabaseServiceRole as db } from "./supabase";
import { getDeactivatedUserIds } from "./accountStatus";

// Broadcast audiences (owner brief 2026-12-15 "Announcements, notifications & broadcast communication system", §5).
// An audience is a list of SEGMENTS — {category, scope, value} — resolved here, on the server, at preview and at send
// time. Categories map onto records that really exist (audit 2026-12-15):
//   peers                 → every member account (p2p_profiles; official / paused / deleted accounts excluded)
//   churches              → P2P church accounts (p2p_churches, status active) → reaches their active leadership
//   ministries            → mission profiles of kind ministry / movement → their owner + active administrators
//   organisations         → mission profiles of kind organisation / other → owner + administrators
//   verified_organisations→ mission profiles (not individuals) whose verification_status = 'verified' (set only by
//                           the P2P verification process — never a self-chosen label) → owner + administrators
//   missionaries          → individual mission profiles → their owner
//   selected              → specific accounts the admin picked (still checked to exist and be active)
// Places come from the account records the members themselves gave (country code, city; mission profiles: country
// + region text). Never IP address or device location. Continent is derived from the country. Accounts without a
// place are NOT guessed into a region: they are counted as "no location" and left out of place-limited segments.
// Nothing private (messages, prayer, reflections, learning) is ever used.

export type Category = "peers" | "churches" | "ministries" | "organisations" | "verified_organisations" | "missionaries" | "selected";
export type Scope = "worldwide" | "continent" | "country" | "city";
export interface Segment { category: Category; scope: Scope; value?: string | null; userIds?: string[] }

export const CATEGORIES: { key: Category; label: string; help: string }[] = [
  { key: "peers", label: "Peers", help: "Every P2P member" },
  { key: "churches", label: "P2P Churches", help: "Church accounts — reaches each church's leadership" },
  { key: "ministries", label: "Ministries", help: "Ministry and movement accounts — reaches their managers" },
  { key: "organisations", label: "Organisations", help: "Organisation accounts — reaches their managers" },
  { key: "verified_organisations", label: "Verified Organisations", help: "Only accounts P2P has verified" },
  { key: "missionaries", label: "P2P Missionaries", help: "Individual mission profiles" },
  { key: "selected", label: "Selected accounts", help: "Specific people you choose" },
];
export const CONTINENTS: Record<string, string> = { AF: "Africa", AS: "Asia", EU: "Europe", NA: "North America", SA: "South America", OC: "Oceania", AN: "Antarctica" };

// ISO 3166-1 alpha-2 → continent.
const C: Record<string, string> = {};
const add = (cont: string, codes: string) => codes.split(" ").forEach((c) => { C[c] = cont; });
add("AF", "DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW");
add("AS", "AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE");
add("EU", "AX AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG HU IS IE IM IT JE XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB VA");
add("NA", "AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VI UM");
add("SA", "AR BO BR CL CO EC FK GF GY PY PE SR UY VE");
add("OC", "AS AU CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV VU WF");
add("AN", "AQ BV GS HM TF");
export const continentOf = (cc: string | null | undefined) => (cc ? C[cc.toUpperCase()] ?? null : null);

interface Place { country: string | null; city: string | null }
const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
function inScope(seg: Segment, p: Place): "in" | "out" | "unknown" {
  if (seg.scope === "worldwide") return "in";
  if (seg.scope === "continent") { const c = continentOf(p.country); return !c ? "unknown" : c === String(seg.value ?? "").toUpperCase() ? "in" : "out"; }
  if (seg.scope === "country") return !p.country ? "unknown" : p.country.toUpperCase() === String(seg.value ?? "").toUpperCase() ? "in" : "out";
  // city: "City, CC" or "City" — matched on the account's own city text (and country when given)
  const [cityRaw, ccRaw] = String(seg.value ?? "").split(",").map((x) => x.trim());
  if (!p.city) return "unknown";
  if (ccRaw && p.country && p.country.toUpperCase() !== ccRaw.toUpperCase()) return "out";
  return norm(p.city) === norm(cityRaw) ? "in" : "out";
}

async function all<T>(build: (from: number, to: number) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Owner + active administrators of mission profiles (the people who receive for an organisation account). */
async function profileManagers(profileIds: string[]) {
  const out = new Map<string, Set<string>>();
  if (!profileIds.length) return out;
  const [owners, mgrs] = await Promise.all([
    all<any>((a, b) => db.from("p2p_mission_profiles").select("id,owner_user_id").in("id", profileIds).range(a, b)),
    all<any>((a, b) => db.from("p2p_mission_profile_managers").select("profile_id,user_id,role,status").in("profile_id", profileIds).eq("status", "active").in("role", ["owner", "admin"]).range(a, b)),
  ]);
  for (const o of owners) if (o.owner_user_id) out.set(o.id, new Set([o.owner_user_id]));
  for (const m of mgrs) { const s = out.get(m.profile_id) ?? new Set<string>(); s.add(m.user_id); out.set(m.profile_id, s); }
  return out;
}

export interface SegmentResult { segment: Segment; label: string; accounts: number; people: number; noLocation: number }

async function resolveSegment(seg: Segment): Promise<{ users: Set<string>; accounts: number; noLocation: number }> {
  const users = new Set<string>();
  let accounts = 0, noLocation = 0;
  const take = (p: Place, ids: Iterable<string>) => {
    const r = inScope(seg, p);
    if (r === "unknown") { noLocation++; return; }
    if (r === "in") { accounts++; for (const id of ids) users.add(id); }
  };
  if (seg.category === "selected") {
    const ids = (seg.userIds ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 2000);
    const rows = ids.length ? await all<any>((a, b) => db.from("p2p_profiles").select("id").in("id", ids).eq("is_official_account", false).range(a, b)) : [];
    rows.forEach((r) => { users.add(r.id); accounts++; });
    return { users, accounts, noLocation };
  }
  if (seg.category === "peers") {
    const rows = await all<any>((a, b) => db.from("p2p_profiles").select("id,country_code,city").or("is_official_account.is.null,is_official_account.eq.false").range(a, b));
    for (const r of rows) take({ country: r.country_code, city: r.city }, [r.id]);
    return { users, accounts, noLocation };
  }
  if (seg.category === "churches") {
    const churches = await all<any>((a, b) => db.from("p2p_churches").select("id,country_code,city,status").eq("status", "active").range(a, b));
    const ids = churches.map((c) => c.id);
    const members = ids.length ? await all<any>((a, b) => db.from("p2p_church_members").select("church_id,user_id,role,is_active").in("church_id", ids).eq("is_active", true).in("role", ["senior_pastor", "discipleship_pastor", "small_group_leader"]).range(a, b)) : [];
    const lead = new Map<string, string[]>();
    for (const m of members) lead.set(m.church_id, [...(lead.get(m.church_id) ?? []), m.user_id]);
    for (const c of churches) take({ country: c.country_code, city: c.city }, lead.get(c.id) ?? []);
    return { users, accounts, noLocation };
  }
  // Mission-profile based categories
  let q = db.from("p2p_mission_profiles").select("id,kind,country_code,region,verification_status,archived_at").is("archived_at", null);
  if (seg.category === "ministries") q = q.in("kind", ["ministry", "movement"]);
  else if (seg.category === "organisations") q = q.in("kind", ["organisation", "other"]);
  else if (seg.category === "missionaries") q = q.eq("kind", "individual");
  else if (seg.category === "verified_organisations") q = q.neq("kind", "individual").eq("verification_status", "verified");
  const profs = await all<any>((a, b) => q.range(a, b));
  const managers = await profileManagers(profs.map((p) => p.id));
  for (const p of profs) take({ country: p.country_code, city: p.region }, managers.get(p.id) ?? []);
  return { users, accounts, noLocation };
}

export function segmentLabel(s: Segment) {
  const cat = CATEGORIES.find((c) => c.key === s.category)?.label ?? s.category;
  if (s.category === "selected") return `${cat} (${s.userIds?.length ?? 0})`;
  const where = s.scope === "worldwide" ? "worldwide" : s.scope === "continent" ? CONTINENTS[String(s.value).toUpperCase()] ?? s.value : s.value;
  return `${cat} — ${where}`;
}

export function cleanSegments(raw: unknown): Segment[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).map((s: any) => ({
    category: CATEGORIES.some((c) => c.key === s?.category) ? s.category : null,
    scope: ["worldwide", "continent", "country", "city"].includes(s?.scope) ? s.scope : "worldwide",
    value: typeof s?.value === "string" ? s.value.trim().slice(0, 80) : null,
    userIds: Array.isArray(s?.userIds) ? s.userIds.map(String).slice(0, 2000) : undefined,
  })).filter((s) => s.category && (s.scope === "worldwide" || s.category === "selected" || s.value)) as Segment[];
}

/** Resolve an audience: unique people (deduplicated across segments), per-segment counts, overlap removed. */
export async function resolveAudience(segments: Segment[]) {
  const union = new Set<string>();
  const per: SegmentResult[] = [];
  let total = 0;
  for (const seg of segments) {
    const r = await resolveSegment(seg);
    total += r.users.size;
    r.users.forEach((u) => union.add(u));
    per.push({ segment: seg, label: segmentLabel(seg), accounts: r.accounts, people: r.users.size, noLocation: r.noLocation });
  }
  // Paused / deleted accounts never receive broadcasts.
  const inactive = union.size ? await getDeactivatedUserIds([...union]) : new Set<string>();
  inactive.forEach((u) => union.delete(u));
  return { userIds: [...union], unique: union.size, overlapRemoved: Math.max(0, total - union.size - inactive.size), inactiveRemoved: inactive.size, segments: per };
}
