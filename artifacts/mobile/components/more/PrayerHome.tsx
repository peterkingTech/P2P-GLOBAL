import React, { useCallback, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, ActivityIndicator } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { useAuth, supabase } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppButton } from "@/components/ui";
import RequestCard from "@/components/prayer/RequestCard";
import { prayerPalette, type PrayerPalette } from "@/components/prayer/prayerPalette";
import { listPrayerRequests, setPraying, type PrayerRequestItem } from "@/lib/prayerRequestsApi";
import { scriptureForDay } from "@/lib/prayTheWordCollection";

// The Prayer tab — "Come. Pray. Stand Together." (owner brief 2026-12-12, Complete Prayer Tab Redesign).
// Three sections, nothing else competing for attention:
//   1. A Moment with God — today's Scripture and "Begin Prayer"; Pray the Word and My Prayers (journal +
//      confessions) sit inside it.
//   2. Prayer Requests — one clear "Submit a Prayer Request", and the person's own requests.
//   3. Pray Together — requests shared Globally or with the person's peers and groups; "I'm praying" and
//      encouragement. No chat, no calls, no counts to compare, no rankings.
// The Testimony Wall and Begin with Jesus stay one quiet line each. Earlier features (scheduling, invitations,
// the written-prayer library, "Most engaged") remain off this page; their screens and all data still exist.

export default function PrayerTab({ topSlot, reselectKey = "more" }: { topSlot?: React.ReactNode; reselectKey?: string } = {}) {
  const insets = useSafeAreaInsets();
  const capsuleTopInset = useTabCapsuleTopInset(insets.top);
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTopOnTabReselect(reselectKey, scrollRef);
  const router = useRouter();
  const { profile } = useAuth();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const p = prayerPalette(colors);
  const s = makeStyles(p);
  const { contentMaxWidth } = useLayout();
  const topPad = insets.top + capsuleTopInset + (Platform.OS === "web" ? 67 : 0);

  const today = scriptureForDay();
  const [scope, setScope] = useState<"global" | "peer">("global");
  const [items, setItems] = useState<PrayerRequestItem[]>([]);
  const [mine, setMine] = useState<PrayerRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [showAllMine, setShowAllMine] = useState(false);

  const load = useCallback(async () => {
    if (!profile?.id) return;
    setFailed(false);
    try {
      const [list, my] = await Promise.all([listPrayerRequests(scope, profile.id), listPrayerRequests("mine", profile.id)]);
      setItems(list);
      setMine(my);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [profile?.id, scope]);

  // Fresh every time the page is shown (a request edited, narrowed or deleted elsewhere disappears at once).
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function togglePraying(item: PrayerRequestItem) {
    if (!profile?.id) return;
    const on = !item.iAmPraying;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, iAmPraying: on } : x)));
    try {
      await setPraying(item.id, profile.id, on);
      if (on) void supabase.from("p2p_user_activity_events").insert({ user_id: profile.id, event_type: "prayer_offered", metadata: { prayer_id: item.id, recipient_id: item.authorId } });
    } catch {
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, iAmPraying: !on } : x)));
    }
  }

  const open = (id: string) => router.push(`/prayer/request/${id}` as any);
  const others = items.filter((x) => !x.isMine);
  const mineShown = showAllMine ? mine : mine.slice(0, 3);

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={[{ flex: 1 }, centeredMaxWidth(contentMaxWidth)]}>
        {topSlot}
        <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: insets.bottom + 100 }} showsVerticalScrollIndicator={false}>
          <View style={s.header}>
            <Text style={s.headerTitle} accessibilityRole="header">{t("prayer.v2.title")}</Text>
            <Text style={s.tagline}>{t("prayer.v2.tagline")}</Text>
            <Text style={s.headerSub}>{t("prayer.v2.purpose")}</Text>
          </View>

          {/* 1 — A Moment with God */}
          <View style={s.section}>
            <Text style={s.kicker} accessibilityRole="header">{t("prayer.v2.momentTitle")}</Text>
            <View style={s.moment}>
              {/* The verse of the day is shown once, on Home (Daily Word). Here: a guided prayer through Scripture —
                  the passage appears inside it (owner 2026-12-19). */}
              <Text style={s.momentText}>Take a few quiet minutes with God, guided step by step through Scripture.</Text>
              <AppButton label={t("prayer.v2.beginPrayer")} icon="hand-left-outline" fullWidth onPress={() => router.push(`/prayer/word/${today.id}?moment=1` as any)} />
            </View>
            <View style={s.pair}>
              <TouchableOpacity style={s.pairItem} onPress={() => router.push("/prayer/pray-the-word" as any)} accessibilityRole="button"
                accessibilityLabel={`${t("prayer.v2.prayTheWord")}. ${t("prayer.v2.prayTheWordSub")}`}>
                <Ionicons name="book-outline" size={20} color={p.accent} />
                <Text style={s.pairTitle}>{t("prayer.v2.prayTheWord")}</Text>
                <Text style={s.pairSub}>{t("prayer.v2.prayTheWordSub")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.pairItem} onPress={() => router.push("/my-discipleship/journal?filter=prayer" as any)} accessibilityRole="button"
                accessibilityLabel={`${t("prayer.v2.myPrayers")}. ${t("prayer.v2.myPrayersSub")}`}>
                <Ionicons name="create-outline" size={20} color={p.accent} />
                <Text style={s.pairTitle}>{t("prayer.v2.myPrayers")}</Text>
                <Text style={s.pairSub}>{t("prayer.v2.myPrayersSub")}</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={s.quietLink} onPress={() => router.push("/prayer/sinners-prayer" as any)} accessibilityRole="button">
              <Text style={s.quietText}>{t("prayer.v2.beginWithJesus")}</Text>
              <Ionicons name="chevron-forward" size={14} color={p.muted} />
            </TouchableOpacity>
          </View>

          {/* 2 — Prayer Requests */}
          <View style={s.section}>
            <Text style={s.kicker} accessibilityRole="header">{t("prayer.v2.requestsTitle")}</Text>
            <Text style={s.lead}>{t("prayer.v2.requestsLead")}</Text>
            <AppButton label={t("prayer.v2.submitRequest")} icon="add" variant="secondary" fullWidth onPress={() => router.push("/prayer/request/new" as any)} />
            {mine.length ? (
              <View style={s.list}>
                <Text style={s.subhead}>{t("prayer.v2.myRequests")}</Text>
                {mineShown.map((item) => <RequestCard key={item.id} item={item} compact onOpen={() => open(item.id)} />)}
                {mine.length > 3 ? (
                  <TouchableOpacity onPress={() => setShowAllMine((v) => !v)} style={s.quietLink} accessibilityRole="button">
                    <Text style={s.quietText}>{showAllMine ? t("prayer.v2.showFewer") : t("prayer.v2.showAllMine", { count: mine.length })}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </View>

          {/* 3 — Pray Together */}
          <View style={s.section}>
            <Text style={s.kicker} accessibilityRole="header">{t("prayer.v2.togetherTitle")}</Text>
            <Text style={s.lead}>{t("prayer.v2.togetherLead")}</Text>
            <View style={s.segment} accessibilityRole="tablist">
              {([["global", t("prayer.v2.filterGlobal")], ["peer", t("prayer.v2.filterPeers")]] as const).map(([key, label]) => (
                <TouchableOpacity key={key} style={[s.segmentBtn, scope === key && s.segmentOn]} onPress={() => setScope(key)}
                  accessibilityRole="tab" accessibilityState={{ selected: scope === key }}>
                  <Text style={[s.segmentText, scope === key && s.segmentTextOn]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {loading ? (
              <ActivityIndicator color={p.accent} style={{ marginTop: 20 }} />
            ) : failed ? (
              <View style={s.empty}>
                <Text style={s.emptyText}>{t("prayer.v2.loadFailed")}</Text>
                <AppButton label={t("prayer.v2.tryAgain")} variant="secondary" size="sm" onPress={() => { setLoading(true); void load(); }} />
              </View>
            ) : others.length === 0 ? (
              <View style={s.empty}>
                <Ionicons name="people-outline" size={26} color={p.muted} />
                <Text style={s.emptyText}>{scope === "global" ? t("prayer.v2.emptyGlobal") : t("prayer.v2.emptyPeers")}</Text>
              </View>
            ) : (
              <View style={s.list}>
                {others.map((item) => <RequestCard key={item.id} item={item} onOpen={() => open(item.id)} onTogglePraying={() => togglePraying(item)} />)}
              </View>
            )}
          </View>

          <TouchableOpacity style={[s.quietLink, s.footerLink]} onPress={() => router.push("/prayer/testimony/feed" as any)} accessibilityRole="button">
            <Ionicons name="sparkles-outline" size={15} color={p.accent} />
            <Text style={s.quietText}>{t("prayer.v2.testimonyWall")}</Text>
            <Ionicons name="chevron-forward" size={14} color={p.muted} />
          </TouchableOpacity>
        </ScrollView>
      </View>
    </View>
  );
}

function makeStyles(p: PrayerPalette) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: p.bg },
    header: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 4, gap: 4 },
    headerTitle: { fontSize: 24, color: p.text, fontFamily: "Inter_700Bold" },
    tagline: { fontSize: 15, color: p.accent, fontFamily: "Inter_600SemiBold" },
    headerSub: { fontSize: 13.5, lineHeight: 19, color: p.muted, fontFamily: "Inter_400Regular" },
    section: { paddingHorizontal: 16, marginTop: 28, gap: 12 },
    kicker: { fontSize: 13, color: p.muted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.8, paddingHorizontal: 4 },
    lead: { fontSize: 14, lineHeight: 20, color: p.muted, fontFamily: "Inter_400Regular", paddingHorizontal: 4 },
    moment: { backgroundColor: p.accentSoft, borderWidth: 1, borderColor: p.accentLine, borderRadius: 20, padding: 20, gap: 6 },
    momentLabel: { fontSize: 12, color: p.accent, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6 },
    momentRef: { fontSize: 22, lineHeight: 28, color: p.text, fontFamily: "Inter_700Bold", marginTop: 2 },
    momentTheme: { fontSize: 15, color: p.text, fontFamily: "Inter_500Medium" },
    momentText: { fontSize: 14, lineHeight: 21, color: p.muted, fontFamily: "Inter_400Regular", marginTop: 4, marginBottom: 12 },
    pair: { flexDirection: "row", gap: 10 },
    pairItem: { flex: 1, backgroundColor: p.card, borderWidth: 1, borderColor: p.border, borderRadius: 16, padding: 16, gap: 6 },
    pairTitle: { fontSize: 15, color: p.text, fontFamily: "Inter_700Bold" },
    pairSub: { fontSize: 12.5, lineHeight: 17, color: p.muted, fontFamily: "Inter_400Regular" },
    quietLink: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 4 },
    quietText: { fontSize: 13.5, color: p.muted, fontFamily: "Inter_500Medium" },
    footerLink: { marginTop: 24, marginHorizontal: 16 },
    subhead: { fontSize: 14, color: p.text, fontFamily: "Inter_600SemiBold", marginTop: 6, paddingHorizontal: 4 },
    list: { gap: 10 },
    segment: { flexDirection: "row", backgroundColor: p.card, borderRadius: 12, borderWidth: 1, borderColor: p.border, padding: 4 },
    segmentBtn: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 9 },
    segmentOn: { backgroundColor: p.accentSoft },
    segmentText: { fontSize: 13.5, color: p.muted, fontFamily: "Inter_600SemiBold" },
    segmentTextOn: { color: p.accent },
    empty: { alignItems: "center", gap: 10, paddingVertical: 28, paddingHorizontal: 20 },
    emptyText: { fontSize: 14, lineHeight: 20, color: p.muted, fontFamily: "Inter_400Regular", textAlign: "center" },
  });
}
