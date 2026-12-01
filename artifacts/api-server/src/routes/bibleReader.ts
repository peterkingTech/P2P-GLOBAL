import { Router, type Response } from "express";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";
import {
  CANON, bookByCode, getChapter, searchBible, relatedLessons, licensedTranslations, publicTranslation, BibleError, booksFor,
  subtractRange, rangesOverlap, type HlRange,
} from "../lib/bibleReader";
import { BibleAudioError, chapterAudio } from "../lib/bibleAudio";
import { mayAnnotate, resourceOfHighlightKey } from "../lib/studyResources";

// The Bible reader API (mounted at /bible). Every route needs a signed-in
// caller. Reading routes serve licensed Scripture through lib/bibleReader.ts.
// "/me" routes are the caller's PRIVATE study data — highlights, notes and
// saved passages (migration 207): identity always comes from the token, and
// every query is filtered to that user, so nobody can read or change another
// person's records by sending other ids. Only references are stored, never
// Bible text.

const router = Router();
// RECORDED BIBLE AUDIO (owner 2026-11-19): a chapter's own recording from the translation's audio edition in the
// owner's API.Bible plan — a short-lived streaming link (never stored or cached offline by P2P). 404 = no recording.
//   GET /reader/audio/:translation/:book/:chapter
router.get("/reader/audio/:translation/:book/:chapter", async (req, res) => {
  if (!(await caller(req, res))) return;
  try {
    const book = bookByCode(String(req.params.book)), chapter = Number(req.params.chapter);
    if (!book || !Number.isInteger(chapter) || chapter < 1 || chapter > book.chapters) return err(res, "Unknown chapter", 404);
    const row = (await licensedTranslations()).find((r) => r.translation_code === String(req.params.translation));
    if (!row) return err(res, "That translation isn't available", 404);
    // AO Lab recordings come with the chapter itself; this route serves API.Bible audio editions.
    const a = await chapterAudio(row, book.code, chapter);
    res.setHeader("Cache-Control", "private, no-store");
    return ok(res, a);
  } catch (e) {
    if (e instanceof BibleAudioError) return err(res, e.message, e.status);
    return fail(res, e);
  }
});
const ok = (res: Response, data: unknown) => res.json(data);
const err = (res: Response, message: string, status = 400) => res.status(status).json({ error: message });
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
// "underline" is a style (no fill) for readers who prefer it or need it.
export const HIGHLIGHT_COLORS = ["gold", "green", "blue", "rose", "violet", "underline"] as const;
const MAX_OFFSET = 5000;
/** Optional exact-text offsets (characters in the verse text; end exclusive). */
function readOffsets(body: Record<string, unknown>, sv: number, ev: number): { so: number | null; eo: number | null } | string {
  const parse = (v: unknown) => (v == null || v === "" ? null : Number(v));
  const so = parse(body.startOffset), eo = parse(body.endOffset);
  for (const o of [so, eo]) if (o != null && (!Number.isInteger(o) || o < 0 || o > MAX_OFFSET)) return "Choose the words again";
  if (sv === ev && so != null && eo != null && eo <= so) return "Choose the words again";
  return { so: so === 0 ? null : so, eo };
}
const HL_COLS = "id,translation_code,book_code,chapter,start_verse,end_verse,start_offset,end_offset,color";
const hlRange = (r: Record<string, unknown>): HlRange => ({ sv: r.start_verse as number, so: (r.start_offset as number | null) ?? null, ev: r.end_verse as number, eo: (r.end_offset as number | null) ?? null });
const mapHl = (r: Record<string, unknown>) => ({ id: r.id, color: r.color, startOffset: (r.start_offset as number | null) ?? null, endOffset: (r.end_offset as number | null) ?? null, ...mapRef(r) });
const NOT_READY = new Set(["42703", "42P01", "PGRST204", "PGRST205"]);
const notReady = (e: { code?: string } | null | undefined) => !!e && NOT_READY.has(String(e.code));

async function caller(req: import("express").Request, res: Response) {
  const userId = await verifyCaller(req);
  if (!userId) { err(res, "Please sign in.", 401); return null; }
  return userId;
}
function fail(res: Response, e: unknown) {
  if (e instanceof BibleError) return err(res, e.message, e.status);
  return err(res, "The Bible couldn't be loaded. Please try again.", 500);
}

/** Validates a passage reference against the canon and the licensed translations. */
async function readRef(body: Record<string, unknown>): Promise<{ t: string; book: { code: string; name: string; chapters: number }; chapter: number; sv: number; ev: number } | string> {
  const t = String(body.translationCode ?? "");
  const book = bookByCode(String(body.bookCode ?? ""));
  const chapter = Number(body.chapter), sv = Number(body.startVerse), ev = Number(body.endVerse ?? body.startVerse);
  if (!book) return "Unknown book";
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > book.chapters) return "Unknown chapter";
  if (!Number.isInteger(sv) || !Number.isInteger(ev) || sv < 1 || ev < sv || ev - sv > 199) return "Choose verses in order";
  if (!(await licensedTranslations()).some((r) => r.translation_code === t)) return "That translation isn't available";
  return { t, book, chapter, sv, ev };
}
const refLabel = (bookName: string, chapter: number, sv: number, ev: number) => `${bookName} ${chapter}:${sv}${ev > sv ? `-${ev}` : ""}`;
const mapRef = (r: Record<string, unknown>) => {
  const book = bookByCode(String(r.book_code ?? ""));
  return {
    translationCode: r.translation_code as string, bookCode: r.book_code as string, bookName: book?.name ?? (r.book_code as string),
    chapter: r.chapter as number, startVerse: r.start_verse as number, endVerse: r.end_verse as number,
    reference: book ? refLabel(book.name, r.chapter as number, r.start_verse as number, r.end_verse as number) : "",
  };
};

// ── Reading ──────────────────────────────────────────────────────────────────
router.get("/reader/translations", async (req, res) => {
  if (!(await caller(req, res))) return;
  try { return ok(res, { translations: (await licensedTranslations()).map(publicTranslation) }); } catch (e) { return fail(res, e); }
});
router.get("/reader/books", async (req, res) => {
  if (!(await caller(req, res))) return;
  // ?t=CODE: only the books that translation has (AO Lab ones may be incomplete).
  const t = typeof req.query.t === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(req.query.t) ? req.query.t : "";
  try { return ok(res, { books: t ? await booksFor(t) : CANON }); } catch (e) { return fail(res, e); }
});
router.get("/reader/chapter", async (req, res) => {
  if (!(await caller(req, res))) return;
  const { book, chapter, t } = req.query as { book?: string; chapter?: string; t?: string };
  try { return ok(res, await getChapter(String(book ?? ""), Number(chapter), String(t ?? ""))); } catch (e) { return fail(res, e); }
});
router.get("/reader/search", async (req, res) => {
  if (!(await caller(req, res))) return;
  const { q, t, offset, order, testament, limit } = req.query as { q?: string; t?: string; offset?: string; order?: string; testament?: string; limit?: string };
  // Concordance (2026-11-18): optional Bible order, testament and page size; the defaults are unchanged.
  const opts = { order: order === "canonical" ? "canonical" as const : "relevance" as const, testament: (testament === "ot" || testament === "nt" ? testament : null) as "ot" | "nt" | null, limit: limit ? Number(limit) : 20 };
  try { return ok(res, await searchBible(String(q ?? ""), String(t ?? ""), Number(offset ?? 0), opts)); } catch (e) { return fail(res, e); }
});
router.get("/reader/related", async (req, res) => {
  if (!(await caller(req, res))) return;
  const { book, chapter } = req.query as { book?: string; chapter?: string };
  try { return ok(res, { lessons: await relatedLessons(String(book ?? ""), Number(chapter)) }); } catch (e) { return fail(res, e); }
});

// ── My study data for one chapter (one request when a chapter opens) ────────
router.get("/me/chapter", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const { t, book, chapter } = req.query as { t?: string; book?: string; chapter?: string };
  const b = bookByCode(String(book ?? "")); const ch = Number(chapter);
  if (!b || !Number.isInteger(ch)) return err(res, "Unknown passage");
  const [h, n, s] = await Promise.all([
    db.from("p2p_user_highlights").select(HL_COLS).eq("user_id", userId).eq("book_code", b.code).eq("chapter", ch).eq("translation_code", String(t ?? "")),
    db.from("p2p_user_notes").select("id,title,body,translation_code,book_code,chapter,start_verse,end_verse,updated_at").eq("user_id", userId).eq("book_code", b.code).eq("chapter", ch),
    db.from("p2p_bible_bookmarks").select("id,translation_code,book_code,chapter,start_verse,end_verse").eq("user_id", userId).eq("book_code", b.code).eq("chapter", ch),
  ]);
  if (notReady(h.error) || notReady(n.error) || notReady(s.error)) return ok(res, { available: false, highlights: [], notes: [], bookmarks: [] });
  if (h.error || n.error || s.error) return err(res, "Couldn't load your notes and highlights", 500);
  return ok(res, {
    available: true,
    highlights: (h.data ?? []).map((r) => mapHl(r as Record<string, unknown>)),
    notes: (n.data ?? []).map((r) => ({ id: r.id, title: r.title ?? null, body: r.body, updatedAt: r.updated_at, ...mapRef(r) })),
    bookmarks: (s.data ?? []).map((r) => ({ id: r.id, ...mapRef(r) })),
  });
});

// ── Highlights ───────────────────────────────────────────────────────────────
/**
 * Applies `cut` to the caller's highlights in one chapter/translation: every
 * overlapping highlight is replaced by the part(s) of it outside `cut`
 * (same colour), so neighbouring highlighted words keep their colour.
 * Returns what was removed and the pieces re-created (the app keeps them for Undo).
 */
async function cutHighlights(userId: string, ref: { t: string; book: { code: string; name: string }; chapter: number }, cut: HlRange) {
  const existing = await db.from("p2p_user_highlights").select(HL_COLS).eq("user_id", userId)
    .eq("translation_code", ref.t).eq("book_code", ref.book.code).eq("chapter", ref.chapter);
  if (existing.error) return { error: existing.error } as const;
  const hits = ((existing.data ?? []) as Record<string, unknown>[]).filter((r) => rangesOverlap(hlRange(r), cut));
  const removed = hits.map((r) => mapHl(r));
  if (hits.length) await db.from("p2p_user_highlights").delete().eq("user_id", userId).in("id", hits.map((r) => r.id as string));
  const created: Record<string, unknown>[] = [];
  for (const r of hits) for (const piece of subtractRange(hlRange(r), cut)) {
    const row = await insertHighlight(userId, ref, piece, r.color as string);
    if (row) created.push(row);
  }
  return { removed, created } as const;
}
async function insertHighlight(userId: string, ref: { t: string; book: { code: string; name: string }; chapter: number }, r: HlRange, color: string) {
  const { data } = await db.from("p2p_user_highlights").insert({
    user_id: userId, reference: `${refLabel(ref.book.name, ref.chapter, r.sv, r.ev)} (${ref.t})`, quote: null, color,
    translation_code: ref.t, book_code: ref.book.code, chapter: ref.chapter, start_verse: r.sv, end_verse: r.ev,
    start_offset: r.so, end_offset: r.eo, updated_at: new Date().toISOString(),
  }).select(HL_COLS).single();
  return (data as Record<string, unknown> | null) ?? null;
}

router.post("/me/highlights", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const ref = await readRef(req.body ?? {});
  if (typeof ref === "string") return err(res, ref);
  const off = readOffsets(req.body ?? {}, ref.sv, ref.ev);
  if (typeof off === "string") return err(res, off);
  const color = String(req.body?.color ?? "");
  if (!(HIGHLIGHT_COLORS as readonly string[]).includes(color)) return err(res, "Choose a highlight colour");
  // Exactly the selected text: overlapping highlights keep their parts outside it.
  const range: HlRange = { sv: ref.sv, so: off.so, ev: ref.ev, eo: off.eo };
  const cut = await cutHighlights(userId, ref, range);
  if ("error" in cut) return notReady(cut.error) ? err(res, "Highlights aren't available yet", 503) : err(res, "Couldn't save the highlight", 500);
  const row = await insertHighlight(userId, ref, range, color);
  if (!row) return err(res, "Couldn't save the highlight", 500);
  return ok(res, { ...mapHl(row), replaced: cut.removed, pieces: cut.created.map(mapHl) });
});

// Remove highlighting from exactly the selected text (the rest stays).
router.post("/me/highlights/erase", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const ref = await readRef(req.body ?? {});
  if (typeof ref === "string") return err(res, ref);
  const off = readOffsets(req.body ?? {}, ref.sv, ref.ev);
  if (typeof off === "string") return err(res, off);
  const cut = await cutHighlights(userId, ref, { sv: ref.sv, so: off.so, ev: ref.ev, eo: off.eo });
  if ("error" in cut) return notReady(cut.error) ? err(res, "Highlights aren't available yet", 503) : err(res, "Couldn't remove the highlight", 500);
  return ok(res, { replaced: cut.removed, pieces: cut.created.map(mapHl) });
});

// Undo: delete the given highlights (own Bible highlights only) and re-create the given ones.
router.post("/me/highlights/restore", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const remove = Array.isArray(req.body?.remove) ? (req.body.remove as unknown[]).filter(isUuid).slice(0, 100) : [];
  const add = Array.isArray(req.body?.add) ? (req.body.add as Record<string, unknown>[]).slice(0, 100) : [];
  if (remove.length) await db.from("p2p_user_highlights").delete().eq("user_id", userId).not("book_code", "is", null).in("id", remove);
  const created: Record<string, unknown>[] = [];
  for (const a of add) {
    const ref = await readRef(a);
    if (typeof ref === "string") continue;
    const off = readOffsets(a, ref.sv, ref.ev);
    const color = String(a.color ?? "");
    if (typeof off === "string" || !(HIGHLIGHT_COLORS as readonly string[]).includes(color)) continue;
    const row = await insertHighlight(userId, ref, { sv: ref.sv, so: off.so, ev: ref.ev, eo: off.eo }, color);
    if (row) created.push(row);
  }
  return ok(res, { created: created.map(mapHl) });
});
router.put("/me/highlights/:id", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const color = String(req.body?.color ?? "");
  if (!isUuid(req.params.id)) return err(res, "Not found", 404);
  if (!(HIGHLIGHT_COLORS as readonly string[]).includes(color)) return err(res, "Choose a highlight colour");
  const { data, error } = await db.from("p2p_user_highlights").update({ color, updated_at: new Date().toISOString() })
    .eq("id", req.params.id).eq("user_id", userId).not("book_code", "is", null).select(HL_COLS).maybeSingle();
  if (notReady(error)) return err(res, "Highlights aren't available yet", 503);
  if (error) return err(res, "Couldn't update the highlight", 500);
  if (!data) return err(res, "Not found", 404);
  return ok(res, mapHl(data as Record<string, unknown>));
});
router.delete("/me/highlights/:id", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  if (!isUuid(req.params.id)) return err(res, "Not found", 404);
  const { data, error } = await db.from("p2p_user_highlights").delete().eq("id", req.params.id).eq("user_id", userId).not("book_code", "is", null).select("id");
  if (error) return err(res, "Couldn't remove the highlight", 500);
  if (!data?.length) return err(res, "Not found", 404);
  return ok(res, { removed: true });
});

// ── Highlights in commentaries and Deep Study (2026-12-01) ───────────────────
// The SAME table and colours as Bible highlights, private to the caller. A study row has no book_code (so the Bible
// routes above never see it); its resource is a stable key in translation_code (lib/studyResources.ts
// resourceOfHighlightKey: cmt:<id>:<BOOK>:<chapter|intro> · lex:<Strong's> · dict:<article>), its position is
// block number (start_verse/end_verse) + character offsets, and `quote` keeps the exact highlighted words as the
// text anchor, so the app can re-find a highlight after the resource's text changes — or hide it, never misplace it.
const RHL_COLS = "id,color,start_verse,end_verse,start_offset,end_offset,quote";
const mapRhl = (r: Record<string, unknown>) => ({ id: r.id, color: r.color, startBlock: r.start_verse, endBlock: r.end_verse,
  startOffset: r.start_offset, endOffset: r.end_offset, quote: (r.quote as string | null) ?? "" });
function readResourceKey(v: unknown): { key: string; annotatable: boolean } | null {
  const key = typeof v === "string" ? v : "";
  const res = resourceOfHighlightKey(key);
  return res ? { key, annotatable: mayAnnotate(res) } : null;
}
router.get("/me/resource-highlights", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const k = readResourceKey(req.query.key);
  if (!k) return err(res, "Unknown resource");
  if (!k.annotatable) return ok(res, { available: true, annotatable: false, highlights: [] });
  const { data, error } = await db.from("p2p_user_highlights").select(RHL_COLS).eq("user_id", userId).is("book_code", null).eq("translation_code", k.key);
  if (notReady(error)) return ok(res, { available: false, annotatable: true, highlights: [] });
  if (error) return err(res, "Couldn't load your highlights", 500);
  return ok(res, { available: true, annotatable: true, highlights: (data ?? []).map((r) => mapRhl(r as Record<string, unknown>)) });
});
// One change = remove these (own, same resource) and add those — highlight, recolour, erase and Undo all use it.
router.post("/me/resource-highlights/apply", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const k = readResourceKey(req.body?.key);
  if (!k) return err(res, "Unknown resource");
  if (!k.annotatable) return err(res, "This resource can't be highlighted.", 403);
  const label = String(req.body?.label ?? "").trim().slice(0, 200) || k.key;
  const remove = Array.isArray(req.body?.remove) ? (req.body.remove as unknown[]).filter(isUuid).slice(0, 200) : [];
  const add: Record<string, unknown>[] = [];
  for (const a of (Array.isArray(req.body?.add) ? (req.body.add as Record<string, unknown>[]) : []).slice(0, 200)) {
    const sb = Number(a.startBlock), eb = Number(a.endBlock), so = Number(a.startOffset), eo = Number(a.endOffset);
    const color = String(a.color ?? ""), quote = String(a.quote ?? "").slice(0, 4000);
    const okNums = [sb, eb, so, eo].every((n) => Number.isInteger(n) && n >= 0 && n <= 10_000_000) && (sb < eb || (sb === eb && so < eo));
    if (!okNums || !(HIGHLIGHT_COLORS as readonly string[]).includes(color) || !quote.trim()) return err(res, "Choose some text and a highlight colour");
    add.push({ user_id: userId, reference: label, quote, color, translation_code: k.key, book_code: null, chapter: null,
      start_verse: sb, end_verse: eb, start_offset: so, end_offset: eo, updated_at: new Date().toISOString() });
  }
  if (remove.length) {
    const del = await db.from("p2p_user_highlights").delete().eq("user_id", userId).is("book_code", null).eq("translation_code", k.key).in("id", remove);
    if (del.error) return notReady(del.error) ? err(res, "Highlights aren't available yet", 503) : err(res, "Couldn't change the highlight", 500);
  }
  if (!add.length) return ok(res, { created: [] });
  const { data, error } = await db.from("p2p_user_highlights").insert(add).select(RHL_COLS);
  if (error) return notReady(error) ? err(res, "Highlights aren't available yet", 503) : err(res, "Couldn't save the highlight", 500);
  return ok(res, { created: (data ?? []).map((r) => mapRhl(r as Record<string, unknown>)) });
});

// ── Notes ────────────────────────────────────────────────────────────────────
const NOTE_COLS = "id,title,body,translation_code,book_code,chapter,start_verse,end_verse,updated_at";
const mapNote = (r: Record<string, unknown>) => ({ id: r.id, title: (r.title as string | null) ?? null, body: r.body, updatedAt: r.updated_at, ...mapRef(r) });
function noteText(body: Record<string, unknown>): { title: string | null; text: string } | string {
  const text = String(body.body ?? "").trim();
  const title = String(body.title ?? "").trim() || null;
  if (!text) return "Write something first";
  if (text.length > 10_000) return "That note is too long";
  if (title && title.length > 200) return "That title is too long";
  return { title, text };
}
router.post("/me/notes", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const ref = await readRef(req.body ?? {});
  if (typeof ref === "string") return err(res, ref);
  const n = noteText(req.body ?? {});
  if (typeof n === "string") return err(res, n);
  const { data, error } = await db.from("p2p_user_notes").insert({
    user_id: userId, title: n.title, body: n.text, translation_code: ref.t, book_code: ref.book.code, chapter: ref.chapter,
    start_verse: ref.sv, end_verse: ref.ev, updated_at: new Date().toISOString(),
  }).select(NOTE_COLS).single();
  if (notReady(error)) return err(res, "Bible notes aren't available yet", 503);
  if (error || !data) return err(res, "Couldn't save the note", 500);
  return ok(res, mapNote(data));
});
router.put("/me/notes/:id", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  if (!isUuid(req.params.id)) return err(res, "Not found", 404);
  const n = noteText(req.body ?? {});
  if (typeof n === "string") return err(res, n);
  const { data, error } = await db.from("p2p_user_notes").update({ title: n.title, body: n.text, updated_at: new Date().toISOString() })
    .eq("id", req.params.id).eq("user_id", userId).not("book_code", "is", null).select(NOTE_COLS).maybeSingle();
  if (notReady(error)) return err(res, "Bible notes aren't available yet", 503);
  if (error) return err(res, "Couldn't save the note", 500);
  if (!data) return err(res, "Not found", 404);
  return ok(res, mapNote(data));
});
router.delete("/me/notes/:id", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  if (!isUuid(req.params.id)) return err(res, "Not found", 404);
  const { data, error } = await db.from("p2p_user_notes").delete().eq("id", req.params.id).eq("user_id", userId).not("book_code", "is", null).select("id");
  if (error) return err(res, "Couldn't delete the note", 500);
  if (!data?.length) return err(res, "Not found", 404);
  return ok(res, { removed: true });
});

// ── Saved passages ───────────────────────────────────────────────────────────
router.post("/me/bookmarks", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const ref = await readRef(req.body ?? {});
  if (typeof ref === "string") return err(res, ref);
  const row = { user_id: userId, translation_code: ref.t, book_code: ref.book.code, chapter: ref.chapter, start_verse: ref.sv, end_verse: ref.ev };
  const COLS = "id,translation_code,book_code,chapter,start_verse,end_verse";
  // Saving the same passage twice returns the existing row (unique per range).
  const find = () => db.from("p2p_bible_bookmarks").select(COLS).eq("user_id", userId).eq("translation_code", ref.t)
    .eq("book_code", ref.book.code).eq("chapter", ref.chapter).eq("start_verse", ref.sv).eq("end_verse", ref.ev).maybeSingle();
  const existing = await find();
  if (notReady(existing.error)) return err(res, "Saved passages aren't available yet", 503);
  if (existing.data) return ok(res, { id: existing.data.id, ...mapRef(existing.data) });
  let { data, error } = await db.from("p2p_bible_bookmarks").insert(row).select(COLS).single();
  if (error?.code === "23505") ({ data, error } = await find());   // saved by a parallel request
  if (notReady(error)) return err(res, "Saved passages aren't available yet", 503);
  if (error || !data) return err(res, "Couldn't save the passage", 500);
  return ok(res, { id: data.id, ...mapRef(data) });
});
router.delete("/me/bookmarks/:id", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  if (!isUuid(req.params.id)) return err(res, "Not found", 404);
  const { data, error } = await db.from("p2p_bible_bookmarks").delete().eq("id", req.params.id).eq("user_id", userId).select("id");
  if (notReady(error)) return err(res, "Saved passages aren't available yet", 503);
  if (error) return err(res, "Couldn't remove the saved passage", 500);
  if (!data?.length) return err(res, "Not found", 404);
  return ok(res, { removed: true });
});

// ── My study library (paged) ─────────────────────────────────────────────────
router.get("/me/library", async (req, res) => {
  const userId = await caller(req, res); if (!userId) return;
  const kind = String(req.query.kind ?? "notes");
  const offset = Math.max(0, Math.min(10_000, Number(req.query.offset ?? 0) | 0));
  const PAGE = 30;
  const q = kind === "highlights"
    ? db.from("p2p_user_highlights").select(`${HL_COLS},updated_at,created_at`).eq("user_id", userId).not("book_code", "is", null).order("created_at", { ascending: false })
    : kind === "saved"
      ? db.from("p2p_bible_bookmarks").select("id,translation_code,book_code,chapter,start_verse,end_verse,created_at").eq("user_id", userId).order("created_at", { ascending: false })
      : kind === "notes"
        ? db.from("p2p_user_notes").select(NOTE_COLS).eq("user_id", userId).not("book_code", "is", null).order("updated_at", { ascending: false })
        : null;
  if (!q) return err(res, "Unknown list");
  const { data, error } = await q.range(offset, offset + PAGE);
  if (notReady(error)) return ok(res, { available: false, items: [], hasMore: false });
  if (error) return err(res, "Couldn't load your library", 500);
  const rows = (data ?? []) as Record<string, unknown>[];
  const items = rows.slice(0, PAGE).map((r) => kind === "notes" ? mapNote(r) : kind === "highlights" ? mapHl(r) : { id: r.id, ...mapRef(r) });
  return ok(res, { available: true, items, hasMore: rows.length > PAGE });
});

export default router;
