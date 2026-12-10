// "Add supporting resources" (owner 2026-12-09: "users should be able to add and select other resources and not just
// one"). Search everything in P2P — Kingdom Stories, Core Foundations and Kingdom School lessons, commentaries, Deep
// Study, Bible dictionary articles, word studies, Scripture — tick ANY number of results, and add them together to the
// chosen session (or to every session). Nothing is saved until the plan is saved.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton, ChipRow, FilterChip } from "@/components/ui";
import { findResources, type FoundResource, type OrganiserCategory } from "@/lib/planOrganiserApi";
import type { Resource } from "@/lib/studyPlansApi";
import { passageText } from "@/lib/studyPlansUi";

// P2P's own learning first, then deeper study, then Scripture and the dictionary (the order results are listed in).
const CATS: (OrganiserCategory | "all")[] = ["all", "kingdom_stories", "core_foundations", "kingdom_school", "deep_study", "bible", "reference", "library"];
const CAT_LABEL: Record<OrganiserCategory | "all", string> = {
  all: "All", kingdom_stories: "Kingdom Stories", core_foundations: "Core Foundations", kingdom_school: "Kingdom School",
  deep_study: "Deep Study & commentaries", reference: "Bible dictionary & words", bible: "Scripture", library: "My library",
};
export const MAX_SUPPORTING = 12;

/** The same identity the server uses (lib/planOrganiser resourceKeyOf), so a resource is never offered twice. */
export function resourceKey(r: Resource): string {
  const o = r as Resource & { book?: string; chapter?: number; startVerse?: number; endVerse?: number };
  if ((r.kind === "deep_study" || r.kind === "commentary") && o.book) return `${r.kind}:${o.book}.${o.chapter}`;
  if (o.id) return `${r.kind}:${o.id}${o.chapterId ? `:${o.chapterId}` : ""}`;
  if (o.slug) return `${r.kind}:${o.slug}`;
  if (o.strongs) return `${r.kind}:${o.strongs}`;
  if (o.key) return `${r.kind}:${o.key}`;
  return o.book && o.chapter ? `${r.kind}:${passageText(o as never)}` : `${r.kind}:`;
}

export default function SupportingResourcePicker({ initialQuery, sessionTitle, existing, sessionCount, onAdd }: {
  initialQuery: string;
  sessionTitle: string;
  /** Keys of the resources already in the chosen session. */
  existing: Set<string>;
  sessionCount: number;
  /** Add these to the chosen session, or (all) to every session. */
  onAdd: (resources: Resource[], all: boolean) => void;
}) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [q, setQ] = useState(initialQuery.slice(0, 120));
  const [items, setItems] = useState<FoundResource[] | null>(null);
  const [searchedFor, setSearchedFor] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cat, setCat] = useState<OrganiserCategory | "all">("all");
  const [picked, setPicked] = useState<Map<string, FoundResource>>(new Map());
  const [limit, setLimit] = useState(15);
  const seq = useRef(0);

  const run = (text: string) => {
    const term = text.replace(/\s+/g, " ").trim();
    if (term.length < 2) { setError(t("plansSupport.tooShort", { defaultValue: "Type at least 2 characters." })); return; }
    const my = ++seq.current;
    setLoading(true); setError(null);
    findResources(term).then((r) => { if (my !== seq.current) return; setItems([...r.items].sort((x, y) => CATS.indexOf(x.category) - CATS.indexOf(y.category))); setSearchedFor(term); setCat("all"); setLimit(15); },
      (e) => { if (my === seq.current) setError(e?.message || t("plansSupport.error", { defaultValue: "We couldn't search right now. Please try again." })); })
      .finally(() => { if (my === seq.current) setLoading(false); });
  };
  // The plan's own subject is searched straight away, so there is always something to choose from.
  useEffect(() => { if (initialQuery.trim().length >= 2) run(initialQuery); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const present = useMemo(() => new Set((items ?? []).map((i) => i.category)), [items]);
  const shown = (items ?? []).filter((i) => cat === "all" || i.category === cat);
  const toggle = (i: FoundResource) => setPicked((m) => { const n = new Map(m); if (n.has(i.key)) n.delete(i.key); else n.set(i.key, i); return n; });
  const selected = [...picked.values()].filter((i) => !existing.has(i.key));
  const room = MAX_SUPPORTING - existing.size;
  const add = (all: boolean) => {
    const res = selected.map((i) => ({ ...i.resource, title: i.title.slice(0, 200) }) as Resource);
    onAdd(res, all);
    setPicked(new Map());
  };

  return (
    <View style={s.wrap}>
      <Text style={s.label}>{t("plansSupport.title", { defaultValue: "Find more resources in P2P" })}</Text>
      <Text style={s.small}>{t("plansSupport.help", { defaultValue: "Search stories, lessons, commentaries, Deep Study, the Bible dictionary and more. Tick as many as you like, then add them together." })}</Text>
      <View style={s.row}>
        <TextInput value={q} onChangeText={setQ} onSubmitEditing={() => run(q)} returnKeyType="search" style={[s.input, { flex: 1 }]}
          placeholder={t("plansSupport.placeholder", { defaultValue: "e.g. faith, Abraham, prayer" })} placeholderTextColor={c.textMuted}
          accessibilityLabel={t("plansSupport.title", { defaultValue: "Find more resources in P2P" })} />
        <AppButton size="sm" icon="search" label={t("plansSupport.search", { defaultValue: "Search" })} onPress={() => run(q)} disabled={loading} />
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
      {loading ? <View style={s.row}><ActivityIndicator color={c.primaryGreen} /><Text style={s.small}>{t("plansSupport.searching", { defaultValue: "Searching all of P2P…" })}</Text></View> : null}

      {items && !loading ? (
        items.length ? (
          <>
            <ChipRow accessibilityLabel={t("plansSupport.filter", { defaultValue: "Show" })} single>
              {CATS.filter((k) => k === "all" || present.has(k)).map((k) => (
                <FilterChip key={k} selection="single" selected={cat === k} onPress={() => { setCat(k); setLimit(15); }}
                  label={`${t(`plansSupport.cat.${k}`, { defaultValue: CAT_LABEL[k] })}${k === "all" ? ` (${items.length})` : ` (${items.filter((i) => i.category === k).length})`}`} />
              ))}
            </ChipRow>
            <View style={s.list}>
              {shown.slice(0, limit).map((i) => {
                const already = existing.has(i.key);
                const on = already || picked.has(i.key);
                return (
                  <TouchableOpacity key={i.key} disabled={already} onPress={() => toggle(i)} style={[s.item, on && s.itemOn]}
                    accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: already }} accessibilityLabel={i.title}>
                    <Ionicons name={on ? "checkbox" : "square-outline"} size={22} color={on ? c.primaryGreen : c.textMuted} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.itemTitle} numberOfLines={2}>{i.title}</Text>
                      <Text style={s.small} numberOfLines={2}>{[t(`p2pPlans.kind.${i.resource.kind}`), i.subtitle, already ? t("plansSupport.added", { defaultValue: "Already in this session" }) : null].filter(Boolean).join(" · ")}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
            {shown.length > limit ? <AppButton size="sm" variant="tertiary" icon="chevron-down" onPress={() => setLimit((n) => n + 15)}
              label={t("plansSupport.more", { defaultValue: "Show more ({{count}})", count: shown.length - limit })} /> : null}
          </>
        ) : <Text style={s.small}>{t("plansSupport.none", { defaultValue: "Nothing found for “{{q}}”. Try another word.", q: searchedFor })}</Text>
      ) : null}

      {selected.length ? (
        <View style={s.footer}>
          <Text style={s.footerText}>{t("plansSupport.selected", { defaultValue: "{{count}} selected", count: selected.length })}</Text>
          {selected.length > room ? <Text style={s.error}>{t("plansSupport.room", { defaultValue: "A session can hold {{max}} supporting resources — only the first {{room}} will be added.", max: MAX_SUPPORTING, room: Math.max(0, room) })}</Text> : null}
          <View style={s.buttons}>
            <AppButton size="sm" icon="add" disabled={room <= 0} onPress={() => add(false)}
              label={t("plansSupport.addHere", { defaultValue: "Add {{count}} to “{{session}}”", count: selected.length, session: sessionTitle.slice(0, 32) })} />
            {sessionCount > 1 ? <AppButton size="sm" variant="secondary" onPress={() => add(true)} label={t("plansSupport.addAll", { defaultValue: "Add to every session" })} /> : null}
            <AppButton size="sm" variant="tertiary" onPress={() => setPicked(new Map())} label={t("plansSupport.clear", { defaultValue: "Clear" })} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    wrap: { gap: 8 },
    label: { fontSize: 11.5, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 6 },
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
    error: { fontSize: 13, color: c.amber, fontFamily: "Inter_600SemiBold" },
    row: { flexDirection: "row", gap: 8, alignItems: "center" },
    input: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, paddingHorizontal: 12, color: c.textDark, fontFamily: "Inter_400Regular", fontSize: 14 },
    list: { gap: 6 },
    item: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, minHeight: 56 },
    itemOn: { borderColor: c.primaryGreen, backgroundColor: `${c.primaryGreen}0D` },
    itemTitle: { fontSize: 14.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    footer: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: c.cardBeige, borderWidth: 1, borderColor: c.primaryGreen },
    footerText: { fontSize: 14, color: c.textDark, fontFamily: "Inter_700Bold" },
    buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  });
}
