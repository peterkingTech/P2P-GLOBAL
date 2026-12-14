import React, { useMemo, useState } from "react";
import { View, Text, TouchableOpacity, Modal, TextInput, FlatList, StyleSheet, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMissionStyles } from "@/components/missions/ui";
import { withAlpha } from "@/lib/colorUtils";
import { MISSION_CATEGORIES, CUSTOM_CATEGORY_MAX, findCategory, isCustomCategory } from "@/lib/missionCategories";

// Category dropdown for Missions (owner 2026-12-14): one field that opens a searchable list of every mission
// category, with "Custom" at the end for anything that is not in the list. A custom category is the member's own
// words (up to 40 characters), stored as written. `allowAll` adds "All categories" at the top (for filters).

const CUSTOM = "__custom__";

export function CategoryDropdown({ value, onChange, label = "Category", allowAll = false, allowCustom = true, placeholder = "Choose a category", marginTop = 16 }: {
  value: string | null;
  onChange: (v: string | null) => void;
  label?: string;
  allowAll?: boolean;
  allowCustom?: boolean;
  placeholder?: string;
  marginTop?: number;
}) {
  const { colors, s } = useMissionStyles();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [customMode, setCustomMode] = useState(() => isCustomCategory(value));
  const custom = customMode || isCustomCategory(value);
  const picked = findCategory(value);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: { key: string; label: string; icon: string }[] = [];
    if (allowAll && !q) list.push({ key: "", label: "All categories", icon: "apps-outline" });
    for (const c of MISSION_CATEGORIES) if (!q || c.label.toLowerCase().includes(q)) list.push({ key: c.key, label: c.label, icon: c.icon });
    if (allowCustom) {
      const typed = query.trim().slice(0, CUSTOM_CATEGORY_MAX);
      const exact = MISSION_CATEGORIES.some((c) => c.label.toLowerCase() === typed.toLowerCase());
      list.push(typed && !exact
        ? { key: `${CUSTOM}:${typed}`, label: `Use “${typed}” as a custom category`, icon: "create-outline" }
        : { key: CUSTOM, label: "Custom — type your own", icon: "create-outline" });
    }
    return list;
  }, [query, allowAll, allowCustom]);

  const choose = (key: string) => {
    setOpen(false);
    setQuery("");
    if (key === CUSTOM) { setCustomMode(true); if (!isCustomCategory(value)) onChange(null); return; }
    if (key.startsWith(`${CUSTOM}:`)) { setCustomMode(true); onChange(key.slice(CUSTOM.length + 1)); return; }
    setCustomMode(false);
    onChange(key || null);
  };

  const shown = custom ? "Custom" : picked?.label ?? (allowAll ? "All categories" : placeholder);
  const icon = custom ? "create-outline" : picked?.icon ?? (allowAll ? "apps-outline" : "pricetag-outline");

  return (
    <View style={{ gap: 6, marginTop }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TouchableOpacity onPress={() => setOpen(true)} style={[s.input, st.trigger]} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}. Opens a list`}>
        <Ionicons name={icon as any} size={18} color={picked || custom ? colors.accentGreen : colors.textMuted} />
        <Text style={[st.triggerText, { color: picked || custom || allowAll ? colors.textDark : colors.textMuted }]} numberOfLines={1}>{shown}</Text>
        <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
      </TouchableOpacity>
      {custom ? (
        <>
          <TextInput value={isCustomCategory(value) ? value! : ""} onChangeText={(v) => onChange(v.slice(0, CUSTOM_CATEGORY_MAX) || null)} placeholder="Type your category, e.g. Deaf Ministry" placeholderTextColor={colors.textMuted} maxLength={CUSTOM_CATEGORY_MAX} style={s.input} accessibilityLabel="Custom category" autoFocus={!value} />
          <Text style={s.help}>{allowAll ? "Shows mission work in this category or that mentions these words." : `Your own category, up to ${CUSTOM_CATEGORY_MAX} characters. It is shown exactly as you type it.`}</Text>
        </>
      ) : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={st.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close the list" />
        <View style={[st.sheet, { backgroundColor: colors.card, borderColor: colors.borderBeige, paddingBottom: insets.bottom + 12 }]}>
          <View style={st.sheetHead}>
            <Text style={[st.sheetTitle, { color: colors.textDark }]}>{label || "Category"}</Text>
            <TouchableOpacity onPress={() => setOpen(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={colors.textDark} />
            </TouchableOpacity>
          </View>
          <View style={[st.search, { borderColor: colors.borderBeige, backgroundColor: colors.lightCream }]}>
            <Ionicons name="search" size={16} color={colors.textMuted} />
            <TextInput value={query} onChangeText={setQuery} placeholder="Search categories" placeholderTextColor={colors.textMuted} style={[st.searchInput, { color: colors.textDark }]} accessibilityLabel="Search categories" />
          </View>
          <FlatList
            data={rows}
            keyExtractor={(r) => r.key || "all"}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const customRow = item.key === CUSTOM || item.key.startsWith(`${CUSTOM}:`);
              const on = customRow ? item.key === CUSTOM && custom : !custom && (item.key ? value === item.key : !value);
              return (
                <TouchableOpacity onPress={() => choose(item.key)} style={[st.row, on && { backgroundColor: withAlpha(colors.accentGreen, 0.1) }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  <Ionicons name={item.icon as any} size={19} color={on ? colors.accentGreen : colors.textMuted} />
                  <Text style={[st.rowText, { color: on ? colors.accentText ?? colors.accentGreen : colors.textDark }]}>{item.label}</Text>
                  {on ? <Ionicons name="checkmark" size={18} color={colors.accentGreen} /> : null}
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  trigger: { flexDirection: "row", alignItems: "center", gap: 10 },
  triggerText: { flex: 1, fontSize: 15, fontFamily: "Inter_500Medium" },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "80%", borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, paddingTop: 14 },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingBottom: 10 },
  sheetTitle: { fontSize: 17, fontFamily: "Inter_700Bold" },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, minHeight: 42 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular", paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, minHeight: 50 },
  rowText: { flex: 1, fontSize: 15, fontFamily: "Inter_500Medium" },
});
