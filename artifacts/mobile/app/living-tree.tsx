import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
  useWindowDimensions,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, useRouter, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import colors from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";
import { STAGES, PERSONAL_STAGE_COUNT } from "@/constants/stages";
import { getWatchGrowthPlan } from "@/constants/growthVideo";
import { GrowthVideoModal } from "@/components/GrowthVideoModal";
import { ForestTransition } from "@/components/ForestTransition";
import LivingTreeView from "@/components/growth/LivingTreeView";
import BotanicalModelView from "@/components/growth/BotanicalModelView";
import TreePartsPanel from "@/components/growth/TreePartsPanel";
import { useGrowthTree } from "@/hooks/useGrowthTree";
import { botanicalDevelopment } from "@/lib/botanicalDevelopment";
import { useGrowthStage, nextRequirementsMet } from "@/hooks/useGrowthStage";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import ReadableText from "@/components/ReadableText";
import ReadInBibleLink from "@/components/bible/ReadInBibleLink";
import { AppButton, IconButton } from "@/components/ui";
import { useTranslation } from "react-i18next";

export default function LivingTreeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { contentMaxWidth } = useLayout();
  const { profile } = useAuth();
  const { forestStats } = useData();
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ prevStage?: string; tab?: string }>();
  const [tab, setTab] = useState<"tree" | "forest">(params.tab === "forest" ? "forest" : "tree");
  const [videoPlan, setVideoPlan] = useState<{ start: number; end: number } | null>(null);
  const [showForestTransition, setShowForestTransition] = useState(false);
  const autoTriggeredRef = useRef(false);

  // The tree is the real Meshy 3D model of the person's growth MILESTONE (server-calculated), the same
  // stage the label shows, with one fruit per verified contribution (components/growth/LivingTreeView —
  // the same renderer as Home). Full tree / Roots / Canopy move the camera over the real model.
  // My Tree shows only VERIFIED growth (Growth Matrix + the shared tree data). The earlier points level,
  // legacy fruit catalogue and "lessons completed" counts are no longer shown here (owner brief 2026-11-14).
  const { stageIndex, journey } = useGrowthStage();
  const stage = STAGES[stageIndex];
  // Forest Builder is the highest personal stage (Forest of Nations is collective).
  const nextStage = stageIndex + 1 < PERSONAL_STAGE_COUNT ? STAGES[stageIndex + 1] : null;
  // Progress toward the next milestone: verified requirements met (counts, never points).
  const requirements = nextRequirementsMet(journey);
  // How the tree looks (appearance only) — from the same tree data the 3D tree draws; never the stage.
  const { tree: myTree, plan: myPlan } = useGrowthTree();
  const botany = botanicalDevelopment(stageIndex, myPlan);

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  async function handleWatchGrowth(prevStageIndex: number | null = null) {
    const seenKey = `forest_transition_seen_${profile?.id ?? "anon"}`;
    let hasSeen = false;
    try { hasSeen = (await AsyncStorage.getItem(seenKey)) === "true"; } catch {}

    const plan = getWatchGrowthPlan(stageIndex, prevStageIndex, hasSeen);
    if (plan.type === "segment" || plan.type === "levelup-video") {
      setVideoPlan({ start: plan.start, end: plan.end });
    } else if (plan.type === "forest-transition") {
      setShowForestTransition(true);
      try { await AsyncStorage.setItem(seenKey, "true"); } catch {}
    } else {
      setTab("forest");
    }
  }

  useEffect(() => {
    if (autoTriggeredRef.current) return;
    if (params.prevStage === undefined) return;
    autoTriggeredRef.current = true;
    const prevStageIndex = Number(params.prevStage);
    handleWatchGrowth(Number.isFinite(prevStageIndex) ? prevStageIndex : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.prevStage]);

  const countriesCount = forestStats.countriesReached.length;
  // What grew the tree: verified records only (the same shared tree data the 3D tree draws).
  const activities: { icon: keyof typeof Ionicons.glyphMap; label: string }[] = myTree ? [
    ...(myTree.roots.learningUnits > 0 ? [{ icon: "book" as const, label: `${myTree.roots.learningUnits} ${myTree.roots.learningUnits === 1 ? "learning unit" : "learning units"} passed` }] : []),
    ...(myTree.stems.practicalActions > 0 ? [{ icon: "hand-left-outline" as const, label: `${myTree.stems.practicalActions} verified practical ${myTree.stems.practicalActions === 1 ? "activity" : "activities"}` }] : []),
    ...(myTree.fruitTotals.verified > 0 ? [{ icon: "nutrition-outline" as const, label: `${myTree.fruitTotals.verified} verified ${myTree.fruitTotals.verified === 1 ? "contribution" : "contributions"}` }] : []),
    ...(myTree.roots.activeWeeks > 0 ? [{ icon: "calendar-outline" as const, label: `${myTree.roots.activeWeeks} active ${myTree.roots.activeWeeks === 1 ? "week" : "weeks"}` }] : []),
  ] : [];

  const isForestBuilder = stageIndex === 4;
  const isForestOfNations = stageIndex >= 5;
  const heroHeight = Math.min(screenWidth * 1.1, 400);

  return (
    <View style={[styles.screen, { paddingTop: topPad }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TouchableOpacity accessibilityRole="button" style={styles.back} onPress={() => router.back()}>
        <Ionicons name="chevron-back" size={20} color={colors.primaryGreen} />
        <Text style={styles.backLabel}>Back</Text>
      </TouchableOpacity>

      <View style={styles.segmentRow}>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.segmentBtn, tab === "tree" && styles.segmentBtnActive]}
          onPress={() => setTab("tree")}
        >
          <Text style={[styles.segmentText, tab === "tree" && styles.segmentTextActive]}>My Tree</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.segmentBtn, tab === "forest" && styles.segmentBtnActive]}
          onPress={() => setTab("forest")}
        >
          <Text style={[styles.segmentText, tab === "forest" && styles.segmentTextActive]}>Global Forest</Text>
        </TouchableOpacity>
      </View>

      {tab === "tree" && (
        <View style={[styles.videoHero, { width: screenWidth, height: heroHeight }]}>
          {/* Your living tree: your verified stage's Meshy model with your verified fruit, in the wind. */}
          <LivingTreeView
            stageIndex={stageIndex}
            mode="tree"
            showViewControls
            style={{ width: screenWidth, height: heroHeight }}
            extraControls={
              <IconButton variant="tinted" icon="expand-outline" accessibilityLabel="Open full screen"
                onPress={() => router.push({ pathname: "/tree-3d", params: { stage: String(stageIndex), mine: "1" } } as any)} />
            }
          />
          <View style={styles.videoHeroLabel} pointerEvents="none">
            <Text style={styles.videoHeroText}>{stage.name}</Text>
          </View>
          <AppButton label="Watch full growth story" onPress={() => handleWatchGrowth()} size="sm" icon="play" style={{ position: "absolute", top: 14, right: 14 }} />
        </View>
      )}

      {tab === "tree" ? (
        <ScrollView
          style={styles.screen}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 120 },
            centeredMaxWidth(contentMaxWidth),
          ]}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.introLabel}>PEER TO PEER GLOBAL DISCIPLESHIP NETWORK</Text>
          <Text style={styles.pageTitle}>The Living Tree</Text>
          <Text style={styles.pageDesc}>
            Your tree grows only from what has been verified: lessons you passed, practical activities
            someone confirmed, and help you gave that supported others. Invitations, messages and app
            opens never count.
          </Text>

          {/* Parts of my tree (owner 2026-12-19: replaces the separate "My Growth" card). Each part opens its
              verified records in the tree detail screen. */}
          <View style={{ marginBottom: 16 }}>
            <TreePartsPanel tree={myTree} onOpenSection={(sec) => router.push({ pathname: "/my-growth", params: { section: sec } } as any)} />
          </View>

          {/* Botanical development — kept apart from the Growth Stage: how the tree looks, never a rank */}
          <View style={styles.botanyCard}>
            <Text style={styles.botanyStage}>Your Growth Stage: <Text style={{ fontFamily: "Inter_700Bold" }}>{stage.name}</Text></Text>
            <Text style={styles.botanyTitle} accessibilityRole="header">Botanical development</Text>
            <Text style={styles.botanyText}>{botany.appearance}.</Text>
            {botany.features.map((f) => (
              <View key={f.id} style={styles.botanyRow} accessible accessibilityLabel={`${f.label}: ${f.explains}`}>
                <Text style={styles.botanyItem}>{f.label.charAt(0).toUpperCase() + f.label.slice(1)}</Text>
                <Text style={styles.botanyExplain}>{f.explains}</Text>
              </View>
            ))}
            <Text style={styles.botanyNote}>{botany.note}</Text>
            <AppButton label="How My Tree Grows" icon="leaf-outline" size="sm" variant="secondary" style={{ alignSelf: "flex-start", marginTop: 4 }}
              onPress={() => router.push("/botanical" as any)} />
          </View>

          {/* Lineage numbers (connected, disciples, countries) live once, in Discipleship lineage (owner 2026-12-19). */}
          <View style={styles.stageCard}>
            <View style={styles.stageTopRow}>
              <Text style={styles.stageOf}>STAGE {stageIndex + 1} OF {PERSONAL_STAGE_COUNT}</Text>
              <View style={styles.dots}>
                {STAGES.slice(0, PERSONAL_STAGE_COUNT).map((_, i) => (
                  <View key={i} style={[styles.dot, i === stageIndex ? styles.dotActive : i < stageIndex ? styles.dotDone : styles.dotLocked]} />
                ))}
              </View>
            </View>

            <View style={styles.stageNameRow}>
              <Text style={styles.stageName}>{stage.name}</Text>
            </View>

            {nextStage && (
              <View style={styles.progressSection}>
                <View style={styles.progressLabelRow}>
                  <Text style={styles.progressToward}>Growing toward {nextStage.name}</Text>
                  {requirements ? <Text style={styles.progressCount}>{requirements.met} of {requirements.total}</Text> : null}
                </View>
                <Text style={styles.pointsHint}>{requirements ? `${requirements.met} of ${requirements.total} requirements met for ${nextStage.name}.` : "See what the next milestone asks for in your growth journey."}</Text>
              </View>
            )}
            <AppButton label="See what's next" onPress={() => router.push("/stages")} variant="secondary" size="sm" icon="chevron-forward" iconPosition="trailing" style={{ alignSelf: "flex-start", marginTop: 10 }} />
          </View>

          <View style={styles.descSection}>
            <Text style={styles.descText}>{stage.description}</Text>
            <View style={styles.verseBlock}>
              <ReadableText style={styles.verseItalic}>{stage.verse} — {stage.verseRef}</ReadableText>
              <ReadInBibleLink reference={stage.verseRef} />
            </View>
          </View>

          {activities.length > 0 && (
            <View style={styles.grewSection}>
              <Text style={styles.grewLabel}>WHAT GREW YOUR TREE</Text>
              <View style={styles.grewChips}>
                {activities.map((a, i) => (
                  <View key={i} style={styles.chip}>
                    <Ionicons name={a.icon} size={13} color={colors.accentGreen} />
                    <Text style={styles.chipText}>{a.label}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* From the verified ledger: each fruit one contribution; the story from recorded events only. */}
          <AppButton label="Fruit Harvest" onPress={() => router.push("/fruit-harvest" as any)} variant="secondary" icon="nutrition-outline" style={{ marginBottom: 8 }} />
          <AppButton label="Growth Story" onPress={() => router.push("/growth-timeline" as any)} variant="secondary" icon="time-outline" style={{ marginBottom: 8 }} />
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={styles.forestHeader}>
            {/* The collective Forest of Nations (owner's Meshy globe) — what everyone grows together, never a
                personal stage. Tap for full screen. "Not available yet" until it is hosted. */}
            <View style={styles.nationsCard}>
              <BotanicalModelView assetId="forest-of-nations-3d-landscape" compact background={colors.card} style={styles.nationsGlobe}
                onPress={() => router.push({ pathname: "/tree-3d", params: { forest: "1" } } as any)} accessibilityHint="Opens the Forest of Nations in 3D" />
              <Text style={styles.nationsTitle}>Forest of Nations</Text>
              <Text style={styles.nationsText}>What P2P Global&apos;s participants grow together, across the nations. Not a personal stage.</Text>
            </View>
            {(isForestBuilder || isForestOfNations) && (
              <View style={[styles.stageBanner, isForestOfNations && styles.stageBannerNations]}>
                <Ionicons name={isForestOfNations ? "globe-outline" : "people-outline"} size={26} color={colors.primaryGreen} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.stageBannerTitle}>{isForestOfNations ? "Forest of Nations" : "Forest Builder"}</Text>
                  <Text style={styles.stageBannerText}>
                    {isForestOfNations
                      ? `Your disciples are now active in ${countriesCount} nation${countriesCount === 1 ? "" : "s"} — generations shelter and multiply one another.`
                      : "You've raised a disciple who is now discipling others — you are no longer only growing, you are helping others take root."}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* The people growing from you are shown once, in Generational Forest (owner 2026-12-19). */}
          <View style={[styles.list, centeredMaxWidth(contentMaxWidth)]}>
            <AppButton label="Generational Forest" onPress={() => router.push("/forest" as any)} icon="git-network-outline" />
          </View>
        </View>
      )}

      {videoPlan && (
        <GrowthVideoModal
          startSec={videoPlan.start}
          endSec={videoPlan.end}
          stageName={stage.name}
          requirementsMet={requirements}
          nextStageName={nextStage?.name ?? null}
          onClose={() => setVideoPlan(null)}
        />
      )}

      {showForestTransition && (
        <ForestTransition
          onDone={() => {
            setShowForestTransition(false);
            setTab("forest");
          }}
        />
      )}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.lightCream },
  content: { paddingHorizontal: 20 },

  treeSceneCard: {
    backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.borderBeige,
    padding: 16, alignItems: "center", marginBottom: 20,
  },
  treeStageName: { fontSize: 18, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  treeStageDesc: { fontSize: 12, color: colors.textMid, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 2, marginBottom: 10 },
  treeStageProgressBg: { width: "80%", height: 5, backgroundColor: colors.progressTrack, borderRadius: 3, overflow: "hidden", marginBottom: 12 },
  treeStageProgressFill: { height: 5, backgroundColor: colors.accentGreen, borderRadius: 3 },
  limitNote: { flexDirection: "row", gap: 6, alignItems: "flex-start", backgroundColor: `${colors.amber}14`, borderRadius: 10, padding: 8, marginBottom: 10, alignSelf: "stretch" },
  limitNoteText: { flex: 1, fontSize: 12, fontFamily: "Inter_500Medium", color: colors.textMid },
  fruitSection: { alignSelf: "stretch", gap: 8 },
  fruitHeading: { fontSize: 13, fontFamily: "Inter_700Bold", color: colors.textDark },
  fruitEmpty: { fontSize: 13, fontFamily: "Inter_400Regular", color: colors.textMuted },
  fruitChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  fruitChip: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, justifyContent: "center", backgroundColor: colors.lightCream, borderWidth: 1, borderColor: colors.borderBeige },
  fruitChipText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: colors.textDark },
  accessibleToggle: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 12 },
  accessibleToggleText: { fontSize: 12, color: colors.accentText!, fontFamily: "Inter_600SemiBold" },

  back: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8, marginLeft: 20, marginBottom: 8, alignSelf: "flex-start" },
  backLabel: { fontSize: 15, color: colors.primaryText!, fontFamily: "Inter_500Medium" },

  segmentRow: {
    flexDirection: "row", marginHorizontal: 20, marginBottom: 12,
    backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.borderBeige, padding: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: "center" },
  segmentBtnActive: { backgroundColor: colors.primaryGreen },
  segmentText: { fontSize: 13, fontWeight: "600", color: colors.textMid, fontFamily: "Inter_600SemiBold" },
  segmentTextActive: { color: "#fff" },

  introLabel: { fontSize: 10, letterSpacing: 1.5, color: colors.amber, fontFamily: "Inter_600SemiBold", textAlign: "center", marginBottom: 6 },
  pageTitle: { fontSize: 26, fontWeight: "700", color: colors.primaryText!, fontFamily: "Inter_700Bold", textAlign: "center", marginBottom: 10 },
  pageDesc: { fontSize: 14, color: colors.textMid, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22, marginBottom: 20 },

  statRowsCard: {
    backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.borderBeige,
    marginBottom: 16, overflow: "hidden",
  },
  statRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14 },
  statRowLabel: { fontSize: 14, color: colors.textMid, fontFamily: "Inter_500Medium" },
  statRowValue: { fontSize: 16, fontWeight: "700", color: colors.primaryText!, fontFamily: "Inter_700Bold" },
  statRowDivider: { height: 1, backgroundColor: colors.borderBeige, marginHorizontal: 16 },

  stageCard: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.borderBeige, padding: 16, marginBottom: 16 },
  stageTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  stageOf: { fontSize: 11, letterSpacing: 0.8, color: colors.textMuted, fontFamily: "Inter_600SemiBold" },
  dots: { flexDirection: "row", gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotDone: { backgroundColor: colors.accentGreen },
  dotActive: { backgroundColor: colors.amber, width: 10, height: 10, borderRadius: 5 },
  dotLocked: { backgroundColor: colors.borderBeige },
  stageNameRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 14 },
  stageEmoji: { fontSize: 22 },
  stageName: { fontSize: 22, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },

  progressSection: { gap: 6 },
  progressLabelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  progressToward: { fontSize: 13, color: colors.textMid, fontFamily: "Inter_500Medium" },
  progressCount: { fontSize: 13, color: colors.textMuted, fontFamily: "Inter_500Medium" },
  progressBarBg: { height: 6, backgroundColor: colors.progressTrack, borderRadius: 3 },
  progressBarFill: { height: 6, backgroundColor: colors.progressFill, borderRadius: 3 },
  pointsHint: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular", marginTop: 2 },

  videoHero: { position: "relative", backgroundColor: "#0B0B0B", alignSelf: "center" },
  videoHeroLabel: {
    position: "absolute", top: 14, left: 14, flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: "rgba(0,0,0,0.48)", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6,
  },
  videoHeroText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },

  botanyCard: { borderRadius: 16, marginBottom: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, padding: 16, gap: 6 },
  botanyStage: { fontSize: 14, color: colors.textDark, fontFamily: "Inter_500Medium" },
  botanyTitle: { fontSize: 12, letterSpacing: 0.6, color: colors.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", marginTop: 6 },
  botanyText: { fontSize: 14, color: colors.textMid, fontFamily: "Inter_400Regular", lineHeight: 20 },
  botanyRow: { gap: 1, paddingVertical: 4 },
  botanyItem: { fontSize: 14, color: colors.textDark, fontFamily: "Inter_600SemiBold" },
  botanyExplain: { fontSize: 12.5, color: colors.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
  botanyNote: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_500Medium", lineHeight: 17, marginTop: 4 },
  treeDataCard: {
    borderRadius: 16, marginBottom: 20, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.borderBeige, alignItems: "center", paddingVertical: 16,
  },
  treeStageLabel: { fontSize: 17, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  treeStatsRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  treeStatItem: { fontSize: 13, color: colors.textMuted, fontFamily: "Inter_500Medium" },
  treeStatDot: { color: colors.textMuted },

  descSection: { marginBottom: 20 },
  descText: { fontSize: 15, color: colors.textMid, fontFamily: "Inter_400Regular", lineHeight: 24, marginBottom: 12 },
  verseBlock: { borderLeftWidth: 3, borderLeftColor: colors.accentGreen, paddingLeft: 12 },
  verseItalic: { fontSize: 14, color: colors.textDark, fontStyle: "italic", fontFamily: "Inter_400Regular", lineHeight: 22 },

  grewSection: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.borderBeige, padding: 16, marginBottom: 16, gap: 10 },
  grewLabel: { fontSize: 11, letterSpacing: 1.2, color: colors.amber, fontFamily: "Inter_600SemiBold" },
  grewChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: `${colors.accentGreen}1a`, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5,
    borderWidth: 1, borderColor: `${colors.accentGreen}33`,
  },
  chipText: { fontSize: 12, color: colors.accentText!, fontFamily: "Inter_500Medium" },

  forestHeader: { paddingHorizontal: 20 },
  nationsCard: { borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, padding: 12, gap: 4, marginBottom: 12 },
  nationsGlobe: { height: 200, borderRadius: 12, overflow: "hidden" },
  nationsTitle: { fontSize: 16, color: colors.textDark, fontFamily: "Inter_700Bold", marginTop: 4 },
  nationsText: { fontSize: 13, color: colors.textMid, fontFamily: "Inter_400Regular", lineHeight: 18 },
  stageBanner: {
    flexDirection: "row", gap: 10, alignItems: "center",
    backgroundColor: `${colors.accentGreen}14`, borderRadius: 14, borderWidth: 1, borderColor: `${colors.accentGreen}40`,
    padding: 12, marginBottom: 12,
  },
  stageBannerNations: { backgroundColor: "rgba(201,180,138,0.12)", borderColor: "rgba(201,180,138,0.35)" },
  stageBannerEmoji: { fontSize: 26 },
  stageBannerTitle: { fontSize: 14, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold", marginBottom: 2 },
  stageBannerText: { fontSize: 12, color: colors.textMid, fontFamily: "Inter_400Regular", lineHeight: 18 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 40, gap: 12 },
  emptyTitle: { fontSize: 18, fontWeight: "600", color: colors.textDark, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  emptyText: { fontSize: 14, color: colors.textMuted, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22 },
  list: { paddingHorizontal: 16, paddingTop: 12 },
  nodeWrapper: { marginBottom: 8 },
  nodeRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  expandBtn: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  nodeCard: {
    flex: 1, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.borderBeige,
    padding: 12, flexDirection: "row", gap: 10, alignItems: "center",
  },
  rootNode: { borderColor: colors.accentGreen, backgroundColor: `${colors.accentGreen}0f` },
  avatarCircle: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, backgroundColor: colors.cardBeige, alignItems: "center", justifyContent: "center" },
  avatarInitial: { fontSize: 16, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  nodeName: { fontSize: 13, fontWeight: "600", color: colors.textDark, fontFamily: "Inter_600SemiBold" },
  nodeRealName: { fontSize: 11, color: colors.textMuted, fontFamily: "Inter_400Regular", marginTop: 1 },
  rootNodeName: { color: colors.primaryText! },
  nodeMeta: { flexDirection: "row", gap: 8, marginTop: 4, alignItems: "center" },
  rolePill: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  roleText: { fontSize: 10, fontWeight: "600", fontFamily: "Inter_600SemiBold" },
  nodeCountry: { fontSize: 11, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  levelPill: { backgroundColor: colors.cardBeige, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  levelText: { fontSize: 11, fontWeight: "700", color: colors.textMid, fontFamily: "Inter_700Bold" },
  children: { flexDirection: "row", marginTop: 4 },
  branchLine: { width: 2, backgroundColor: colors.borderBeige, marginLeft: 28, marginRight: 8, borderRadius: 1 },
}));
