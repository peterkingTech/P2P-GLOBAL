// The ONE leadership title selector for all of P2P (owner brief 2026-12-09 §2). Used when creating a Family, Church,
// Circle, Group or Community and on every Leadership screen — never re-implemented per community type.
//
// Progressive disclosure: a compact field → a sheet with search, a few suggestions for this kind of community, the
// community's own titles, then the library's categories (collapsed until opened) and "Other / Custom Title".
// Titles keep their approved spelling. The choice is shown clearly and confirmed with one button.
import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton, IconButton } from "@/components/ui";
import { customTitleProblem, titleLibrary, type CommunityKind, type CustomTitle, type TitleChoice, type TitleLibrary } from "@/lib/leadershipApi";

const SUGGESTED: Record<CommunityKind, string[]> = {
  family: ["family_leader", "parent", "co_parent", "guardian", "family_head"],
  church: ["senior_pastor", "pastor", "elder", "deacon", "church_administrator"],
  circle: ["leader", "facilitator", "host", "mentor", "peer_guide"],
  private_group: ["leader", "co_leader", "host", "facilitator", "mentor"],
  community: ["founder", "leader", "coordinator", "administrator", "community_leader"],
};
const norm = (s: string) => s.toLowerCase().replace(/['’]/g, "").replace(/\s+/g, " ").trim();

export const choiceLabel = (c: TitleChoice | null) => c?.title ?? null;

export default function LeadershipTitlePicker({ value, onChange, kind, customTitles = [], label, help, held = [], disabled, allowClear }: {
  value: TitleChoice | null;
  onChange: (c: TitleChoice | null) => void;
  /** The kind of community (for suggestions). */
  kind: CommunityKind;
  /** The community's own (active) titles, when it already exists. */
  customTitles?: CustomTitle[];
  label?: string;
  help?: string;
  /** Titles the person already holds here (shown, but can't be chosen twice). */
  held?: string[];
  disabled?: boolean;
  allowClear?: boolean;
}) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [lib, setLib] = useState<TitleLibrary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pending, setPending] = useState<TitleChoice | null>(value);
  const [customMode, setCustomMode] = useState(false);
  const [custom, setCustom] = useState("");

  useEffect(() => { if (open && !lib) titleLibrary().then(setLib, (e) => setLoadError(e?.message ?? "")); }, [open, lib]);
  useEffect(() => { if (open) { setPending(value); setQ(""); setExpanded(null); setCustomMode(value?.kind === "custom" && !value.customTitleId); setCustom(value?.kind === "custom" ? value.title : ""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const heldSet = useMemo(() => new Set(held.map(norm)), [held]);
  const all = useMemo(() => {
    const m = new Map<string, { key: string; title: string; category: string }>();
    for (const cat of lib?.categories ?? []) for (const x of cat.titles) if (!m.has(x.key)) m.set(x.key, { ...x, category: cat.name });
    return m;
  }, [lib]);
  const active = customTitles.filter((x) => !x.retired);
  const query = norm(q);
  const matches = query
    ? [...all.values()].filter((x) => norm(x.title).includes(query)).sort((a, b) => Number(!norm(b.title).startsWith(query)) - Number(!norm(a.title).startsWith(query)) || a.title.localeCompare(b.title)).slice(0, 40)
    : [];
  const customMatches = query ? active.filter((x) => norm(x.title).includes(query)) : [];
  const exact = query && ([...all.values()].some((x) => norm(x.title) === query) || active.some((x) => norm(x.title) === query));

  const pickStandard = (key: string, title: string) => { setPending({ kind: "standard", key, title }); setCustomMode(false); };
  const pickCustomTitle = (x: CustomTitle) => { setPending({ kind: "custom", title: x.title, customTitleId: x.id }); setCustomMode(false); };
  // A typed custom title: a standard one under another case → the standard title; an existing community title → reused.
  const typedChoice = (raw: string): { choice: TitleChoice | null; problem: string | null; note: string | null } => {
    const problem = customTitleProblem(raw);
    if (problem) return { choice: null, problem, note: null };
    const tidy = raw.replace(/\s+/g, " ").trim();
    const st = [...all.values()].find((x) => norm(x.title) === norm(tidy));
    if (st) return { choice: { kind: "standard", key: st.key, title: st.title }, problem: null, note: t("leadership.picker.isStandard", { defaultValue: "“{{title}}” is already in the P2P list — it will be used.", title: st.title }) };
    const mine = active.find((x) => norm(x.title) === norm(tidy));
    if (mine) return { choice: { kind: "custom", title: mine.title, customTitleId: mine.id }, problem: null, note: t("leadership.picker.isCommunity", { defaultValue: "This community already has “{{title}}”.", title: mine.title }) };
    return { choice: { kind: "custom", title: tidy }, problem: null, note: null };
  };
  const typed = customMode ? typedChoice(custom) : null;
  const finalChoice = customMode ? typed?.choice ?? null : pending;
  const alreadyHeld = !!finalChoice && heldSet.has(norm(finalChoice.title)) && norm(finalChoice.title) !== norm(value?.title ?? "");

  const confirm = () => { if (!finalChoice || alreadyHeld) return; onChange(finalChoice); setOpen(false); };

  const Row = ({ title, sub, selected, onPress, isHeld }: { title: string; sub?: string; selected: boolean; onPress: () => void; isHeld?: boolean }) => (
    <TouchableOpacity onPress={onPress} disabled={isHeld} style={[s.row, selected && s.rowOn, isHeld && { opacity: 0.5 }]} accessibilityRole="radio" accessibilityState={{ selected, disabled: !!isHeld }} accessibilityLabel={title}>
      <View style={{ flex: 1 }}>
        <Text style={[s.rowTitle, selected && { color: c.primaryText! }]}>{title}</Text>
        {sub || isHeld ? <Text style={s.small}>{[sub, isHeld ? t("leadership.picker.held", { defaultValue: "Already held" }) : null].filter(Boolean).join(" · ")}</Text> : null}
      </View>
      {selected ? <Ionicons name="checkmark-circle" size={20} color={c.primaryGreen} /> : null}
    </TouchableOpacity>
  );
  const isPending = (title: string) => !customMode && norm(pending?.title ?? "") === norm(title);

  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TouchableOpacity disabled={disabled} onPress={() => setOpen(true)} style={[s.field, disabled && { opacity: 0.6 }]} accessibilityRole="button"
        accessibilityLabel={`${label ?? t("leadership.picker.title", { defaultValue: "Leadership title" })}: ${value?.title ?? t("leadership.picker.none", { defaultValue: "not chosen" })}`}>
        <Ionicons name="ribbon-outline" size={18} color={value ? c.amber : c.textMuted} />
        {value ? (
          <View style={s.badge}><Text style={s.badgeText}>{value.title}</Text></View>
        ) : <Text style={[s.body, { flex: 1 }]}>{t("leadership.picker.choose", { defaultValue: "Choose a title" })}</Text>}
        {value ? <View style={{ flex: 1 }} /> : null}
        <Text style={s.change}>{value ? t("leadership.picker.change", { defaultValue: "Change" }) : ""}</Text>
        <Ionicons name="chevron-down" size={18} color={c.textMuted} />
      </TouchableOpacity>
      {help ? <Text style={s.small}>{help}</Text> : null}

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>{t("leadership.picker.sheetTitle", { defaultValue: "Choose a leadership title" })}</Text>
              <IconButton icon="close" accessibilityLabel={t("common.close", { defaultValue: "Close" })} onPress={() => setOpen(false)} color={c.textMid} />
            </View>
            <Text style={s.small}>{t("leadership.picker.note", { defaultValue: "A title is how you're shown to members. It doesn't change what anyone can do — permissions are set separately." })}</Text>
            <View style={s.search}>
              <Ionicons name="search" size={18} color={c.textMuted} />
              <TextInput value={q} onChangeText={(v) => { setQ(v); setCustomMode(false); }} placeholder={t("leadership.picker.search", { defaultValue: "Search titles, e.g. Pastor, Host, Mentor" })}
                placeholderTextColor={c.textMuted} style={s.searchInput} autoCorrect={false} accessibilityLabel={t("leadership.picker.searchLabel", { defaultValue: "Search titles" })} />
              {q ? <IconButton icon="close-circle" size="sm" accessibilityLabel={t("common.clear", { defaultValue: "Clear" })} onPress={() => setQ("")} color={c.textMuted} /> : null}
            </View>

            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 6, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
              {!lib ? (loadError !== null ? <Text style={s.error}>{loadError || t("leadership.picker.loadError", { defaultValue: "We couldn't load the titles. Please try again." })}</Text> : <ActivityIndicator color={c.primaryGreen} style={{ marginVertical: 24 }} />) : query ? (
                <>
                  {customMatches.map((x) => <Row key={x.id} title={x.title} sub={t("leadership.picker.communityTitle", { defaultValue: "This community's title" })} selected={isPending(x.title)} onPress={() => pickCustomTitle(x)} isHeld={heldSet.has(norm(x.title))} />)}
                  {matches.map((x) => <Row key={x.key} title={x.title} sub={x.category} selected={isPending(x.title)} onPress={() => pickStandard(x.key, x.title)} isHeld={heldSet.has(norm(x.title))} />)}
                  {!matches.length && !customMatches.length ? <Text style={s.small}>{t("leadership.picker.noMatch", { defaultValue: "No title in the list matches “{{q}}”.", q: q.trim() })}</Text> : null}
                  {!exact ? (
                    <TouchableOpacity style={s.customRow} onPress={() => { setCustomMode(true); setCustom(q.trim()); }} accessibilityRole="button">
                      <Ionicons name="create-outline" size={18} color={c.primaryGreen} />
                      <Text style={s.customText}>{t("leadership.picker.useCustom", { defaultValue: "Use “{{q}}” as a custom title", q: q.trim() })}</Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : (
                <>
                  <Text style={s.label}>{t("leadership.picker.suggested", { defaultValue: "Suggested" })}</Text>
                  <View style={s.chips}>
                    {SUGGESTED[kind].map((k) => all.get(k)).filter(Boolean).map((x) => (
                      <TouchableOpacity key={x!.key} onPress={() => pickStandard(x!.key, x!.title)} disabled={heldSet.has(norm(x!.title))}
                        style={[s.chip, isPending(x!.title) && s.chipOn, heldSet.has(norm(x!.title)) && { opacity: 0.45 }]} accessibilityRole="radio" accessibilityState={{ selected: isPending(x!.title) }}>
                        <Text style={[s.chipText, isPending(x!.title) && { color: "#fff" }]}>{x!.title}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {active.length ? (
                    <>
                      <Text style={s.label}>{t("leadership.picker.communityTitles", { defaultValue: "This community's titles" })}</Text>
                      {active.map((x) => <Row key={x.id} title={x.title} selected={isPending(x.title)} onPress={() => pickCustomTitle(x)} isHeld={heldSet.has(norm(x.title))} />)}
                    </>
                  ) : null}
                  <Text style={s.label}>{t("leadership.picker.categories", { defaultValue: "All titles" })}</Text>
                  {lib.categories.map((cat) => {
                    const isOpen = expanded === cat.key;
                    const has = cat.titles.some((x) => isPending(x.title));
                    return (
                      <View key={cat.key} style={s.cat}>
                        <TouchableOpacity style={s.catHead} onPress={() => setExpanded(isOpen ? null : cat.key)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
                          <Text style={s.catTitle}>{t(`leadership.category.${cat.key}`, { defaultValue: cat.name })}</Text>
                          {has ? <Ionicons name="checkmark-circle" size={16} color={c.primaryGreen} /> : null}
                          <Text style={s.small}>{cat.titles.length}</Text>
                          <Ionicons name={isOpen ? "chevron-up" : "chevron-down"} size={18} color={c.textMuted} />
                        </TouchableOpacity>
                        {isOpen ? (
                          <View style={s.chips}>
                            {cat.titles.map((x) => (
                              <TouchableOpacity key={x.key} onPress={() => pickStandard(x.key, x.title)} disabled={heldSet.has(norm(x.title))}
                                style={[s.chip, isPending(x.title) && s.chipOn, heldSet.has(norm(x.title)) && { opacity: 0.45 }]} accessibilityRole="radio" accessibilityState={{ selected: isPending(x.title) }}>
                                <Text style={[s.chipText, isPending(x.title) && { color: "#fff" }]}>{x.title}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  <TouchableOpacity style={[s.customRow, customMode && s.rowOn]} onPress={() => setCustomMode(true)} accessibilityRole="button" accessibilityState={{ expanded: customMode }}>
                    <Ionicons name="create-outline" size={18} color={c.primaryGreen} />
                    <Text style={s.customText}>{t("leadership.picker.other", { defaultValue: "Other / Custom Title" })}</Text>
                  </TouchableOpacity>
                </>
              )}
              {customMode ? (
                <View style={s.customBox}>
                  <TextInput value={custom} onChangeText={setCustom} maxLength={60} autoFocus={Platform.OS !== "web"} style={s.input}
                    placeholder={t("leadership.picker.customPlaceholder", { defaultValue: "e.g. Cell Leader, District Shepherd" })} placeholderTextColor={c.textMuted}
                    accessibilityLabel={t("leadership.picker.customLabel", { defaultValue: "Custom title" })} />
                  <Text style={s.small}>{custom.trim().length}/60</Text>
                  {custom.trim() && typed?.problem ? <Text style={s.error}>{t("leadership.picker.problem", { defaultValue: typed.problem })}</Text> : null}
                  {typed?.note ? <Text style={s.small}>{typed.note}</Text> : null}
                </View>
              ) : null}
            </ScrollView>

            <View style={s.confirm}>
              <View style={{ flex: 1 }}>
                <Text style={s.small}>{t("leadership.picker.selected", { defaultValue: "Selected" })}</Text>
                <Text style={s.confirmTitle} numberOfLines={1}>{finalChoice?.title ?? "—"}</Text>
                {alreadyHeld ? <Text style={s.error}>{t("leadership.picker.alreadyHeld", { defaultValue: "This person already holds that title." })}</Text> : null}
              </View>
              {allowClear && value ? <AppButton size="sm" variant="tertiary" label={t("leadership.picker.clear", { defaultValue: "No title" })} onPress={() => { onChange(null); setOpen(false); }} /> : null}
              <AppButton size="sm" icon="checkmark" label={t("leadership.picker.use", { defaultValue: "Use this title" })} disabled={!finalChoice || alreadyHeld} onPress={confirm} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    label: { fontSize: 11.5, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 4 },
    body: { fontSize: 14, color: c.textMid, fontFamily: "Inter_400Regular" },
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
    error: { fontSize: 12.5, color: c.amber, fontFamily: "Inter_600SemiBold" },
    field: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: `${c.amber}1F`, borderWidth: 1, borderColor: `${c.amber}66` },
    badgeText: { fontSize: 14, color: c.textDark, fontFamily: "Inter_700Bold" },
    change: { fontSize: 13, color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end", alignItems: "center" },
    sheet: { width: "100%", maxWidth: 640, maxHeight: "88%", backgroundColor: c.lightCream, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 10, gap: 8 },
    sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    sheetTitle: { fontSize: 18, color: c.textDark, fontFamily: "Inter_700Bold" },
    search: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    searchInput: { flex: 1, minHeight: 42, color: c.textDark, fontFamily: "Inter_400Regular", fontSize: 14 },
    row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    rowOn: { borderColor: c.primaryGreen, backgroundColor: `${c.primaryGreen}0D` },
    rowTitle: { fontSize: 14.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 4 },
    chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    chipOn: { backgroundColor: c.primaryGreen, borderColor: c.primaryGreen },
    chipText: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    cat: { borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, paddingHorizontal: 12 },
    catHead: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46 },
    catTitle: { flex: 1, fontSize: 14.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    customRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: c.primaryGreen },
    customText: { fontSize: 14, color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
    customBox: { gap: 4, padding: 10, borderRadius: 12, backgroundColor: c.cardBeige },
    input: { minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, paddingHorizontal: 12, color: c.textDark, fontFamily: "Inter_400Regular", fontSize: 14 },
    confirm: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderBeige },
    confirmTitle: { fontSize: 15.5, color: c.textDark, fontFamily: "Inter_700Bold" },
  });
}
