import { WEB_APP_URL } from "@/lib/sharing";

// Smart Share Links (owner brief 2026-12-15): one stable HTTPS link per shareable item. These are link identifiers
// that open the exact content INSIDE the app — never a public preview page. Once the website carries the Apple /
// Android verification files and the app declares the domain (both await owner approval), tapping a link opens the
// app directly; until then the link still routes correctly when the app receives it (see app/+native-intent.tsx).
//
// The domain lives in ONE place so it can change before launch without touching callers.
export const SMART_LINK_BASE = WEB_APP_URL;

export type ShareKind = "bible" | "daily-word" | "learning" | "kingdom-stories" | "missions" | "spotlight";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f-]{36}$/i;

/** Bible passage id: BOOK.CHAPTER or BOOK.CHAPTER.START or BOOK.CHAPTER.START-END (e.g. JHN.3.16-18). */
export function biblePassageId(book: string, chapter: number, start?: number | null, end?: number | null) {
  return `${book.toUpperCase()}.${chapter}${start ? `.${start}${end && end > start ? `-${end}` : ""}` : ""}`;
}

export function smartLink(kind: ShareKind, id: string, opts: { translation?: string | null } = {}) {
  const q = opts.translation && ID.test(opts.translation) ? `?t=${encodeURIComponent(opts.translation)}` : "";
  return `${SMART_LINK_BASE}/share/${kind}/${encodeURIComponent(id)}${q}`;
}

/** "/share/<kind>/<id>?t=…" → the app route that shows that content, or null when it isn't a share link. */
export function resolveSharePath(pathWithQuery: string): string | null {
  const [p, query = ""] = pathWithQuery.split("?");
  const m = /^\/?share\/([a-z-]+)\/([^/]+)\/?$/.exec(p);
  if (!m) return null;
  const kind = m[1] as ShareKind;
  let id = "";
  try { id = decodeURIComponent(m[2]); } catch { return "/"; }
  const t = new URLSearchParams(query).get("t");
  switch (kind) {
    case "bible": {
      const b = /^([1-3]?[A-Z]{2,3})\.(\d{1,3})(?:\.(\d{1,3})(?:-(\d{1,3}))?)?$/i.exec(id);
      if (!b) return "/bible";
      const q = new URLSearchParams({ book: b[1].toUpperCase(), chapter: b[2] });
      if (b[3]) { q.set("v", b[3]); q.set("ve", b[4] ?? b[3]); }
      if (t && ID.test(t)) q.set("t", t);
      return `/bible?${q.toString()}`;
    }
    case "daily-word": return "/daily-word";
    case "learning": return UUID.test(id) ? `/lesson/${id}` : "/";
    case "kingdom-stories": return UUID.test(id) ? `/kingdom-stories/${id}` : "/kingdom-stories";
    case "missions": return UUID.test(id) ? `/missions/post/${id}` : "/missions";
    case "spotlight": return UUID.test(id) ? `/missions/profile/${id}` : "/missions/spotlights";
    default: return "/";
  }
}
