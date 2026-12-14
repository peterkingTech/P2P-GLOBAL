import { supabaseServiceRole as db } from "./supabase";

// Missions Discovery Map — geography helpers (owner brief 2026-12-14; docs/missions-network/discovery-map.md).
//
// Privacy, enforced here and only here:
//   • the point a member chose (geo_lat/geo_lng) never leaves the server — public endpoints get public_lat/lng only,
//     computed from the visibility the member chose (exact / ~1 km / ~10 km / country centre / hidden);
//   • sensitive categories default to city level and can't be exact without an explicit confirmation;
//   • posts with no chosen location but a place written in their public text appear at ~10 km accuracy;
//   • a viewer's own location is used for one distance calculation and is never stored or logged.
// Place search uses Photon (photon.komoot.io, "please be fair") only through this server: cached 24 h, one request per
// query. Self-host Photon or use a paid geocoder when usage grows (owner decision).

export type LocationVisibility = "exact" | "general" | "city" | "country" | "hidden";
export const VISIBILITIES: LocationVisibility[] = ["exact", "general", "city", "country", "hidden"];
export const SENSITIVE_CATEGORIES = new Set(["refugees_migrants", "persecuted_church", "orphans_widows", "children", "prison", "street_homeless"]);

const PHOTON = () => (process.env.PHOTON_URL || "https://photon.komoot.io").replace(/\/+$/, "");
const UA = "P2P-Global-Missions-Map/1.0 (server)";
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (cc: string | null | undefined) => { try { return cc ? regionNames.of(cc.toUpperCase()) ?? null : null; } catch { return null; } };

export interface Place { name: string; label: string; lat: number; lng: number; kind: string; countryCode: string | null; bbox: [number, number, number, number] | null }

const cache = new Map<string, { at: number; v: Place[] }>();
const DAY = 24 * 3600 * 1000;

async function photon(params: Record<string, string>): Promise<Place[]> {
  const key = JSON.stringify(params);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.v;
  const q = new URLSearchParams(params);
  const r = await fetch(`${PHOTON()}/api/?${q}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Object.assign(new Error("Place search is busy. Please try again."), { status: r.status === 429 ? 429 : 502 });
  const j: any = await r.json();
  const v: Place[] = (j?.features ?? []).map((f: any) => {
    const p = f.properties ?? {};
    const [lng, lat] = f.geometry?.coordinates ?? [];
    const parts = [p.name, p.street && p.name !== p.street ? p.street : null, p.district, p.city && p.city !== p.name ? p.city : null, p.state && p.state !== p.name ? p.state : null, p.country && p.country !== p.name ? p.country : null].filter(Boolean);
    const e = Array.isArray(p.extent) && p.extent.length === 4 ? p.extent : null; // [minLon, maxLat, maxLon, minLat]
    return { name: String(p.name ?? parts[0] ?? ""), label: [...new Set(parts)].join(", "), lat: Number(lat), lng: Number(lng), kind: String(p.type ?? p.osm_value ?? "place"),
      countryCode: p.countrycode ? String(p.countrycode).toUpperCase() : null, bbox: e ? [Number(e[0]), Number(e[3]), Number(e[2]), Number(e[1])] : null };
  }).filter((x: Place) => Number.isFinite(x.lat) && Number.isFinite(x.lng) && x.name);
  cache.set(key, { at: Date.now(), v });
  if (cache.size > 5000) cache.clear();
  return v;
}

/** Countries, cities, neighbourhoods, streets. */
export async function searchPlaces(q: string, near?: { lat: number; lng: number } | null): Promise<Place[]> {
  const text = q.trim().slice(0, 120);
  if (text.length < 2) return [];
  const params: Record<string, string> = { q: text, limit: "8", lang: "en" };
  if (near) { params.lat = String(Math.round(near.lat * 10) / 10); params.lon = String(Math.round(near.lng * 10) / 10); } // coarse bias only
  return photon(params);
}

const centres = new Map<string, { lat: number; lng: number } | null>();
export async function countryCentre(cc: string | null | undefined): Promise<{ lat: number; lng: number } | null> {
  const code = (cc ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  if (centres.has(code)) return centres.get(code)!;
  const name = countryName(code);
  let v: { lat: number; lng: number } | null = null;
  try {
    const r = name ? await photon({ q: name, limit: "5", osm_tag: "place:country", lang: "en" }) : [];
    const hit = r.find((p) => p.countryCode === code) ?? r[0];
    v = hit ? { lat: hit.lat, lng: hit.lng } : null;
  } catch { v = null; }
  centres.set(code, v);
  return v;
}

const snap = (x: number, step: number) => Math.round(x / step) * step;
/** The point the public may see, from the chosen point and the visibility. */
export async function publicPoint(lat: number, lng: number, vis: LocationVisibility, cc: string | null): Promise<{ lat: number; lng: number } | null> {
  if (vis === "hidden") return null;
  if (vis === "exact") return { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
  if (vis === "general") return { lat: snap(lat, 0.01), lng: snap(lng, 0.01) };
  if (vis === "city") return { lat: snap(lat, 0.1), lng: snap(lng, 0.1) };
  return (await countryCentre(cc)) ?? { lat: snap(lat, 2), lng: snap(lng, 2) };
}

/** Validate a location sent by the app and turn it into columns. Throws a friendly error. null = remove the location. */
export async function locationColumns(raw: unknown, category: string | null): Promise<Record<string, unknown>> {
  const bad = (m: string) => Object.assign(new Error(m), { status: 400 });
  if (raw === null) return { geo_lat: null, geo_lng: null, public_lat: null, public_lng: null, location_label: null, location_visibility: null };
  const b = raw as any;
  const lat = Number(b?.lat), lng = Number(b?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) throw bad("That location isn't valid. Please choose it again.");
  const sensitive = !!category && SENSITIVE_CATEGORIES.has(category);
  let vis: LocationVisibility = VISIBILITIES.includes(b?.visibility) ? b.visibility : sensitive ? "city" : "general";
  if (vis === "exact" && sensitive && b?.confirmSensitive !== true) throw bad("This kind of mission can put people at risk. Confirm that showing the exact place is safe, or choose a general area.");
  const cc = typeof b?.countryCode === "string" && /^[A-Za-z]{2}$/.test(b.countryCode) ? b.countryCode.toUpperCase() : null;
  const pub = await publicPoint(lat, lng, vis, cc);
  const label = typeof b?.label === "string" ? b.label.trim().slice(0, 120) : "";
  return { geo_lat: lat, geo_lng: lng, public_lat: pub?.lat ?? null, public_lng: pub?.lng ?? null, location_label: label || null, location_visibility: vis };
}

/** Is migration 279 applied? (checked once a minute) */
let ready: { at: number; v: boolean } | null = null;
export async function mapColumnsReady(): Promise<boolean> {
  if (ready && Date.now() - ready.at < 60_000) return ready.v;
  const { error } = await db.from("p2p_mission_posts").select("public_lat").limit(1);
  ready = { at: Date.now(), v: !error };
  return ready.v;
}

/** ~10 km point for a public place text (posts that name a place but chose no location). Cached; null if unknown. */
export async function approximateFromText(label: string | null, cc: string | null): Promise<{ lat: number; lng: number; precision: "city" | "country" } | null> {
  const name = countryName(cc);
  const text = [label, name].filter(Boolean).join(", ");
  if (!text) return null;
  const country = async () => { const c = await countryCentre(cc); return c ? { ...c, precision: "country" as const } : null; };
  if (!label) return country();
  try {
    const r = await photon({ q: text.slice(0, 120), limit: "1", lang: "en" });
    if (!r[0]) return country();
    if (cc && r[0].countryCode && r[0].countryCode !== cc) return country();
    if (r[0].kind === "country" || r[0].kind === "state") return { lat: snap(r[0].lat, 0.1), lng: snap(r[0].lng, 0.1), precision: "country" };
    return { lat: snap(r[0].lat, 0.1), lng: snap(r[0].lng, 0.1), precision: "city" };
  } catch { return country(); }
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Name of a tapped point (for the location picker). Coarse-rounded before asking, cached 24 h. */
export async function reversePlace(lat: number, lng: number): Promise<Place | null> {
  const key = `rev:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.v[0] ?? null;
  const r = await fetch(`${PHOTON()}/reverse?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&lang=en&limit=1`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const j: any = await r.json();
  const f = j?.features?.[0];
  if (!f) { cache.set(key, { at: Date.now(), v: [] }); return null; }
  const p = f.properties ?? {};
  const parts = [p.name, p.street, p.district, p.city, p.state, p.country].filter(Boolean);
  const v: Place = { name: String(p.name ?? p.street ?? p.city ?? p.country ?? ""), label: [...new Set(parts)].join(", "), lat, lng, kind: String(p.type ?? "place"), countryCode: p.countrycode ? String(p.countrycode).toUpperCase() : null, bbox: null };
  cache.set(key, { at: Date.now(), v: [v] });
  return v;
}
