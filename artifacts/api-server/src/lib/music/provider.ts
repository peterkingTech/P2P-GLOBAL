// P2P Music Service — provider adapter interface (owner brief 2026-12-12, parts 11.3–11.5).
// The app never talks to a music provider: App → P2P Music API (routes/music.ts) → musicService → an adapter.
// A second licensed Christian music provider later = one more adapter; the picker and Reel editor don't change.

export interface ProviderTrack {
  providerTrackId: string;
  title: string;
  artist: string | null;
  album: string | null;
  durationSeconds: number | null;
  /** Provider metadata as given (genres, moods, themes, vocals, explicit…) — used for review, never trusted alone. */
  metadata: Record<string, unknown>;
  /** Signed 128 kbps MP3 preview (about 1 hour). Passed to the member who searched, NEVER stored. */
  previewUrl?: string | null;
  explicit?: boolean | null;
}

export interface ProviderPreview {
  /** Short-lived signed URL. Never stored, never cached (provider terms). */
  url: string;
  expiresInSeconds: number | null;
}

export interface ProviderSyncResult {
  providerReference: string;
  creditsCharged: number | null;
  /** Short-lived master link — used only to create that one piece of content, never stored or reused. */
  downloadUrl: string | null;
  expiresAt: string | null;
  raw: Record<string, unknown>;
}

export interface MusicProvider {
  key: string;
  name: string;
  /** True only when credentials are configured on the server. */
  configured(): boolean;
  health(): Promise<{ ok: boolean; detail?: string }>;
  credits(): Promise<Record<string, unknown>>;
  search(params: { text?: string; genre?: string; mood?: string; theme?: string; artist?: string; vocals?: string; explicit?: boolean; page?: number; limit?: number }): Promise<{ tracks: ProviderTrack[]; total: number | null; raw: Record<string, unknown> }>;
  getTrack(providerTrackId: string): Promise<ProviderTrack | null>;
  getPreview(providerTrackId: string): Promise<ProviderPreview | null>;
  /** Licensed sync for ONE piece of content — called only when a post with music is published. */
  requestSync(providerTrackId: string, opts: { externalExport: boolean }): Promise<ProviderSyncResult>;
}
