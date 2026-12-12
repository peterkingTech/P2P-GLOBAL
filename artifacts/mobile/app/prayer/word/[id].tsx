import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme } from "@/contexts/ThemeContext";
import { AppButton } from "@/components/ui";
import ReadInBibleLink from "@/components/bible/ReadInBibleLink";
import { prayerPalette, PRAYER_READING_WIDTH, type PrayerPalette } from "@/components/prayer/prayerPalette";
import { findWordEntry, findWordCategory, parseWordRef, RECENT_WORD_KEY } from "@/lib/prayTheWordCollection";
import { getScriptureText } from "@/lib/prayerScriptureDisplay";
import { createJournalEntry } from "@/lib/prayerJournal2Api";

// One Scripture prayer (Pray the Word, owner brief 2026-12-12 part 4 B/C) — also "A Moment with God" (?moment=1).
// Order on the page: the passage (licensed text, fetched live — never stored or generated) → a short context →
// one or two reflection questions → the prayer direction (P2P's guidance, clearly labelled, not Scripture) →
// Begin Praying: a quiet space to pray in your own words, kept private, optionally saved to My Prayers.
// "Read in Bible" opens the existing Bible reader at the passage. No AI, no generated prayers.



export default function WordPrayerScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const p = prayerPalette(colors);
  const s = makeStyles(p);
  const { id, moment } = useLocalSearchParams<{ id: string; moment?: string }>();
  const entry = findWordEntry(String(id ?? ""));
  const category = entry ? findWordCategory(entry.id.replace(/-\d+$/, "")) : null;
  const isMoment = moment === "1";

  const [text, setText] = useState<string | null>(null);
  const [translation, setTranslation] = useState<{ code: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [praying, setPraying] = useState(false);
  const [prayer, setPrayer] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    if (!entry) return;
    const ref = parseWordRef(entry.ref);
    if (!ref) { setLoading(false); return; }
    let live = true;
    setLoading(true); setText(null); setPraying(false); setPrayer(""); setSaved(false);
    const sr = { id: entry.id, ...ref, translationCode: null, referenceDisplay: entry.ref };
    (async () => {
      const lang = (i18n.language || "en").split("-")[0];
      // The reader's language when P2P has a licensed translation for it; otherwise the licensed English default.
      const got = (await getScriptureText(sr, lang).catch(() => null)) ?? (lang !== "en" ? await getScriptureText(sr, "en").catch(() => null) : null);
      if (!live) return;
      setText(got?.text ?? null);
      setTranslation(got ? { code: got.translationCode, name: got.translationName } : null);
      setLoading(false);
    })();
    // Recently explored — this device only, a convenience (never shared, never sent anywhere).
    (async () => {
      try {
        const prev: string[] = JSON.parse((await AsyncStorage.getItem(RECENT_WORD_KEY)) ?? "[]");
        await AsyncStorage.setItem(RECENT_WORD_KEY, JSON.stringify([entry.id, ...prev.filter((x) => x !== entry.id)].slice(0, 6)));
      } catch {}
    })();
    return () => { live = false; };
  }, [entry?.id, i18n.language]);

  const next = useMemo(() => {
    if (!entry || !category) return null;
    const i = category.entries.findIndex((e) => e.id === entry.id);
    return category.entries[(i + 1) % category.entries.length];
  }, [entry?.id, category?.key]);

  async function save() {
    if (!entry || !prayer.trim()) return;
    setSaving(true); setSaveError(false);
    try {
      await createJournalEntry({ prayerText: `${entry.ref} — ${entry.theme}\n\n${prayer.trim()}`, category: "pray_the_word", status: "still_praying" });
      setSaved(true);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!entry) {
    return (
      <View style={[s.screen, s.center, { paddingTop: insets.top + 40 }]}>
        <Text style={s.body}>{t("prayer.v2.scriptureNotFound")}</Text>
        <AppButton label={t("prayer.v2.back")} variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[s.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.back")} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={p.text} />
        </TouchableOpacity>
        <Text style={s.topLabel} numberOfLines={1}>{isMoment ? t("prayer.v2.momentTitle") : category?.title ?? t("prayer.v2.prayTheWord")}</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 48 }]} keyboardShouldPersistTaps="handled">
        <View style={s.reading}>
          <Text style={s.theme} accessibilityRole="header">{entry.theme}</Text>
          <Text style={s.ref}>{entry.ref}</Text>

          <View style={s.passage}>
            {loading ? <ActivityIndicator color={p.accent} /> : text ? (
              <>
                <Text style={s.passageText} selectable>{text}</Text>
                {translation ? <Text style={s.translation}>{entry.ref} · {translation.name}</Text> : null}
              </>
            ) : (
              <Text style={s.body}>{t("prayer.v2.passageUnavailable")}</Text>
            )}
            <ReadInBibleLink reference={entry.ref} translation={translation?.code ?? null} label={t("prayer.v2.readInBible")} color={p.accent} />
          </View>

          <Text style={s.label}>{t("prayer.v2.context")}</Text>
          <Text style={s.body}>{entry.context}</Text>

          <Text style={s.label}>{t("prayer.v2.reflect")}</Text>
          {entry.reflect.map((q) => <Text key={q} style={s.question}>{q}</Text>)}

          <Text style={s.label}>{t("prayer.v2.prayerDirection")}</Text>
          <Text style={s.body}>{entry.pray}</Text>
          <Text style={s.note}>{t("prayer.v2.directionNote")}</Text>

          {!praying ? (
            <AppButton label={t("prayer.v2.beginPraying")} icon="hand-left-outline" fullWidth style={{ marginTop: 24 }} onPress={() => setPraying(true)} />
          ) : (
            <View style={s.prayBox}>
              <Text style={s.quiet}>{t("prayer.v2.quietPrompt")}</Text>
              <TextInput
                style={s.input}
                value={prayer}
                onChangeText={(v) => { setPrayer(v); setSaved(false); }}
                placeholder={t("prayer.v2.writePrayerPlaceholder")}
                placeholderTextColor={p.muted}
                accessibilityLabel={t("prayer.v2.writePrayerPlaceholder")}
                multiline
                textAlignVertical="top"
              />
              <Text style={s.note}>{t("prayer.v2.privateNote")}</Text>
              {saved ? (
                <View style={s.savedRow}>
                  <Ionicons name="checkmark-circle" size={18} color={p.accent} />
                  <Text style={s.savedText}>{t("prayer.v2.savedToMyPrayers")}</Text>
                </View>
              ) : (
                <AppButton label={t("prayer.v2.saveToMyPrayers")} variant="secondary" icon="bookmark-outline" fullWidth disabled={!prayer.trim()} loading={saving} onPress={save} />
              )}
              {saveError ? <Text style={s.error}>{t("prayer.v2.saveFailed")}</Text> : null}
            </View>
          )}

          {next && next.id !== entry.id ? (
            <TouchableOpacity style={s.nextRow} onPress={() => router.replace(`/prayer/word/${next.id}` as any)} accessibilityRole="button"
              accessibilityLabel={`${t("prayer.v2.nextScripture")}: ${next.ref}, ${next.theme}`}>
              <View style={{ flex: 1 }}>
                <Text style={s.nextLabel}>{t("prayer.v2.nextScripture")}</Text>
                <Text style={s.nextTitle}>{next.ref} · {next.theme}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={p.muted} />
            </TouchableOpacity>
          ) : null}
          {isMoment ? (
            <TouchableOpacity style={s.nextRow} onPress={() => router.push("/prayer/pray-the-word" as any)} accessibilityRole="button">
              <Text style={[s.nextTitle, { flex: 1 }]}>{t("prayer.v2.exploreMore")}</Text>
              <Ionicons name="chevron-forward" size={18} color={p.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(p: PrayerPalette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: p.bg },
    center: { alignItems: "center", gap: 16, paddingHorizontal: 24 },
    topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8 },
    backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    topLabel: { flex: 1, textAlign: "center", fontSize: 14, color: p.muted, fontFamily: "Inter_600SemiBold" },
    content: { paddingHorizontal: 20, paddingTop: 8 },
    reading: { width: "100%", maxWidth: PRAYER_READING_WIDTH, alignSelf: "center" },
    theme: { fontSize: 26, lineHeight: 32, color: p.text, fontFamily: "Inter_700Bold" },
    ref: { fontSize: 15, color: p.accent, fontFamily: "Inter_600SemiBold", marginTop: 4 },
    passage: { marginTop: 18, padding: 20, borderRadius: 18, backgroundColor: p.card, borderWidth: 1, borderColor: p.border, gap: 10 },
    passageText: { fontSize: 18, lineHeight: 29, color: p.text, fontFamily: Platform.select({ ios: "Georgia", android: "serif", default: "Georgia, serif" }) },
    translation: { fontSize: 12.5, color: p.muted, fontFamily: "Inter_500Medium" },
    label: { fontSize: 12.5, color: p.accent, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7, marginTop: 26, marginBottom: 6 },
    body: { fontSize: 15.5, lineHeight: 24, color: p.text, fontFamily: "Inter_400Regular" },
    question: { fontSize: 15.5, lineHeight: 24, color: p.text, fontFamily: "Inter_500Medium", marginBottom: 6 },
    note: { fontSize: 12.5, lineHeight: 18, color: p.muted, fontFamily: "Inter_400Regular", marginTop: 6 },
    prayBox: { marginTop: 24, padding: 18, borderRadius: 18, backgroundColor: p.accentSoft, borderWidth: 1, borderColor: p.accentLine, gap: 10 },
    quiet: { fontSize: 15, lineHeight: 22, color: p.text, fontFamily: "Inter_500Medium" },
    input: { minHeight: 140, borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.input, color: p.text, padding: 14, fontSize: 15, lineHeight: 22, fontFamily: "Inter_400Regular" },
    savedRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 },
    savedText: { fontSize: 14, color: p.text, fontFamily: "Inter_600SemiBold" },
    error: { fontSize: 13, color: p.text, fontFamily: "Inter_500Medium" },
    nextRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: p.border },
    nextLabel: { fontSize: 12, color: p.muted, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 0.5 },
    nextTitle: { fontSize: 15, color: p.text, fontFamily: "Inter_600SemiBold", marginTop: 2 },
  });
}
