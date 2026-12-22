// MY GROWTH hub (owner 2026-12-09) — since the simplification of 2026-12-21 the ONE way into growth: Home ("My Growth"
// under the tree) and Profile (the growth stage) open it; it is no longer a Learning tile. One place for everything about how the person is growing: their growth journey, forest,
// living tree, discipleship, relationships, lineage and progress. Each tile opens that feature's own existing screen
// (nothing is copied). The detailed verified-growth view (/my-growth) is one of the screens behind these.
import React, { useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, useWindowDimensions } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { IconButton } from "@/components/ui";
import LearningHub, { GROWTH_DESTINATIONS } from "@/components/LearningHub";
import { withScreenBoundary } from "@/components/ScreenErrorBoundary";
import { useGrowthStage } from "@/hooks/useGrowthStage";
import { STAGES } from "@/constants/stages";

function GrowthHub() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const { width } = useWindowDimensions();
  const wide = width >= 700;
  const { stageIndex, loading } = useGrowthStage();
  const stage = loading ? null : STAGES[stageIndex]?.name ?? null;

  return (
    <View style={[s.screen, { paddingTop: insets.top + 4 }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.header}>
        <IconButton icon="chevron-back" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)" as any))} color={c.textDark} />
      </View>
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: insets.bottom + 40 }]}>
        <Text style={s.title} accessibilityRole="header">My Growth</Text>
        <Text style={s.subtitle}>See how you're growing — your journey, your tree, your generational forest and your walk with others.</Text>
        {stage ? <Text style={s.stage}>Your growth stage: {stage}</Text> : null}
        <View style={{ height: 16 }} />
        <LearningHub colors={c} destinations={GROWTH_DESTINATIONS} columns={wide ? 4 : 2} />
      </ScrollView>
    </View>
  );
}

export default withScreenBoundary(GrowthHub, "growth");

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingBottom: 4, width: "100%", maxWidth: 980, alignSelf: "center" },
    headerTitle: { flex: 1, fontSize: 18, color: c.textDark, fontFamily: "Inter_700Bold" },
    scroll: { paddingHorizontal: 16, paddingTop: 8, width: "100%", maxWidth: 980, alignSelf: "center" },
    eyebrow: { fontSize: 12, lineHeight: 16, color: c.amber, fontFamily: "Inter_700Bold", letterSpacing: 1.2, textTransform: "uppercase" },
    title: { fontSize: 28, lineHeight: 34, color: c.textDark, fontFamily: "Inter_700Bold", letterSpacing: -0.6, marginTop: 4 },
    subtitle: { fontSize: 14.5, lineHeight: 21, color: c.textMuted, fontFamily: "Inter_500Medium", marginTop: 6 },
    stage: { fontSize: 13.5, color: c.primaryText!, fontFamily: "Inter_600SemiBold", marginTop: 10 },
  });
}
