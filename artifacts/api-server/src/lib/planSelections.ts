// Learning Plan selections and context-aware duration (owner brief 2026-12-08 "Learning Plan Review, Multiple Study
// Selections, Intelligent Duration").
//
// SELECTIONS: a plan can be about several connected things at once — any number of Bible passages and any number
// of subjects (topics, people, doctrines, concepts). They are ONE learning objective: the organiser searches each,
// merges what it finds into one journey, and keeps every chosen passage. Stored with the plan in focus_ref.selections
// (no new table; older plans simply have none).
//
// DURATION: a realistic length is recommended from the SCOPE of the whole objective — not from the number of items
// alone and never stretched to increase time in the app. The participant can always choose another length.
import { BOOK_BY_CODE } from "./planDiscovery";
import { passageDisplay, type DurationKey, type Passage } from "./studyPlans";

export type Selection = { kind: "passage"; book: string; chapter: number; startVerse?: number; endVerse?: number } | { kind: "subject"; label: string };
export const MAX_SELECTIONS = 20;

/** Only well-formed selections, each once, at most MAX_SELECTIONS. Anything else is dropped (never trusted). */
export function cleanSelections(raw: unknown): Selection[] {
  if (!Array.isArray(raw)) return [];
  const out: Selection[] = [];
  const seen = new Set<string>();
  for (const x of raw as Record<string, unknown>[]) {
    if (!x || typeof x !== "object") continue;
    let s: Selection | null = null;
    if (x.kind === "passage" && typeof x.book === "string" && BOOK_BY_CODE.has(x.book) && Number.isInteger(x.chapter) && (x.chapter as number) > 0 && (x.chapter as number) <= 150) {
      const sv = Number.isInteger(x.startVerse) && (x.startVerse as number) > 0 ? (x.startVerse as number) : undefined;
      const ev = sv && Number.isInteger(x.endVerse) && (x.endVerse as number) >= sv ? (x.endVerse as number) : sv;
      s = { kind: "passage", book: x.book, chapter: x.chapter as number, ...(sv ? { startVerse: sv, endVerse: ev } : {}) };
    } else if (x.kind === "subject" && typeof x.label === "string") {
      const label = x.label.replace(/\s+/g, " ").trim().slice(0, 120);
      if (label.length >= 2) s = { kind: "subject", label };
    }
    if (!s) continue;
    const k = selectionKey(s);
    if (seen.has(k)) continue;
    seen.add(k); out.push(s);
    if (out.length >= MAX_SELECTIONS) break;
  }
  return out;
}
export const selectionKey = (s: Selection) => (s.kind === "passage" ? `p:${passageDisplay(asPassage(s))}` : `s:${s.label.toLowerCase()}`);
export const asPassage = (s: Extract<Selection, { kind: "passage" }>): Passage => ({ book: s.book, chapter: s.chapter, ...(s.startVerse ? { startVerse: s.startVerse, endVerse: s.endVerse ?? s.startVerse } : {}) });
export const selectionLabel = (s: Selection) => (s.kind === "passage" ? passageDisplay(asPassage(s)) : s.label);

// ── Context-aware duration ───────────────────────────────────────────────────────────────────────────────────
export type Scope = "focused" | "moderate" | "extended" | "comprehensive";
export interface DurationOption { durationKey: DurationKey; customDays?: number; days: number }
export interface DurationAdvice {
  scope: Scope;
  options: DurationOption[];
  recommended: DurationOption;
  /** Why, as a code + numbers (the app words it in the person's language). */
  reason: { code: Scope; passages: number; verses: number; chapters: number; subjects: number; sessions: number; broad: boolean; originalLanguage: boolean };
}
const opt = (days: number): DurationOption => {
  const named: [number, DurationKey][] = [[7, "weekly"], [30, "monthly"], [91, "quarterly"], [182, "half_year"], [365, "yearly"]];
  const hit = named.find(([d]) => d === days);
  return hit ? { durationKey: hit[1], days } : { durationKey: "custom", customDays: days, days };
};
// Words that make a subject broad (a doctrine, a whole-Bible theme, a long history) — not a rule, one factor.
// (Everyday words like "creation", "church" or "grace" are NOT broad by themselves — they appear in focused studies too.)
const BROAD = /\b(doctrine|theolog|throughout (the )?(bible|scripture)|from genesis|to revelation|whole bible|entire bible|old and new testament|history of|kingdom of god|kingdom of heaven|salvation|covenants|eschatolog|end times|prophecies|redemption|atonement|trinity|justification|sanctification|law and gospel|biblical worldview|systematic|comprehensive|in depth|survey)/i;
const COMPREHENSIVE = /\b(from genesis to revelation|genesis to revelation|whole bible|entire bible|throughout (the )?(bible|scripture)|old and new testament|complete|comprehensive|every aspect|systematic theology)/i;

/**
 * A realistic length for the WHOLE objective. Factors together: how much Scripture (verses vs chapters), how many
 * distinct subjects, how broad they are (doctrine / whole-Bible), how many sessions the journey has, and whether
 * original-language study is part of it. Several closely related verses never make a long plan by themselves.
 */
export function adviseDuration(inp: { question?: string; selections: Selection[]; sessions?: number; startBook?: string | null; originalLanguage?: boolean }): DurationAdvice {
  const passages = inp.selections.filter((s): s is Extract<Selection, { kind: "passage" }> => s.kind === "passage");
  const subjects = inp.selections.filter((s): s is Extract<Selection, { kind: "subject" }> => s.kind === "subject");
  const verses = passages.reduce((n, p) => n + (p.startVerse ? (p.endVerse ?? p.startVerse) - p.startVerse + 1 : 0), 0);
  const chapters = passages.filter((p) => !p.startVerse).length + (inp.startBook ? 1 : 0);
  const text = [inp.question ?? "", ...subjects.map((s) => s.label)].join(" · ");
  const broad = BROAD.test(text);
  const comprehensive = COMPREHENSIVE.test(text) || !!inp.startBook && broad;
  const sessions = Math.max(0, Math.floor(inp.sessions ?? 0));

  // Weight of the material (in "study units"): a verse is small, a chapter much more, a book a lot; subjects add
  // breadth; the journey's own size counts too. Related verses add little (log-like), so many verses ≠ a year.
  let units = 0;
  units += verses ? 1 + Math.log2(1 + verses) * 0.8 : 0;
  units += chapters * 4;
  units += inp.startBook ? 6 : 0;
  // Connected subjects add breadth, each one less than the last (they're one objective, not several plans).
  units += subjects.length ? 2 + (subjects.length - 1) * 0.6 : 0;
  units += broad ? 6 : 0;
  units += comprehensive ? 8 : 0;
  units += inp.originalLanguage ? 1 : 0;
  units += sessions > 6 ? Math.min(8, (sessions - 6) * 0.35) : 0;
  // A question with nothing else chosen still has some scope.
  if (!inp.selections.length && !inp.startBook && (inp.question ?? "").trim()) units = Math.max(units, broad ? 6 : 3);

  // "Comprehensive" (a year is possible) only when the subject really spans the Bible — never from the count of
  // related verses or subjects alone.
  const byWeight: Scope = units <= 3.5 ? "focused" : units <= 9 ? "moderate" : units <= 17 ? "extended" : "comprehensive";
  const scope: Scope = byWeight === "comprehensive" && !comprehensive ? "extended" : byWeight;
  const ladder: Record<Scope, number[]> = {
    focused: [3, 7, 14],
    moderate: [7, 14, 30],
    extended: [30, 60, 91, 182],
    comprehensive: [91, 182, 365],
  };
  // Recommended: the step that comfortably fits the journey's sessions (about one a day at most), never the longest
  // just because it exists.
  const days = ladder[scope];
  const fits = (d: number) => !sessions || sessions <= d;
  const preferred: Record<Scope, number> = { focused: verses <= 1 && !chapters && !subjects.length ? 3 : 7, moderate: 14, extended: broad ? 60 : 30, comprehensive: 182 };
  const rec = days.find((d) => d >= preferred[scope] && fits(d)) ?? days.find(fits) ?? days[days.length - 1];
  return {
    scope, options: days.map(opt), recommended: opt(rec),
    reason: { code: scope, passages: passages.length, verses, chapters, subjects: subjects.length, sessions, broad, originalLanguage: !!inp.originalLanguage },
  };
}
