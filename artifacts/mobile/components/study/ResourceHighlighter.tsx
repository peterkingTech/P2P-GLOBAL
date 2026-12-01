import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type TextStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { useAuth } from "@/contexts/AuthContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { HIGHLIGHT_COLORS, highlightPalette, type HighlightColor } from "@/lib/bibleReaderApi";
import { phraseRange, sentenceRange, tokenize, verseRuns, wordRange, type TextRange, type Token } from "@/lib/bibleRanges";
import {
  applyResourceHighlights, loadResourceHighlights, placeHighlights, planChange, toRange, toStored,
  type Block, type NewResourceHighlight, type ResourceHighlight,
} from "@/lib/resourceHighlights";

// Highlighting for commentaries and Deep Study (2026-12-01): the Bible reader's highlighting, extended — same
// colours, same exact-word selection (tap a paragraph, then a word, then a second word for a phrase), same
// "same colour again removes it", same Undo. One action bar per screen (HighlightBarHost); each resource keeps its
// own private highlights (lib/resourceHighlights). A resource whose terms forbid annotation shows plain text.

/** `partial`: the screen shows only part of the resource (Deep Study's selected verses) — see placeHighlights. */
export interface HighlightSource { key: string; label: string; blocks: Block[]; partial?: boolean }
/** A piece of a paragraph with its own look (italics, a link) — highlighting is drawn on top, links keep working. */
export interface TextPart { text: string; style?: StyleProp<TextStyle>; onPress?: () => void; accessibilityRole?: "link" }

const INLINE_BUTTON_ROLE = Platform.OS === "web" ? undefined : ("button" as const);
const BarCtx = createContext<((bar: React.ReactNode) => void) | null>(null);

/** Hosts the one highlight bar of a screen, above everything (and above the Listen player). */
export function HighlightBarHost({ children }: { children: React.ReactNode }) {
  const [bar, setBar] = useState<React.ReactNode>(null);
  return (
    <BarCtx.Provider value={setBar}>
      <View style={{ flex: 1 }}>
        {children}
        {bar}
      </View>
    </BarCtx.Provider>
  );
}

type Sel = { key: string; range: TextRange };
type Undo = { key: string; label: string; remove: string[]; add: NewResourceHighlight[]; text: string };

export function useResourceHighlighter(sources: HighlightSource[], opts: { onJump?: (key: string, block: number) => void } = {}) {
  const { profile } = useAuth();
  const { colors: c, resolvedMode } = useTheme();
  const insets = useSafeAreaInsets();
  const setBar = useContext(BarCtx);
  const palette = useMemo(() => highlightPalette(resolvedMode), [resolvedMode]);
  const s = useMemo(() => makeStyles(c), [c]);
  const userId = profile?.id ?? null;
  const keys = sources.map((x) => x.key).join("|");

  // Saved highlights per resource; null = not loaded (or not signed in) → plain text.
  const [saved, setSaved] = useState<Record<string, { annotatable: boolean; list: ResourceHighlight[] }>>({});
  useEffect(() => {
    if (!userId) return;
    let off = false;
    for (const src of sources) {
      if (saved[src.key]) continue;
      loadResourceHighlights(userId, src.key)
        .then((r) => { if (!off) setSaved((m) => ({ ...m, [src.key]: { annotatable: r.annotatable && r.available, list: r.highlights } })); })
        .catch(() => { /* offline with no copy: plain text, no highlighting this time */ });
    }
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, keys]);

  const byKey = useMemo(() => new Map(sources.map((x) => [x.key, x])), [sources]);
  // Each highlight where its words are now (text anchors); the ones whose words are gone are hidden, counted.
  const placed = useMemo(() => {
    const out = new Map<string, { list: ResourceHighlight[]; hidden: number }>();
    for (const src of sources) {
      const sv = saved[src.key];
      if (!sv) continue;
      const r = sv.annotatable ? placeHighlights(sv.list, src.blocks, { complete: !src.partial }) : { placed: [], hidden: 0 };
      out.set(src.key, { list: r.placed, hidden: r.hidden });
    }
    return out;
  }, [sources, saved]);

  const [sel, setSel] = useState<Sel | null>(null);
  const anchor = useRef<{ key: string; no: number; t: Token } | null>(null);
  const [active, setActive] = useState<Set<string>>(new Set());   // paragraphs shown word by word (tapped ones only)
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setSel(null); anchor.current = null; setActive(new Set()); }, [keys]);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const can = (key: string) => !!saved[key]?.annotatable;
  const lengthOf = (key: string) => (no: number) => byKey.get(key)?.blocks.find((b) => b.no === no)?.text.length ?? 0;
  const activate = (key: string, no: number) => setActive((a) => (a.has(`${key}#${no}`) ? a : new Set(a).add(`${key}#${no}`)));
  const clear = () => { setSel(null); anchor.current = null; };

  const tapBlock = (key: string, no: number) => {
    if (!can(key)) return;
    const len = lengthOf(key)(no);
    activate(key, no);
    // With a selection already in this resource, a tap on another paragraph stretches it to cover that paragraph.
    if (sel && sel.key === key && no !== sel.range.start.verse) {
      const a = sel.range.start.verse < no ? sel.range.start : { verse: no, offset: 0 };
      const b = sel.range.start.verse < no ? { verse: no, offset: len } : sel.range.end;
      setSel({ key, range: { start: a, end: b } }); anchor.current = null; return;
    }
    setSel({ key, range: { start: { verse: no, offset: 0 }, end: { verse: no, offset: len } } }); anchor.current = null;
  };
  const tapWord = (key: string, no: number, t: Token) => {
    const a = anchor.current;
    if (a && a.key === key && sel?.key === key) { setSel({ key, range: phraseRange({ verse: a.no, t: a.t }, { verse: no, t }) }); anchor.current = null; return; }
    // A word inside a saved highlight selects that highlight (to recolour or remove it) — unless it is already selected.
    const hit = (placed.get(key)?.list ?? []).find((h) => { const r = toRange(h); return (no > r.start.verse || (no === r.start.verse && t.start >= r.start.offset)) && (no < r.end.verse || (no === r.end.verse && t.end <= r.end.offset)); });
    if (hit && !(sel && sel.key === key && sameRange(sel.range, toRange(hit)))) { setSel({ key, range: toRange(hit) }); anchor.current = null; return; }
    anchor.current = { key, no, t };
    setSel({ key, range: wordRange(no, t) });
  };

  const selHighlight = sel ? (placed.get(sel.key)?.list ?? []).find((h) => sameRange(toRange(h), sel.range)) ?? null : null;
  const anyInSel = sel ? (placed.get(sel.key)?.list ?? []).some((h) => overlap(toRange(h), sel.range)) : false;

  const run = useCallback(async (key: string, remove: string[], add: NewResourceHighlight[], undoOf: { remove: (created: ResourceHighlight[]) => string[]; add: NewResourceHighlight[] } | null, text: string) => {
    if (!userId) return;
    const src = byKey.get(key); if (!src) return;
    setBusy(true);
    try {
      const created = await applyResourceHighlights(userId, key, src.label, remove, add);
      setSaved((m) => { const cur = m[key]; if (!cur) return m; return { ...m, [key]: { ...cur, list: [...cur.list.filter((h) => !remove.includes(h.id)), ...created] } }; });
      clear();
      if (undoOf) {
        setUndo({ key, label: src.label, remove: undoOf.remove(created), add: undoOf.add, text });
        if (undoTimer.current) clearTimeout(undoTimer.current);
        undoTimer.current = setTimeout(() => setUndo(null), 6000);
      } else setUndo(null);
    } catch (e) {
      setFlash((e as Error)?.message || "Couldn't save the highlight."); setTimeout(() => setFlash(null), 3500);
    } finally { setBusy(false); }
  }, [userId, byKey]);

  const onColor = (color: HighlightColor) => {
    if (!sel) return;
    const src = byKey.get(sel.key); if (!src) return;
    const current = placed.get(sel.key)?.list ?? [];
    const plan = planChange(current, sel.range, selHighlight && selHighlight.color === color ? null : color, src.blocks);
    const removing = selHighlight && selHighlight.color === color;
    void run(sel.key, plan.remove, plan.add, { remove: (created) => created.map((x) => x.id), add: plan.restore }, removing ? "Highlight removed" : color === "underline" ? "Underlined" : "Highlighted");
  };
  const onErase = () => {
    if (!sel) return;
    const src = byKey.get(sel.key); if (!src) return;
    const plan = planChange(placed.get(sel.key)?.list ?? [], sel.range, null, src.blocks);
    void run(sel.key, plan.remove, plan.add, { remove: (created) => created.map((x) => x.id), add: plan.restore }, "Highlight removed");
  };
  const onUndo = () => { if (undo) void run(undo.key, undo.remove, undo.add, null, ""); };
  const toSentence = () => {
    if (!sel) return;
    const src = byKey.get(sel.key); if (!src) return;
    setSel({ key: sel.key, range: sentenceRange(src.blocks.map((b) => ({ verse: b.no, text: b.text })), sel.range.start) }); anchor.current = null;
  };
  const toParagraph = () => {
    if (!sel) return;
    setSel({ key: sel.key, range: { start: { verse: sel.range.start.verse, offset: 0 }, end: { verse: sel.range.end.verse, offset: lengthOf(sel.key)(sel.range.end.verse) } } }); anchor.current = null;
  };
  // Next highlight (in reading order across this screen's resources), for screens that can scroll to it.
  const all = sources.flatMap((x) => (placed.get(x.key)?.list ?? []).map((h) => ({ key: x.key, h }))).sort((a, b) => (a.key === b.key ? a.h.startBlock - b.h.startBlock : 0));
  const jumpIdx = useRef(-1);
  const jumpNext = opts.onJump && all.length ? () => { jumpIdx.current = (jumpIdx.current + 1) % all.length; const x = all[jumpIdx.current]; opts.onJump!(x.key, x.h.startBlock); } : null;
  const hidden = sources.reduce((n, x) => n + (placed.get(x.key)?.hidden ?? 0), 0);

  // ── Drawing a paragraph (the Bible reader's look: solid fill + dark ink, or underline; dotted selection wash) ──
  const selectionWash = withAlpha(c.accentGreen, resolvedMode === "dark" ? 0.32 : 0.2);
  const runStyle = (r: { color: string | null; selected: boolean }) => {
    const p = r.color ? (palette as Record<string, { wash: string; swatch: string; ink: string }>)[r.color] ?? palette.gold : null;
    return [
      p && r.color !== "underline" ? { backgroundColor: p.wash, color: p.ink } : null,
      r.color === "underline" ? { textDecorationLine: "underline" as const, textDecorationColor: p?.swatch } : null,
      r.selected ? { backgroundColor: selectionWash, textDecorationLine: "underline" as const, textDecorationStyle: "dotted" as const, textDecorationColor: c.accentGreen } : null,
    ];
  };

  /** One paragraph of a resource, with its highlights; tappable for highlighting when the resource allows it. */
  const renderBlock = (key: string, no: number, style: StyleProp<TextStyle>, parts?: TextPart[]) => {
    const block = byKey.get(key)?.blocks.find((b) => b.no === no);
    const text = block?.text ?? "";
    const plainParts = parts ?? [{ text }];
    if (!can(key)) {
      return <Text style={style}>{plainParts.map((p, i) => <Text key={i} style={p.style} onPress={p.onPress} accessibilityRole={p.accessibilityRole}>{p.text}</Text>)}</Text>;
    }
    const list = (placed.get(key)?.list ?? []).map(toStored);
    const runs = verseRuns(no, text, list, sel && sel.key === key ? sel.range : null, lengthOf(key));
    if (active.has(`${key}#${no}`)) {
      // Word by word (this paragraph was tapped): tap a word, then another for a phrase.
      const toks = tokenize(text);
      return (
        <Text style={style}>
          {runs.map((r) => toks.filter((t) => t.end > r.start && t.start < r.end).map((t) => (
            <Text key={`${r.start}-${t.start}`} style={runStyle(r)} suppressHighlighting onPress={t.word ? () => tapWord(key, no, t) : undefined}
              accessibilityRole={t.word ? INLINE_BUTTON_ROLE : undefined} accessibilityLabel={t.word ? t.text : undefined}>
              {text.slice(Math.max(t.start, r.start), Math.min(t.end, r.end))}
            </Text>
          )))}
        </Text>
      );
    }
    // Whole paragraph (light: a few spans); its parts keep their own look and links.
    let at = 0;
    const spans: React.ReactNode[] = [];
    for (const [pi, p] of plainParts.entries()) {
      const ps = at, pe = at + p.text.length; at = pe;
      for (const r of runs) {
        const a = Math.max(ps, r.start), b = Math.min(pe, r.end);
        if (a >= b) continue;
        spans.push(<Text key={`${pi}-${a}`} style={[p.style, ...runStyle(r)]} onPress={p.onPress} accessibilityRole={p.accessibilityRole}>{text.slice(a, b)}</Text>);
      }
    }
    return (
      <Text style={style} onPress={() => tapBlock(key, no)} suppressHighlighting accessibilityHint="Tap to select this paragraph for highlighting">
        {spans}
      </Text>
    );
  };

  // ── The bar (one per screen, at the bottom) ──
  const selSrc = sel ? byKey.get(sel.key) : null;
  const barEl = (sel || undo || flash || (hidden > 0 && !sel)) ? (
    <View style={[s.bar, { bottom: insets.bottom + 12 }]} pointerEvents="box-none">
      <View style={s.panel}>
        {flash ? <Text style={s.flash}>{flash}</Text> : null}
        {sel ? (
          <>
            <View style={s.head}>
              <Text style={s.headText} numberOfLines={1}>{selSrc?.label ?? ""}</Text>
              <TouchableOpacity onPress={clear} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}><Ionicons name="close" size={20} color={c.textMid} /></TouchableOpacity>
            </View>
            <View style={s.swatches}>
              {HIGHLIGHT_COLORS.map((col) => {
                const on = selHighlight?.color === col;
                return (
                  <TouchableOpacity key={col} onPress={() => onColor(col)} disabled={busy} style={s.swatchHit} accessibilityRole="button" accessibilityState={{ selected: on }}
                    accessibilityLabel={on ? `Remove ${palette[col].label} highlight` : `Highlight ${palette[col].label}`}>
                    {col === "underline" ? (
                      <View style={[s.swatch, s.swatchClear, on && s.swatchActive]}><Text style={[s.uGlyph, { color: palette.underline.swatch }]}>U</Text></View>
                    ) : (
                      <View style={[s.swatch, { backgroundColor: palette[col].swatch }, on && s.swatchActive]}>{on ? <Ionicons name="close" size={14} color="#fff" /> : null}</View>
                    )}
                  </TouchableOpacity>
                );
              })}
              {!selHighlight && anyInSel ? (
                <TouchableOpacity onPress={onErase} disabled={busy} style={s.swatchHit} accessibilityRole="button" accessibilityLabel="Remove highlighting from the selected text">
                  <View style={[s.swatch, s.swatchClear]}><Ionicons name="remove" size={16} color={c.textMid} /></View>
                </TouchableOpacity>
              ) : null}
            </View>
            <View style={s.row}>
              <Chip c={c} s={s} icon="text-outline" label="Sentence" onPress={toSentence} />
              <Chip c={c} s={s} icon="reorder-four-outline" label="Paragraph" onPress={toParagraph} />
              {jumpNext ? <Chip c={c} s={s} icon="arrow-down-circle-outline" label={`Next highlight (${all.length})`} onPress={() => { clear(); jumpNext(); }} /> : null}
            </View>
          </>
        ) : undo ? (
          <View style={s.head}>
            <Text style={s.headText}>{undo.text}</Text>
            <TouchableOpacity onPress={onUndo} disabled={busy} accessibilityRole="button"><Text style={s.undo}>Undo</Text></TouchableOpacity>
          </View>
        ) : hidden > 0 ? (
          <View style={s.head}>
            <Text style={s.note}>{hidden === 1 ? "1 of your highlights isn't shown: its words are no longer in this text." : `${hidden} of your highlights aren't shown: their words are no longer in this text.`}</Text>
          </View>
        ) : null}
      </View>
    </View>
  ) : null;

  // Hand the bar to the screen's host (one bar per screen, whatever the number of resources on it).
  // Only stable values here (`saved` changes only on load/save): `sources` is rebuilt by the screen on every render.
  useEffect(() => { setBar?.(barEl); }, [setBar, saved, sel, undo, flash, busy, hidden, palette, selHighlight?.id, anyInSel, all.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { setBar?.(null); }, [setBar]);

  return { renderBlock, annotatable: (key: string) => can(key), count: all.length, jumpNext, bar: setBar ? null : barEl };
}

const sameRange = (a: TextRange, b: TextRange) => a.start.verse === b.start.verse && a.start.offset === b.start.offset && a.end.verse === b.end.verse && a.end.offset === b.end.offset;
const overlap = (a: TextRange, b: TextRange) => {
  const cmp = (x: { verse: number; offset: number }, y: { verse: number; offset: number }) => (x.verse - y.verse) || (x.offset - y.offset);
  return cmp(a.start, b.end) < 0 && cmp(b.start, a.end) < 0;
};

function Chip({ c, s, icon, label, onPress }: { c: AppColors; s: ReturnType<typeof makeStyles>; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} style={s.chip} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={15} color={c.textDark} /><Text style={s.chipText}>{label}</Text>
    </TouchableOpacity>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    bar: { position: "absolute", left: 12, right: 12, alignItems: "center", zIndex: 50, elevation: 50 },
    panel: { width: "100%", maxWidth: 560, backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, padding: 10, gap: 4,
      shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
    head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
    headText: { flex: 1, fontSize: 13, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    note: { flex: 1, fontSize: 12.5, color: c.textMid, fontFamily: "Inter_400Regular" },
    flash: { fontSize: 13, color: c.textDark, fontFamily: "Inter_500Medium", paddingHorizontal: 4 },
    undo: { fontSize: 14, color: c.accentGreen, fontFamily: "Inter_700Bold" },
    swatches: { flexDirection: "row", alignItems: "center", gap: 2, flexWrap: "wrap" },
    swatchHit: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    swatch: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
    swatchActive: { borderWidth: 2, borderColor: c.textDark },
    swatchClear: { borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.lightCream },
    uGlyph: { fontSize: 15, fontFamily: "Inter_700Bold", textDecorationLine: "underline" },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 4 },
    chip: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.lightCream },
    chipText: { fontSize: 13, color: c.textDark, fontFamily: "Inter_500Medium" },
  });
}
