import React, { useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme } from "@/contexts/ThemeContext";
import { prayerPalette, PRAYER_READING_WIDTH, type PrayerPalette } from "@/components/prayer/prayerPalette";
import { PRAY_THE_WORD, ALL_WORD_ENTRIES, findWordEntry, searchWord, scriptureForDay, RECENT_WORD_KEY } from "@/lib/prayTheWordCollection";

// Pray the Word — discovery (owner brief 2026-12-12 part 4 D). Editorial and calm, not a dense grid:
//   a featured Scripture → search by theme or reference → recently explored (this device only) →
//   the 15 categories as a readable list (the first six, then "Show all") → two other ways in
//   (What are you carrying? / Prayer Paths) → "All topics" (the earlier 129-topic library, kept).
// This is not a Bible reader: every Scripture opens its prayer page, which links to the Bible tab for the full chapter.

export default function PrayTheWordScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const p = prayerPalette(colors);
  const s = makeStyles(p);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);

  // The featured Scripture is a different one from today's "A Moment with God".
  const featured = useMemo(() => {
    const today = scriptureForDay();
    const i = ALL_WORD_ENTRIES.findIndex((e) => e.id === today.id);
    return ALL_WORD_ENTRIES[(i + 37) % ALL_WORD_ENTRIES.length];
  }, []);

  useFocusEffect(useCallback(() => {
    (async () => {
      try { setRecent(JSON.parse((await AsyncStorage.getItem(RECENT_WORD_KEY)) ?? "[]")); } catch { setRecent([]); }
    })();
  }, []));

  const results = query.trim() ? searchWord(query) : [];
  const recentEntries = recent.map((id) => findWordEntry(id)).filter((e): e is NonNullable<typeof e> => !!e).slice(0, 4);
  const cats = showAll ? PRAY_THE_WORD : PRAY_THE_WORD.slice(0, 6);
  const go = (id: string) => router.push(`/prayer/word/${id}` as any);

  return (
    <View style={s.screen}>
      <View style={[s.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.back")} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={p.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
      </View>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        <View style={s.reading}>
          <Text style={s.title} accessibilityRole="header">{t("prayer.v2.prayTheWord")}</Text>
          <Text style={s.lead}>{t("prayer.v2.ptwLead")}</Text>

          <View style={s.search}>
            <Ionicons name="search" size={17} color={p.muted} />
            <TextInput style={s.searchInput} value={query} onChangeText={setQuery} placeholder={t("prayer.v2.searchPlaceholder")}
              placeholderTextColor={p.muted} accessibilityLabel={t("prayer.v2.searchPlaceholder")} returnKeyType="search" />
            {query ? (
              <TouchableOpacity onPress={() => setQuery("")} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.clearSearch")}>
                <Ionicons name="close-circle" size={18} color={p.muted} />
              </TouchableOpacity>
            ) : null}
          </View>

          {query.trim() ? (
            <View style={s.block}>
              <Text style={s.kicker}>{t("prayer.v2.results", { count: results.length })}</Text>
              {results.length === 0 ? <Text style={s.muted}>{t("prayer.v2.noResults")}</Text> : (
                <View style={s.list}>
                  {results.slice(0, 30).map((e, i) => (
                    <TouchableOpacity key={e.id} style={[s.row, i > 0 && s.rowBorder]} onPress={() => go(e.id)} accessibilityRole="button" accessibilityLabel={`${e.ref}. ${e.theme}`}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.ref}>{e.ref} · {e.categoryTitle}</Text>
                        <Text style={s.rowTitle}>{e.theme}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={p.muted} />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          ) : (
            <>
              <TouchableOpacity style={s.featured} onPress={() => go(featured.id)} accessibilityRole="button"
                accessibilityLabel={`${t("prayer.v2.featured")}: ${featured.ref}, ${featured.theme}`}>
                <Text style={s.featuredLabel}>{t("prayer.v2.featured")} · {featured.categoryTitle}</Text>
                <Text style={s.featuredRef}>{featured.ref}</Text>
                <Text style={s.featuredTheme}>{featured.theme}</Text>
                <Text style={s.featuredText} numberOfLines={3}>{featured.context}</Text>
                <View style={s.inline}>
                  <Text style={s.inlineText}>{t("prayer.v2.prayThis")}</Text>
                  <Ionicons name="arrow-forward" size={15} color={p.accent} />
                </View>
              </TouchableOpacity>

              {recentEntries.length ? (
                <View style={s.block}>
                  <Text style={s.kicker}>{t("prayer.v2.recent")}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                    {recentEntries.map((e) => (
                      <TouchableOpacity key={e.id} style={s.chip} onPress={() => go(e.id)} accessibilityRole="button" accessibilityLabel={`${e.ref}. ${e.theme}`}>
                        <Text style={s.ref}>{e.ref}</Text>
                        <Text style={s.chipTitle} numberOfLines={1}>{e.theme}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              <View style={s.block}>
                <Text style={s.kicker}>{t("prayer.v2.themes")}</Text>
                <View style={s.list}>
                  {cats.map((c, i) => (
                    <TouchableOpacity key={c.key} style={[s.catRow, i > 0 && s.rowBorder]} onPress={() => router.push(`/prayer/word/category/${c.key}` as any)}
                      accessibilityRole="button" accessibilityLabel={`${c.title}. ${c.intro}`}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={s.catTitle}>{c.title}</Text>
                        <Text style={s.catIntro} numberOfLines={2}>{c.intro}</Text>
                        <Text style={s.catCount}>{t("prayer.v2.scriptureCount", { count: c.entries.length })}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={p.muted} />
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity style={s.more} onPress={() => setShowAll((v) => !v)} accessibilityRole="button">
                  <Text style={s.moreText}>{showAll ? t("prayer.v2.showFewer") : t("prayer.v2.showAllThemes", { count: PRAY_THE_WORD.length })}</Text>
                  <Ionicons name={showAll ? "chevron-up" : "chevron-down"} size={15} color={p.accent} />
                </TouchableOpacity>
              </View>

              <View style={s.block}>
                <Text style={s.kicker}>{t("prayer.v2.otherWays")}</Text>
                <View style={s.pair}>
                  <TouchableOpacity style={s.pairItem} onPress={() => router.push("/prayer/discover" as any)} accessibilityRole="button">
                    <Ionicons name="compass-outline" size={20} color={p.accent} />
                    <Text style={s.rowTitle}>{t("prayer.v2.carrying")}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.pairItem} onPress={() => router.push("/prayer/paths" as any)} accessibilityRole="button">
                    <Ionicons name="trail-sign-outline" size={20} color={p.accent} />
                    <Text style={s.rowTitle}>{t("prayer.v2.paths")}</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity style={s.more} onPress={() => router.push("/prayer/pray-the-word/topics" as any)} accessibilityRole="button">
                  <Text style={s.moreText}>{t("prayer.v2.allTopics")}</Text>
                  <Ionicons name="chevron-forward" size={15} color={p.accent} />
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function makeStyles(p: PrayerPalette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: p.bg },
    topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8 },
    backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    content: { paddingHorizontal: 20 },
    reading: { width: "100%", maxWidth: PRAYER_READING_WIDTH, alignSelf: "center" },
    title: { fontSize: 30, lineHeight: 36, color: p.text, fontFamily: "Inter_700Bold" },
    lead: { fontSize: 15.5, lineHeight: 23, color: p.muted, fontFamily: "Inter_400Regular", marginTop: 6 },
    search: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 18, minHeight: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: p.input, borderWidth: 1, borderColor: p.border },
    searchInput: { flex: 1, fontSize: 15, color: p.text, fontFamily: "Inter_400Regular", paddingVertical: 10 },
    block: { marginTop: 28 },
    kicker: { fontSize: 12.5, color: p.muted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 10 },
    muted: { fontSize: 14, color: p.muted, fontFamily: "Inter_400Regular" },
    featured: { marginTop: 22, padding: 22, borderRadius: 20, backgroundColor: p.accentSoft, borderWidth: 1, borderColor: p.accentLine, gap: 6 },
    featuredLabel: { fontSize: 12, color: p.accent, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6 },
    featuredRef: { fontSize: 24, lineHeight: 30, color: p.text, fontFamily: "Inter_700Bold", marginTop: 4 },
    featuredTheme: { fontSize: 16, color: p.text, fontFamily: "Inter_500Medium" },
    featuredText: { fontSize: 14.5, lineHeight: 22, color: p.muted, fontFamily: "Inter_400Regular", marginTop: 4 },
    inline: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
    inlineText: { fontSize: 14, color: p.accent, fontFamily: "Inter_600SemiBold" },
    chip: { width: 180, padding: 14, borderRadius: 14, backgroundColor: p.card, borderWidth: 1, borderColor: p.border, gap: 4 },
    chipTitle: { fontSize: 14, color: p.text, fontFamily: "Inter_600SemiBold" },
    list: { backgroundColor: p.card, borderRadius: 18, borderWidth: 1, borderColor: p.border, overflow: "hidden" },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, minHeight: 60 },
    catRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 18 },
    rowBorder: { borderTopWidth: 1, borderTopColor: p.border },
    ref: { fontSize: 12.5, color: p.accent, fontFamily: "Inter_700Bold" },
    rowTitle: { fontSize: 15, color: p.text, fontFamily: "Inter_600SemiBold" },
    catTitle: { fontSize: 17.5, color: p.text, fontFamily: "Inter_700Bold" },
    catIntro: { fontSize: 14, lineHeight: 20, color: p.muted, fontFamily: "Inter_400Regular" },
    catCount: { fontSize: 12.5, color: p.muted, fontFamily: "Inter_500Medium" },
    more: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, marginTop: 6 },
    moreText: { fontSize: 14, color: p.accent, fontFamily: "Inter_600SemiBold" },
    pair: { flexDirection: "row", gap: 10 },
    pairItem: { flex: 1, padding: 16, borderRadius: 16, backgroundColor: p.card, borderWidth: 1, borderColor: p.border, gap: 8 },
  });
}
