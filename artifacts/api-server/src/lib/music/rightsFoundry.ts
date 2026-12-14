import type { MusicProvider, ProviderTrack } from "./provider";

// The Rights Foundry adapter. Built ONLY from the operations in their public docs (read 2026-12-12,
// https://docs.therightsfoundry.com/ + openapi.json): base https://api.therightsfoundry.com, HTTP Bearer token
// (Authorization: Bearer <token>, issued from their dashboard), GET /v1/health (no token), GET /v1/credits,
// GET /v1/taxonomies, GET /v1/tracks (search/filter), GET /v1/tracks/{id}, POST /v1/tracks/{id}/sync
// (optional {"external_export": true}). Every response is wrapped as { success, data } (checked live 2026-12-14).
// Not documented by them, so not built: a licence-record listing endpoint, webhooks, SDK packages.
//
// Their terms that this adapter respects: the token stays on the server; store track IDs, never signed URLs
// (they expire in about an hour); never cache or store audio beyond a single in-app sync; previews are metered
// (stream charging is an announced change) so nothing plays a preview nobody asked for.
// Env (names only, never values in code): RIGHTS_FOUNDRY_API_TOKEN, optional RIGHTS_FOUNDRY_API_BASE.

const BASE = () => (process.env.RIGHTS_FOUNDRY_API_BASE || "https://api.therightsfoundry.com").replace(/\/+$/, "");
const TOKEN = () => process.env.RIGHTS_FOUNDRY_API_TOKEN || "";

async function call(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<any> {
  const headers: Record<string, string> = { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) };
  if (init.auth !== false) {
    if (!TOKEN()) throw Object.assign(new Error("The Rights Foundry is not configured on this server."), { status: 503 });
    headers.Authorization = `Bearer ${TOKEN()}`;
  }
  const res = await fetch(`${BASE()}${path}`, { ...init, headers, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 500) }; }
  if (!res.ok) throw Object.assign(new Error(json?.error || json?.message || `Provider error ${res.status}`), { status: res.status, body: json });
  return json;
}

function mapTrack(t: any): ProviderTrack {
  const { id, title, artist, album, duration, asset_url, peak_data_url, download_url, ...rest } = t ?? {};
  return {
    providerTrackId: String(id), title: String(title ?? ""), artist: artist ?? null, album: album ?? null,
    durationSeconds: typeof duration === "number" ? duration : null,
    metadata: rest, // genres, sub_genres, main_genre, moods, themes, vocals, explicit… (no signed URLs kept)
    previewUrl: typeof asset_url === "string" ? asset_url : null,
    explicit: typeof rest.explicit === "boolean" ? rest.explicit : null,
  };
}

export const rightsFoundry: MusicProvider = {
  key: "rights_foundry",
  name: "The Rights Foundry",
  configured: () => !!TOKEN(),
  async health() {
    try { await call("/v1/health", { auth: false }); return { ok: true }; } catch (e: any) { return { ok: false, detail: e.message }; }
  },
  credits: () => call("/v1/credits"),
  async search(p) {
    const q = new URLSearchParams();
    if (p.text) q.set("search", p.text.slice(0, 200));
    if (p.genre) q.set("genre", p.genre);
    if (p.mood) q.set("mood", p.mood);
    if (p.theme) q.set("theme", p.theme);
    if (p.artist) q.set("artist", p.artist);
    if (p.vocals) q.set("vocals", p.vocals);
    if (typeof p.explicit === "boolean") q.set("explicit", String(p.explicit));
    q.set("page", String(Math.max(1, p.page ?? 1)));
    q.set("limit", String(Math.min(100, Math.max(1, p.limit ?? 20))));
    const json = await call(`/v1/tracks?${q}`);
    const list: any[] = Array.isArray(json?.data) ? json.data : [];
    return { tracks: list.map(mapTrack), total: typeof json?.total === "number" ? json.total : null, raw: { page: json?.page ?? null } };
  },
  async getTrack(id) {
    try { const json = await call(`/v1/tracks/${encodeURIComponent(id)}`); return json?.data ? mapTrack(json.data) : null; }
    catch (e: any) { if (e.status === 404) return null; throw e; }
  },
  async getPreview(id) {
    const json = await call(`/v1/tracks/${encodeURIComponent(id)}`);
    const t = json?.data;
    return t?.asset_url ? { url: String(t.asset_url), expiresInSeconds: 3600 } : null;
  },
  async requestSync(id, opts) {
    const res = await call(`/v1/tracks/${encodeURIComponent(id)}/sync`, { method: "POST", body: JSON.stringify(opts.externalExport ? { external_export: true } : {}) });
    const json = res?.data ?? {};
    return {
      providerReference: String(json?.id ?? ""), creditsCharged: typeof json?.credits_charged === "number" ? json.credits_charged : null,
      downloadUrl: json?.download_url ?? null, expiresAt: json?.expires_at ?? null,
      raw: { reissued: json?.reissued ?? null, external_export: json?.external_export ?? null, billing: json?.billing ?? null },
    };
  },
};
