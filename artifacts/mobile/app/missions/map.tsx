import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { getMissionFields, type MissionField } from "@/lib/missionsApi";
import { MISSION_CATEGORIES } from "@/lib/missionCategories";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";

// Missions Discovery Map — first version (brief 2026-12-12, part 8). Privacy first: only PUBLIC, published mission
// fields, shown by region and country — never an address, never coordinates, never anyone's live location, never
// where vulnerable people are. Filters: region, country and category. An interactive world map needs a map library
// (and possibly a map provider key + an app build), so it is an owner decision; this view uses the same data and
// the same approximate-location rule, and will sit behind the map when that is approved. Mission projects, verified
// profiles, churches and collections join the map once the Missions network (migration 274) is approved — each
// with its own "show on the map" choice, off by default.

export default function MissionsMapScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const s = makeStyles(colors);
  const [fields, setFields] = useState<MissionField[]>([]);
  const [loading, setLoading] = useState(true);
  const [region, setRegion] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);

  useEffect(() => { getMissionFields().then(setFields).catch(() => setFields([])).finally(() => setLoading(false)); }, []);

  const regions = useMemo(() => [...new Set(fields.map((f) => f.region || t("missions.v2.otherRegion")))].sort(), [fields, t]);
  const shown = useMemo(() => {
    const cat = MISSION_CATEGORIES.find((c) => c.key === category);
    return fields.filter((f) => (!region || (f.region || t("missions.v2.otherRegion")) === region) && (!cat || f.missionFocus?.some((x) => cat.focusTags.includes(x))));
  }, [fields, region, category, t]);
  const byCountry = useMemo(() => {
    const m = new Map<string, MissionField[]>();
    for (const f of shown) m.set(f.country, [...(m.get(f.country) ?? []), f]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [shown]);

  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={s.screen}>
      <View style={[s.top, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace(MISSIONS_ROUTE as any))} hitSlop={10} style={s.back} accessibilityRole="button" accessibilityLabel={t("missions.v2.back")}>
          <Ionicons name="arrow-back" size={22} color={colors.textDark} />
        </TouchableOpacity>
        <Text style={s.topTitle} accessibilityRole="header">{t("missions.v2.mapTitle")}</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <View style={s.notice}>
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.accentGreen} />
          <Text style={s.noticeText}>{t("missions.v2.mapPrivacy")}</Text>
        </View>
        {loading ? <ActivityIndicator color={colors.accentGreen} style={{ marginTop: 30 }} /> : (
          <>
            <Text style={s.heading}>{t("missions.v2.region")}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Chip on={!region} label={t("missions.v2.all")} onPress={() => setRegion(null)} />
              {regions.map((r) => <Chip key={r} on={region === r} label={r} onPress={() => setRegion(r)} />)}
            </ScrollView>
            <Text style={s.heading}>{t("missions.v2.categories")}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Chip on={!category} label={t("missions.v2.all")} onPress={() => setCategory(null)} />
              {MISSION_CATEGORIES.map((c) => <Chip key={c.key} on={category === c.key} label={t(`missions.v2.cat.${c.key}`, c.label)} onPress={() => setCategory(c.key)} />)}
            </ScrollView>
            {byCountry.length === 0 ? <Text style={[s.noticeText, { marginTop: 24 }]}>{t("missions.v2.noMatches")}</Text> : byCountry.map(([country, list]) => (
              <View key={country} style={s.country}>
                <View style={s.countryHead}>
                  <Ionicons name="location-outline" size={16} color={colors.accentGreen} />
                  <Text style={s.countryName}>{country}</Text>
                </View>
                {list.map((f) => (
                  <TouchableOpacity key={f.id} style={s.row} onPress={() => router.push(`/missions/field/${f.slug}` as any)} accessibilityRole="button">
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.rowTitle}>{f.title}</Text>
                      {f.region ? <Text style={s.rowMeta}>{f.region}</Text> : null}
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    top: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    topTitle: { flex: 1, textAlign: "center", fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold" },
    notice: { flexDirection: "row", gap: 10, padding: 14, borderRadius: 14, backgroundColor: withAlpha(c.accentGreen, 0.08), borderWidth: 1, borderColor: withAlpha(c.accentGreen, 0.35) },
    noticeText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: c.textMid, fontFamily: "Inter_400Regular" },
    heading: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7, marginTop: 20, marginBottom: 8 },
    chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, justifyContent: "center" },
    chipOn: { borderColor: c.accentGreen, backgroundColor: withAlpha(c.accentGreen, 0.1) },
    chipText: { fontSize: 13, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    chipTextOn: { color: c.accentText ?? c.accentGreen },
    country: { marginTop: 18, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, overflow: "hidden" },
    countryHead: { flexDirection: "row", alignItems: "center", gap: 8, padding: 14, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    countryName: { fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold" },
    row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, minHeight: 52 },
    rowTitle: { fontSize: 15, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    rowMeta: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular" },
  });
}
