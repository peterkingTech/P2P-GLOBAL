import React from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/contexts/ThemeContext";
import { AppButton } from "@/components/ui";
import { prayerPalette, PRAYER_READING_WIDTH, type PrayerPalette } from "@/components/prayer/prayerPalette";
import { findWordCategory } from "@/lib/prayTheWordCollection";

// One Pray the Word category: what it is about, then its Scriptures as a calm list (reference + theme).
export default function WordCategoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const p = prayerPalette(colors);
  const s = makeStyles(p);
  const { key } = useLocalSearchParams<{ key: string }>();
  const cat = findWordCategory(String(key ?? ""));

  return (
    <View style={s.screen}>
      <View style={[s.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.back")} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={p.text} />
        </TouchableOpacity>
        <Text style={s.topLabel}>{t("prayer.v2.prayTheWord")}</Text>
        <View style={{ width: 40 }} />
      </View>
      {!cat ? (
        <View style={s.center}>
          <Text style={s.intro}>{t("prayer.v2.scriptureNotFound")}</Text>
          <AppButton label={t("prayer.v2.back")} variant="secondary" onPress={() => router.back()} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}>
          <View style={s.reading}>
            <Text style={s.title} accessibilityRole="header">{cat.title}</Text>
            <Text style={s.intro}>{cat.intro}</Text>
            <Text style={s.themes}>{cat.themes.join(" · ")}</Text>
            <View style={s.list}>
              {cat.entries.map((e, i) => (
                <TouchableOpacity key={e.id} style={[s.row, i > 0 && s.rowBorder]} onPress={() => router.push(`/prayer/word/${e.id}` as any)}
                  accessibilityRole="button" accessibilityLabel={`${e.ref}. ${e.theme}`}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={s.ref}>{e.ref}</Text>
                    <Text style={s.theme}>{e.theme}</Text>
                    <Text style={s.pray} numberOfLines={2}>{e.pray}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={p.muted} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function makeStyles(p: PrayerPalette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: p.bg },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
    topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8 },
    backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    topLabel: { flex: 1, textAlign: "center", fontSize: 14, color: p.muted, fontFamily: "Inter_600SemiBold" },
    content: { paddingHorizontal: 20, paddingTop: 8 },
    reading: { width: "100%", maxWidth: PRAYER_READING_WIDTH, alignSelf: "center" },
    title: { fontSize: 28, lineHeight: 34, color: p.text, fontFamily: "Inter_700Bold" },
    intro: { fontSize: 15.5, lineHeight: 23, color: p.text, fontFamily: "Inter_400Regular", marginTop: 8 },
    themes: { fontSize: 13, lineHeight: 20, color: p.muted, fontFamily: "Inter_500Medium", marginTop: 10 },
    list: { marginTop: 22, backgroundColor: p.card, borderRadius: 18, borderWidth: 1, borderColor: p.border, overflow: "hidden" },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, minHeight: 64 },
    rowBorder: { borderTopWidth: 1, borderTopColor: p.border },
    ref: { fontSize: 13, color: p.accent, fontFamily: "Inter_700Bold" },
    theme: { fontSize: 16, color: p.text, fontFamily: "Inter_600SemiBold" },
    pray: { fontSize: 13.5, lineHeight: 19, color: p.muted, fontFamily: "Inter_400Regular" },
  });
}
