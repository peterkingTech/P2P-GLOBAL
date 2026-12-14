import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiRequest } from "@/lib/apiClient";

// Missions Discovery Map client (server: api-server routes/missionsMap.ts). Owner brief 2026-12-14.
// Location: asked only when the member chooses "Use my location" (after an explanation), never again after a refusal
// unless they ask; the position is used for this session's map and the nearby list only — it is never saved or
// attached to anything they post.

export interface MapPoint {
  id: string; type: "post" | "project"; lat: number; lng: number; approximate: boolean;
  precision?: "exact" | "general" | "city" | "country";
  title: string; kind: string | null; category: string | null; label: string | null;
  activity: "ongoing" | "recent" | "past"; date: string | null;
  account: { id: string; name: string; kind: string } | null;
  distanceKm?: number;
}
export interface Place { name: string; label: string; lat: number; lng: number; kind: string; countryCode: string | null; bbox: [number, number, number, number] | null }
export interface MapFilters { category?: string | null; accountKind?: string[]; activity?: string[]; type?: string[] }

const qs = (f: MapFilters) => {
  const p = new URLSearchParams();
  if (f.category) p.set("category", f.category);
  if (f.accountKind?.length) p.set("accountKind", f.accountKind.join(","));
  if (f.activity?.length) p.set("activity", f.activity.join(","));
  if (f.type?.length) p.set("type", f.type.join(","));
  return p;
};

export const getMapPoints = (f: MapFilters, bbox?: [number, number, number, number] | null): Promise<{ ready: boolean; points: MapPoint[] }> => {
  const p = qs(f);
  if (bbox) p.set("bbox", bbox.map((x) => x.toFixed(4)).join(","));
  return apiRequest(`/missions/map/points?${p}`);
};
export const getNearby = (at: { lat: number; lng: number }, f: MapFilters, radiusKm?: number | null): Promise<{ points: MapPoint[] }> => {
  const p = qs(f);
  p.set("lat", at.lat.toFixed(4)); p.set("lng", at.lng.toFixed(4));
  if (radiusKm) p.set("radiusKm", String(radiusKm));
  return apiRequest(`/missions/map/nearby?${p}`);
};
export const searchMap = (q: string, near?: { lat: number; lng: number } | null): Promise<{ places: Place[]; missions: MapPoint[]; accounts: { id: string; name: string; kind: string; place: string | null; onMap: boolean }[] }> => {
  const p = new URLSearchParams({ q });
  if (near) { p.set("lat", near.lat.toFixed(2)); p.set("lng", near.lng.toFixed(2)); }
  return apiRequest(`/missions/map/search?${p}`);
};
export const reportLocation = (type: "post" | "project", id: string, reason: string, details?: string) =>
  apiRequest("/missions/map/report", { method: "POST", body: JSON.stringify({ type, id, reason, details }) });

// ── Device location (approximate is enough) ──
const ASKED = "missionsMap:locationAnswer"; // "granted" | "denied"

export async function locationAnswer(): Promise<"granted" | "denied" | null> {
  try {
    const Location = await import("expo-location");
    const cur = await Location.getForegroundPermissionsAsync();
    if (cur.granted) return "granted";
    const saved = await AsyncStorage.getItem(ASKED);
    return saved === "denied" || (!cur.canAskAgain && cur.status === "denied") ? "denied" : null;
  } catch { return null; }
}

/** Ask (only when the member pressed "Use my location"), then read an approximate position. */
export async function askAndLocate(): Promise<{ lat: number; lng: number } | null> {
  try {
    const Location = await import("expo-location");
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) perm = await Location.requestForegroundPermissionsAsync();
    await AsyncStorage.setItem(ASKED, perm.granted ? "granted" : "denied");
    if (!perm.granted) return null;
    return await currentPosition();
  } catch { return null; }
}

export async function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  try {
    const Location = await import("expo-location");
    const last = Platform.OS !== "web" ? await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 }) : null;
    const pos = last ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch { return null; }
}

export function formatKm(km: number | undefined) {
  if (km == null) return null;
  return km < 1 ? "under 1 km" : km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** The closest zoom that is honest for a point: never closer than its place is known. */
export function zoomFor(p: { precision?: string }) { return p.precision === "exact" ? 15 : p.precision === "general" ? 13 : p.precision === "country" ? 5 : 10; }

// ── Location picker (create / edit a post or project) ──
export type LocationVisibility = "exact" | "general" | "city" | "country" | "hidden";
/** What the app sends: the chosen point stays on P2P's server; the map shows only the point the visibility allows. */
export interface ChosenLocation { lat: number; lng: number; label: string; countryCode: string | null; visibility: LocationVisibility; confirmSensitive?: boolean }
export const reversePlace = (lat: number, lng: number): Promise<{ place: Place | null }> => apiRequest(`/missions/map/reverse?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`);
export const searchPlacesOnly = (q: string): Promise<{ places: Place[] }> => apiRequest(`/missions/map/places?q=${encodeURIComponent(q.trim())}`);
// Same list as the server (api-server lib/missionsGeo.ts SENSITIVE_CATEGORIES) — the server enforces it.
export const SENSITIVE_CATEGORIES = new Set(["refugees_migrants", "persecuted_church", "orphans_widows", "children", "prison", "street_homeless"]);
export const VISIBILITY_TEXT: Record<LocationVisibility, { label: string; help: string; icon: string }> = {
  exact: { label: "Exact place", help: "The point you chose is shown. Only for public places like a church or a crusade ground.", icon: "location" },
  general: { label: "General area", help: "Shown within about 1 km — the neighbourhood, not the address.", icon: "navigate-circle-outline" },
  city: { label: "City area", help: "Shown within about 10 km.", icon: "business-outline" },
  country: { label: "Country only", help: "Shown at the country's centre.", icon: "flag-outline" },
  hidden: { label: "Don't show on the map", help: "The place stays private to your post's managers.", icon: "eye-off-outline" },
};

let readyCache: Promise<boolean> | null = null;
/** Can posts carry a map location yet (migration 279)? Asked once per app session. */
export function locationsReady(): Promise<boolean> {
  if (!readyCache) readyCache = apiRequest<{ locationsReady: boolean }>("/missions/map/status").then((r) => !!r.locationsReady).catch(() => { readyCache = null; return false; });
  return readyCache;
}
