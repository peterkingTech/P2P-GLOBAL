import { withAlpha } from "@/lib/colorUtils";
import React, { useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from "react-native";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { COMPREHENSIVE_CHECKS } from "@/lib/terminology";
import { getLearningOverview, SOURCE_LABEL, STATE_LABEL, needsAction, dueLabel, type LearningOverview, type WorkItem } from "@/lib/learningCentreApi";
import { AppButton } from "@/components/ui";
import LearningDashboard from "@/components/learning/LearningDashboard";
import TC from "@/constants/colors";

// Learning Centre: my Comprehensive Checks from Kingdom School, Kingdom
// Stories, Family Circle and Church in one place — what to do, what waits
// for review, feedback I've received, and reviews waiting for me. Each row
// opens the existing screen where that work lives; nothing is answered,
// reviewed or marked complete here. The learning dashboard (Kingdom School progress and the checks
// counts — formerly "Your Learning Journey" on the Learning tab) sits at the top.

type Section = { key: keyof LearningOverview; title: string; empty: string };
const SECTIONS: Section[] = [
  { key: "toDo", title: "To do", empty: "Nothing waiting for you. Well done." },
  { key: "toReview", title: "Waiting for your review", empty: "" },
  { key: "awaitingReview", title: "Submitted — waiting for review", empty: "Nothing waiting for review." },
  { key: "feedback", title: "Feedback received", empty: "Feedback from your reviewers will appear here." },
];

export default function LearningCentreScreen() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [data, setData] = useState<LearningOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { setData(await getLearningOverview()); setError(null); }
    catch (e: any) { setError(e?.message ?? "Couldn't load your learning."); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const open = (x: WorkItem) => router.push({ pathname: x.route.pathname, params: x.route.params } as any);

  const row = (x: WorkItem, section: Section["key"]) => {
    const due = section === "toDo" ? dueLabel(x.dueAt) : null;
    const urgent = needsAction(x.state) || (due ?? "").startsWith("Overdue");
    const label = section === "toReview" ? `${x.waiting ?? 1} waiting` : STATE_LABEL[x.state];
    return (
      <TouchableOpacity key={x.key} style={s.card} onPress={() => open(x)} accessibilityRole="button"
        accessibilityLabel={`${x.title}, ${x.context ?? SOURCE_LABEL[x.source]}. ${label}${due ? `. ${due}` : ""}`}>
        <Text style={s.kicker}>{SOURCE_LABEL[x.source]}</Text>
        <View style={s.row}>
          <Text style={[s.cardTitle, { flex: 1 }]}>{x.title}</Text>
          <Ionicons name="chevron-forward" size={16} color={c.accentGreen} />
        </View>
        {x.context ? <Text style={s.meta} numberOfLines={2}>{x.context}</Text> : null}
        <View style={s.row}>
          <View style={[s.pill, urgent && s.pillUrgent]}><Text style={[s.pillText, urgent && s.pillTextUrgent]}>{label}</Text></View>
          {due ? <Text style={[s.meta, (due ?? "").startsWith("Overdue") && s.overdue]}>{due}</Text> : null}
        </View>
        {section === "feedback" && x.feedback ? <Text style={s.feedback} numberOfLines={4}>{x.feedback}</Text> : null}
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      {/* Learning Centre + My Evaluations are one tile, "My Evaluations" (owner 2026-12-19). The evaluation engine's own
          screen (invitations, countdowns, evaluations I'm serving in) opens from the card below. */}
      <Stack.Screen options={{ title: "My Evaluations" }} />
      <Text style={s.title} accessibilityRole="header">My Evaluations</Text>
      <Text style={s.meta}>Your {COMPREHENSIVE_CHECKS} from Kingdom School, Kingdom Stories, Family Circle and Church in one place. Tap one to open it where you answer it.</Text>
      <TouchableOpacity style={s.card} onPress={() => router.push("/evaluation" as any)} accessibilityRole="button"
        accessibilityLabel="Evaluations: the reviews of your submissions, and invitations and evaluations you are serving in">
        <View style={s.row}>
          <Ionicons name="checkmark-done-circle-outline" size={20} color={c.accentGreen} />
          <Text style={[s.cardTitle, { flex: 1 }]}>Evaluations</Text>
          <Ionicons name="chevron-forward" size={16} color={c.accentGreen} />
        </View>
        <Text style={s.meta}>Who is reviewing your work, and the invitations and evaluations you are serving in.</Text>
      </TouchableOpacity>
      <LearningDashboard overview={data} failed={!!error} colors={c} />
      {error ? (
        <View style={s.card}>
          <Text style={s.error} accessibilityRole="alert">{error}</Text>
          <AppButton label="Try again" onPress={load} variant="secondary" />
        </View>
      ) : null}
      {!data && !error ? <ActivityIndicator style={{ marginTop: 24 }} color={c.accentGreen} /> : null}

      {data ? SECTIONS.map((sec) => {
        const items = data[sec.key];
        if (!items.length && !sec.empty) return null;
        return (
          <View key={sec.key} style={{ gap: 10 }}>
            <Text style={s.section} accessibilityRole="header">{sec.title}{items.length ? ` (${items.length})` : ""}</Text>
            {items.length ? items.map((x) => row(x, sec.key)) : <Text style={s.meta}>{sec.empty}</Text>}
          </View>
        );
      }) : null}

    </ScrollView>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    content: { padding: 16, gap: 10, paddingBottom: 48 },
    title: { fontSize: 22, color: c.textDark, fontFamily: "Inter_700Bold" },
    section: { fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold", marginTop: 12 },
    meta: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_400Regular" },
    overdue: { color: TC.error!, fontFamily: "Inter_600SemiBold" },
    error: { fontSize: 13, color: TC.error!, fontFamily: "Inter_500Medium" },
    card: { backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, padding: 14, gap: 6 },
    kicker: { fontSize: 11, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },
    cardTitle: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    feedback: { fontSize: 14, lineHeight: 20, color: c.textDark, fontFamily: "Inter_400Regular", borderLeftWidth: 3, borderLeftColor: c.accentGreen, paddingLeft: 10 },
    row: { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" },
    pill: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: withAlpha(c.accentGreen, 0.1) },
    pillUrgent: { backgroundColor: "rgba(217,164,65,0.18)" },
    pillText: { fontSize: 12, color: c.accentText!, fontFamily: "Inter_600SemiBold" },
    pillTextUrgent: { color: c.textDark },
  });
}
