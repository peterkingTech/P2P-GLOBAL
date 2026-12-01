// Highlights in commentaries and Deep Study (2026-12-01) — the SAME highlights as the Bible reader, extended:
// same table (p2p_user_highlights), same colours (HIGHLIGHT_COLORS / highlightPalette), same range model
// (lib/bibleRanges — a resource's paragraph is a numbered "block", exactly as a chapter's verse is).
//
//   key   — the resource, stable across screens: cmt:<commentary>:<BOOK>:<chapter|intro> · lex:<Strong's> · dict:<article>
//   block — a stable paragraph number inside that resource (the screen decides it; see commentaryBlockNo)
//   quote — the exact highlighted words, the TEXT ANCHOR: when the resource's text changes, a highlight is re-found
//           by its words, and hidden (never drawn in the wrong place) when its words are gone.
// Private to the person: the server only ever reads and writes the caller's own rows.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiRequest } from "@/lib/apiClient";
import { rangeText, type StoredHighlight, type TextRange } from "@/lib/bibleRanges";
import type { HighlightColor } from "@/lib/bibleReaderApi";

export interface Block { no: number; text: string }
export interface ResourceHighlight { id: string; color: HighlightColor; startBlock: number; endBlock: number; startOffset: number; endOffset: number; quote: string }
export interface NewResourceHighlight { color: HighlightColor; startBlock: number; endBlock: number; startOffset: number; endOffset: number; quote: string }

// ── Keys ─────────────────────────────────────────────────────────────────────
export const commentaryKey = (commentaryId: string, book: string, chapter: number | "intro") => `cmt:${commentaryId}:${book}:${chapter}`;
export const lexiconKey = (strongs: string) => `lex:${strongs.toUpperCase()}`;
export const dictionaryKey = (articleId: string) => `dict:${articleId}`;
/** A commentary paragraph's stable number: the chapter introduction is 0–999, a section starting at verse v is
 *  v×1000 + its paragraph. The commentary reader and Deep Study's Commentaries tab number the same text the same way,
 *  so a highlight made in one is in place in the other. */
export const commentaryBlockNo = (sectionStartVerse: number | null, paragraph: number) => (sectionStartVerse ?? 0) * 1000 + paragraph;

// ── Pure logic (tests/resourceHighlights.test.mjs) ───────────────────────────
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const cmp = (a: { verse: number; offset: number }, b: { verse: number; offset: number }) => (a.verse - b.verse) || (a.offset - b.offset);
export const toRange = (h: { startBlock: number; endBlock: number; startOffset: number; endOffset: number }): TextRange =>
  ({ start: { verse: h.startBlock, offset: h.startOffset }, end: { verse: h.endBlock, offset: h.endOffset } });
/** In the shape lib/bibleRanges draws (verseRuns). */
export const toStored = (h: ResourceHighlight): StoredHighlight & { id: string } =>
  ({ id: h.id, color: h.color, startVerse: h.startBlock, endVerse: h.endBlock, startOffset: h.startOffset, endOffset: h.endOffset });
const asVerses = (blocks: Block[]) => blocks.map((b) => ({ verse: b.no, text: b.text }));
/** The exact words of a range in these blocks (whitespace normalised — the anchor's form). */
export const textOf = (blocks: Block[], r: TextRange) => rangeText(asVerses(blocks), r);

/**
 * Puts each saved highlight where its words are NOW: kept when the text at its position still matches its anchor;
 * otherwise found again by its words (the same paragraph first, then the nearest); otherwise hidden.
 * `complete: false` — the screen shows only part of the resource (Deep Study: a few verses): a highlight whose
 * paragraph isn't shown is simply out of view (not counted as hidden), and words are only re-found inside the
 * highlight's own paragraph, so a highlight can never jump onto other text that happens to have the same words.
 */
export function placeHighlights(saved: ResourceHighlight[], blocks: Block[], opts: { complete?: boolean } = {}): { placed: ResourceHighlight[]; hidden: number } {
  const complete = opts.complete !== false;
  const byNo = new Map(blocks.map((b) => [b.no, b]));
  const placed: ResourceHighlight[] = [];
  let hidden = 0;
  for (const h of saved) {
    const q = norm(h.quote);
    const s = byNo.get(h.startBlock), e = byNo.get(h.endBlock);
    if (!complete && !s) continue;   // out of view on this screen
    if (!q) { hidden++; continue; }
    if (s && e && h.endOffset <= e.text.length && h.startOffset <= s.text.length && norm(textOf(blocks, toRange(h))) === q) { placed.push(h); continue; }
    // Re-find the words (a highlight inside one paragraph; ones spanning paragraphs are only kept where they were).
    const pattern = new RegExp(q.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
    const order = complete ? [...blocks].sort((a, b) => Math.abs(a.no - h.startBlock) - Math.abs(b.no - h.startBlock)) : (s ? [s] : []);
    let found: ResourceHighlight | null = null;
    for (const b of order) {
      const m = pattern.exec(b.text);
      if (m) { found = { ...h, startBlock: b.no, endBlock: b.no, startOffset: m.index, endOffset: m.index + m[0].length }; break; }
    }
    if (found) placed.push(found); else hidden++;
  }
  return { placed, hidden };
}

/** The parts of `r` outside `cut` (0, 1 or 2 ranges). */
export function subtract(r: TextRange, cut: TextRange): TextRange[] {
  if (cmp(cut.end, r.start) <= 0 || cmp(cut.start, r.end) >= 0) return [r];
  const out: TextRange[] = [];
  if (cmp(r.start, cut.start) < 0) out.push({ start: r.start, end: cut.start });
  if (cmp(cut.end, r.end) < 0) out.push({ start: cut.end, end: r.end });
  return out;
}
const overlaps = (a: TextRange, b: TextRange) => cmp(a.start, b.end) < 0 && cmp(b.start, a.end) < 0;

/**
 * One change to the highlights of a resource, as the Bible reader does it: the selection gets `color` (or loses
 * highlighting when null); older highlights keep their parts outside the selection, in their own colour.
 * Returns what to remove and add (sent as one request) — and its exact inverse for Undo.
 */
export function planChange(current: ResourceHighlight[], sel: TextRange, color: HighlightColor | null, blocks: Block[]) {
  const hits = current.filter((h) => overlaps(toRange(h), sel));
  const piece = (r: TextRange, c: HighlightColor): NewResourceHighlight | null => {
    const quote = textOf(blocks, r);
    return quote ? { color: c, startBlock: r.start.verse, endBlock: r.end.verse, startOffset: r.start.offset, endOffset: r.end.offset, quote } : null;
  };
  const add: NewResourceHighlight[] = [];
  for (const h of hits) for (const r of subtract(toRange(h), sel)) { const p = piece(r, h.color); if (p) add.push(p); }
  if (color) { const p = piece(sel, color); if (p) add.push(p); }
  return { remove: hits.map((h) => h.id), add, restore: hits.map(({ id: _id, ...rest }) => rest as NewResourceHighlight) };
}

// ── Server (the caller's own highlights only) ────────────────────────────────
const call = <T,>(path: string, init?: RequestInit) => apiRequest<T>(path, init, {
  fallbackError: "Something went wrong. Please try again.", offlineError: "You're offline — your highlights will be here when you're back online.",
});
const cacheKey = (userId: string, key: string) => `rhl:v1:${userId}:${key}`;   // per account: another account on this phone never sees them

export interface ResourceHighlightsState { annotatable: boolean; available: boolean; highlights: ResourceHighlight[]; offline?: boolean }
/** The person's highlights in one resource; the last copy on this phone (this account only) when offline. */
export async function loadResourceHighlights(userId: string, key: string): Promise<ResourceHighlightsState> {
  try {
    const r = await call<ResourceHighlightsState>(`/bible/me/resource-highlights?key=${encodeURIComponent(key)}`);
    AsyncStorage.setItem(cacheKey(userId, key), JSON.stringify(r)).catch(() => {});
    return r;
  } catch (e) {
    try {
      const raw = await AsyncStorage.getItem(cacheKey(userId, key));
      if (raw) return { ...(JSON.parse(raw) as ResourceHighlightsState), offline: true };
    } catch { /* no copy */ }
    throw e;
  }
}
/** Removes `remove` (own, this resource) and adds `add` in one request; returns the new rows. */
export async function applyResourceHighlights(userId: string, key: string, label: string, remove: string[], add: NewResourceHighlight[]) {
  const r = await call<{ created: ResourceHighlight[] }>("/bible/me/resource-highlights/apply", { method: "POST", body: JSON.stringify({ key, label, remove, add }) });
  AsyncStorage.removeItem(cacheKey(userId, key)).catch(() => {});
  return r.created;
}
