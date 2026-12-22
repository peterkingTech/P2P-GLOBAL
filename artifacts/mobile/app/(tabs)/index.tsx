import { withAlpha } from "@/lib/colorUtils";
import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
  RefreshControl,
  Image,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/contexts/AuthContext";
import {
  useData,
  KingdomSchoolStatus,
  KINGDOM_SCHOOL_STATUS_LABELS,
  getModuleProgressCounts,
  getKingdomSchoolStatus,
} from "@/contexts/DataContext";
import { getApiUrl } from "@/lib/apiUrl";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/components/Avatar";
import ReadableText from "@/components/ReadableText";
import { AppButton } from "@/components/ui";
import { currentModule as currentModuleOf } from "@/lib/learningHome";
import { STAGES, PERSONAL_STAGE_COUNT } from "@/constants/stages";
import LivingTreeView from "@/components/growth/LivingTreeView";
import { useGrowthTree } from "@/hooks/useGrowthTree";
import { botanicalDevelopment } from "@/lib/botanicalDevelopment";
import { useGrowthStage, nextRequirementsMet } from "@/hooks/useGrowthStage";
import { withScreenBoundary } from "@/components/ScreenErrorBoundary";
import { GUIDE_VERSION, loadIntroSeen, markIntroSeen } from "@/lib/getStarted";
import { dailyWordByRef } from "@/lib/dailyWord";
import SyncStatusBanner from "@/components/offline/SyncStatusBanner";
import { heroPalette } from "@/constants/themeTokens";

// Time-of-day palette for the greeting header. No stock imagery exists in
// the project, so the "sunrise / daylight / night" feeling comes from
// gradients in the selected theme's own colour (constants/themeTokens heroPalette), always dark enough for white
// text to stay readable.
type DayPart = "morning" | "afternoon" | "evening";
const HERO_ICON: Record<DayPart, keyof typeof Ionicons.glyphMap> = {
  morning: "sunny-outline",
  afternoon: "partly-sunny-outline",
  evening: "moon-outline",
};

// Greeting and Daily Word as ONE spiritual welcome. The verse comes from the
// existing dailyVerse in DataContext; tapping it opens Daily Word (/daily-word:
// the verse in the person's translation + Today's Instruction, 2026-11-18).
function HomeHero({ dayPart, greetingLine, firstName, verse, photoUrl, onPressAvatar, onPressVerse, styles, palette }: {
  dayPart: DayPart; greetingLine: string; firstName: string; palette: ReturnType<typeof heroPalette>;
  verse: { text: string; ref: string } | null; photoUrl: string | null;
  onPressAvatar: () => void; onPressVerse: () => void; styles: ReturnType<typeof makeStyles>;
}) {
  // The catalogue entry for the verse Home shows (looked up by reference, so Home, widgets and /daily-word agree).
  const instruction = verse ? dailyWordByRef(verse.ref) : null;
  return (
    <LinearGradient colors={palette.gradient} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={styles.hero}>
      <View style={styles.heroTopRow}>
        <TouchableOpacity onPress={onPressAvatar} accessibilityRole="button" accessibilityLabel="Open your profile" hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
          <Avatar photoUrl={photoUrl} name={firstName || "You"} size={40} />
        </TouchableOpacity>
        <Ionicons name={HERO_ICON[dayPart]} size={26} color={palette.highlight} />
      </View>
      {/* One line (owner 2026-11-27): "Good morning, Peter 👋" — the name stays bold */}
      <Text style={styles.heroGreeting} accessibilityRole="header">
        {greetingLine}{firstName ? ", " : ""}
        {!!firstName && <Text style={styles.heroName}>{firstName}{" "}👋</Text>}
      </Text>
      {verse && (
        <TouchableOpacity style={[styles.heroVerseWrap, { borderLeftColor: palette.highlightFaint }]} onPress={onPressVerse} accessibilityRole="button"
          accessibilityLabel={`Daily Word, ${verse.ref}`} accessibilityHint="Opens the verse in your translation with Today's Instruction">
          <Text style={[styles.heroDwLabel, { color: palette.highlight }]}>DAILY WORD{instruction?.theme ? ` · ${instruction.theme.toUpperCase()}` : ""}</Text>
          <Text style={styles.heroVerseText}>"{verse.text}"</Text>
          <ReadableText style={[styles.heroVerseRef, { color: palette.highlight }]}>— {verse.ref}</ReadableText>
          {instruction?.instruction ? (
            <View style={styles.heroInstr}>
              <Text style={styles.heroInstrLabel}>Today's Instruction</Text>
              <Text style={styles.heroInstrText}>{instruction.instruction}</Text>
            </View>
          ) : null}
          <View style={[styles.heroDwBtn, { backgroundColor: palette.highlight }]}>
            <Ionicons name="book-outline" size={15} color={palette.onHighlight} />
            <Text style={[styles.heroDwBtnText, { color: palette.onHighlight }]}>Open Daily Word</Text>
          </View>
        </TouchableOpacity>
      )}
    </LinearGradient>
  );
}

// Same "current module" rule as the Kingdom School tab (learn.tsx): the first
// unlocked module that still has lessons left. Only real data is shown — no
// time-remaining figure, because modules don't carry one.
function ContinueJourneyCard({ module, status, onOpenModule, onExplore, styles, colors, t }: {
  module: { id: string; title: string; lessonCount: number; completedLessons: number; imageUrl?: string } | null;
  status: KingdomSchoolStatus; onOpenModule: (id: string) => void; onExplore: () => void;
  styles: ReturnType<typeof makeStyles>; colors: AppColors; t: (k: string, o?: Record<string, unknown>) => string;
}) {
  const complete = status === "foundation_complete" || status === "guiding_others";

  if (module && module.lessonCount > 0) {
    const current = Math.min(module.completedLessons + 1, module.lessonCount);
    const pct = Math.round((module.completedLessons / module.lessonCount) * 100);
    return (
      <TouchableOpacity
        style={styles.ksContinueCard}
        activeOpacity={0.9}
        onPress={() => onOpenModule(module.id)}
        accessibilityRole="button"
        accessibilityLabel={`${module.title}, ${t("home.lessonOf", { current, total: module.lessonCount })}`}
      >
        {module.imageUrl ? (
          <Image source={{ uri: module.imageUrl }} style={styles.ksThumb} resizeMode="cover" />
        ) : (
          <LinearGradient colors={colors.monochrome ? ["#3A3A3A", "#1A1A1A"] : [colors.accentGreen, colors.primaryGreen]} style={[styles.ksThumb, styles.ksThumbFallback]}>
            <Ionicons name="book" size={26} color="#fff" />
          </LinearGradient>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.ksModuleTitle} numberOfLines={2}>{module.title}</Text>
          <Text style={styles.ksModuleMeta}>{t("home.lessonOf", { current, total: module.lessonCount })}</Text>
          <View style={styles.ksBarBg}>
            <View style={[styles.ksBarFill, { width: `${pct}%` as any }]} />
          </View>
        </View>
        <View style={styles.ksPlay}>
          <Ionicons name="play" size={20} color="#fff" style={{ marginLeft: 2 }} />
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity style={styles.ksContinueCard} activeOpacity={0.9} onPress={onExplore} accessibilityRole="button">
      <LinearGradient
        colors={complete ? ["#E0A441", "#B07A24"] : ["#1D9E75", "#0F6E56"]}
        style={[styles.ksThumb, styles.ksThumbFallback]}
      >
        <Ionicons name={complete ? "leaf" : "compass"} size={26} color="#fff" />
      </LinearGradient>
      <View style={{ flex: 1 }}>
        <Text style={styles.ksModuleTitle}>
          {complete ? KINGDOM_SCHOOL_STATUS_LABELS[status] : t("home.beginJourney")}
        </Text>
        <Text style={styles.ksModuleMeta}>{complete ? t("home.foundationCompleteSub") : t("home.beginJourneySub")}</Text>
        <Text style={[styles.ksExploreText, { color: colors.accentText! }]}>{t("home.exploreKingdomSchool")} →</Text>
      </View>
    </TouchableOpacity>
  );
}

// Surfaces an unresponded Elijah Protocol pastoral-care message (see
// GET /pastoral-care/pending/:userId). This app has no push-notification
// tap-routing infrastructure, so this Home-screen card — not a notification
// tap — is the real way a returning user reaches elijah-response.tsx.
function ElijahCheckInCard({ onPress, colors }: { onPress: () => void; colors: any }) {
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity accessibilityRole="button" style={styles.elijahCard} activeOpacity={0.9} onPress={onPress}>
      <View style={styles.elijahIconWrap}>
        <Ionicons name="leaf-outline" size={20} color={colors.amber} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.elijahTitle}>We noticed you have been quiet</Text>
        <Text style={styles.elijahSub}>Tap to see a gentle word — no pressure.</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.amber} />
    </TouchableOpacity>
  );
}

// One-time card set by completion.tsx's Phase4Commission the moment a user
// becomes peer-guide eligible (see guideInvitationPending:<userId> in
// AsyncStorage) — shown once, then cleared, never re-shown after that.
function PeerGuideAlertCard({ count, onPress, colors }: { count: number; onPress: () => void; colors: any }) {
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity accessibilityRole="button" style={styles.elijahCard} activeOpacity={0.9} onPress={onPress}>
      <View style={styles.elijahIconWrap}>
        <Text style={{ fontSize: 16 }}>📞</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.elijahTitle}>{count} disciple{count === 1 ? "" : "s"} could use a check-in</Text>
        <Text style={styles.elijahSub}>Tap to see who, and call them.</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.amber} />
    </TouchableOpacity>
  );
}

function GuideInvitationCard({ onFind, onDismiss, colors }: { onFind: () => void; onDismiss: () => void; colors: any }) {
  const styles = makeStyles(colors);
  return (
    <View style={styles.guideInviteCard}>
      <TouchableOpacity accessibilityLabel="Close" accessibilityRole="button" style={styles.recDismissBtn} onPress={onDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Ionicons name="close" size={16} color="rgba(255,255,255,0.6)" />
      </TouchableOpacity>
      <Text style={styles.guideInviteTitle}>Someone is waiting for a guide like you.</Text>
      <Text style={styles.guideInviteSub}>Ready to meet them?</Text>
      <AppButton label="Find Someone to Guide" onPress={onFind} style={{ alignSelf: "flex-start", marginTop: 14 }} />
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    whatsNew: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 16, marginBottom: 16, backgroundColor: c.card, borderWidth: 1, borderColor: c.accentGreen },
    whatsNewTitle: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    whatsNewBody: { fontSize: 13, color: c.textMid, fontFamily: "Inter_400Regular", lineHeight: 18 },
    container: { flex: 1, backgroundColor: c.lightCream },
    content: { paddingHorizontal: 20 },

    // Greeting + Daily Word hero. Always dark (gradient), so text is white
    // regardless of the user's light/dark theme.
    hero: { borderRadius: 24, padding: 20, paddingBottom: 22, marginBottom: 16, overflow: "hidden" },
    heroTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
    heroGreeting: { fontSize: 22, lineHeight: 30, color: "rgba(255,255,255,0.9)", fontFamily: "Inter_500Medium" },
    heroName: { fontSize: 22, color: "#fff", fontFamily: "Inter_700Bold" },
    heroVerseWrap: { marginTop: 14, borderLeftWidth: 2, borderLeftColor: "rgba(242,201,120,0.6)", paddingLeft: 12 },
    heroVerseText: { fontSize: 15, lineHeight: 23, color: "rgba(255,255,255,0.92)", fontFamily: "Inter_400Regular" },
    heroDwLabel: { fontSize: 11, letterSpacing: 0.8, color: "rgba(242,201,120,0.95)", fontFamily: "Inter_700Bold", marginBottom: 6 },
    heroInstr: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.15)" },
    heroInstrLabel: { fontSize: 10, color: "rgba(255,255,255,0.7)", fontFamily: "Inter_700Bold", marginBottom: 2 }, // smaller than the verse (owner 2026-11-18)
    heroInstrText: { fontSize: 12, lineHeight: 17, color: "rgba(255,255,255,0.85)", fontFamily: "Inter_400Regular" },
    heroDwBtn: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginTop: 12, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: "rgba(242,201,120,0.95)" },
    heroDwBtnText: { fontSize: 13, color: "#0B1F19", fontFamily: "Inter_700Bold" },
    heroVerseRef: { fontSize: 13, color: "rgba(242,201,120,0.95)", marginTop: 8, fontFamily: "Inter_600SemiBold" },

    // Growth stage: the stage's 3D still on top, the next milestone underneath.
    growthCard: {
      borderRadius: 22, overflow: "hidden", marginBottom: 20,
      backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige,
    },
    treeCard: { aspectRatio: 1, width: "100%", position: "relative" },
    treeShade: { position: "absolute", left: 0, right: 0, bottom: 0, height: "30%" },
    growthBody: { padding: 16, gap: 6 },
    stageLine: { fontSize: 14, color: c.textDark, fontFamily: "Inter_500Medium" },
    stageLineName: { fontFamily: "Inter_700Bold" },
    botanyLine: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17, marginBottom: 4 },
    stageOverlay: { position: "absolute", bottom: 14, left: 14, backgroundColor: "rgba(0,0,0,0.62)", borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 },
    stageOverlayText: { color: "#fff", fontSize: 18, fontFamily: "Inter_700Bold" },
    stageOfText: { color: "rgba(255,255,255,0.92)", fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 1 },
    arrowOverlay: {
      position: "absolute", top: 14, right: 14, backgroundColor: "rgba(0,0,0,0.35)",
      width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center",
    },
    progressLabelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    progressToward: { flex: 1, fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    progressCount: { fontSize: 14, color: c.accentText!, fontFamily: "Inter_700Bold" },
    progressBarBg: { height: 8, backgroundColor: c.progressTrack, borderRadius: 4, overflow: "hidden" },
    progressBarFill: { height: 8, backgroundColor: c.progressFill, borderRadius: 4 },
    progressHint: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },
    forestLinkRow: {
      flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 40,
      marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.borderBeige,
    },
    forestLinkText: { fontSize: 13, color: c.textDark, fontFamily: "Inter_600SemiBold", flex: 1 },

    sectionHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, marginTop: 4 },
    sectionHeading: { flex: 1, fontSize: 17, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },

    // Continue Your Kingdom School Journey
    ksContinueCard: {
      flexDirection: "row", alignItems: "center", gap: 14,
      backgroundColor: c.card, borderRadius: 20, borderWidth: 1, borderColor: c.borderBeige,
      padding: 12, marginBottom: 22,
    },
    ksThumb: { width: 76, height: 76, borderRadius: 14 },
    ksThumbFallback: { alignItems: "center", justifyContent: "center" },
    ksModuleTitle: { fontSize: 16, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    ksModuleMeta: { fontSize: 13, color: c.textMuted, marginTop: 3, fontFamily: "Inter_400Regular" },
    ksBarBg: { height: 5, borderRadius: 3, backgroundColor: c.progressTrack, marginTop: 10, overflow: "hidden" },
    ksBarFill: { height: 5, borderRadius: 3, backgroundColor: c.accentGreen },
    ksPlay: {
      width: 48, height: 48, borderRadius: 24, backgroundColor: c.accentGreen,
      alignItems: "center", justifyContent: "center",
    },
    ksExploreText: { fontSize: 13, marginTop: 8, fontFamily: "Inter_700Bold" },

    // Close button on the guide invitation
    recDismissBtn: { position: "absolute", top: 8, right: 8, padding: 4 },

    elijahCard: {
      flexDirection: "row", alignItems: "center", gap: 12,
      backgroundColor: withAlpha(c.amber, 0.08), borderRadius: 16, borderWidth: 1, borderColor: withAlpha(c.amber, 0.25),
      padding: 14, marginBottom: 16,
    },
    elijahIconWrap: { width: 40, height: 40, borderRadius: 12, backgroundColor: withAlpha(c.amber, 0.15), alignItems: "center", justifyContent: "center" },
    elijahTitle: { fontSize: 14, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold" },
    elijahSub: { fontSize: 12, color: c.textMuted, marginTop: 2, fontFamily: "Inter_400Regular" },

    guideInviteCard: {
      backgroundColor: heroPalette(c, "afternoon").gradient[1], borderRadius: 16, padding: 16, marginBottom: 16, position: "relative",
    },
    guideInviteTitle: { fontSize: 15, fontWeight: "700", color: "#fff", fontFamily: "Inter_700Bold", paddingRight: 20 },
    guideInviteSub: { fontSize: 13, color: "rgba(255,255,255,0.7)", fontFamily: "Inter_400Regular", marginTop: 4 },
    guideInviteBtn: { backgroundColor: heroPalette(c, "afternoon").highlight, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 10, alignSelf: "flex-start", marginTop: 14 },
    guideInviteBtnText: { fontSize: 13, fontWeight: "700", color: heroPalette(c, "afternoon").onHighlight, fontFamily: "Inter_700Bold" },

    evalCard: {
      backgroundColor: withAlpha(c.amber, 0.1),
      borderRadius: 14, borderWidth: 1, borderColor: withAlpha(c.amber, 0.3),
      padding: 14, flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12,
    },
    evalIconWrap: { position: "relative" },
    evalBadge: {
      position: "absolute", top: -6, right: -8,
      backgroundColor: "#C0392B", borderRadius: 9,
      minWidth: 18, height: 18, paddingHorizontal: 4,
      alignItems: "center", justifyContent: "center",
    },
    evalBadgeText: { color: "#fff", fontSize: 10, fontWeight: "700", fontFamily: "Inter_700Bold" },
    evalTitle: { fontSize: 14, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold" },
    evalSub: { fontSize: 12, color: c.textMid, marginTop: 2, fontFamily: "Inter_400Regular" },

  });
}

// Home is a calm starting point: the greeting with the Daily Word, the
// person's growth stage (their 3D tree, opening the Living Tree), the
// updates that need this person (shown only when present), and one next
// step. The other former dashboard widgets live in their own places:
// journey and My P2P in Profile (My growth / My space), families and church
// in Discover's community entry, the recommended plans on the Plans screen,
// messages in the Messages tab. Native home-screen widgets are separate
// (WidgetSyncHost in app/_layout.tsx) and unchanged.
function HomeTab() {
  const insets = useSafeAreaInsets();
  const capsuleTopInset = useTabCapsuleTopInset(insets.top);
  const tabScrollRef = React.useRef<ScrollView>(null);
  useScrollToTopOnTabReselect("index", tabScrollRef);
  const router = useRouter();
  const { profile } = useAuth();
  const { dailyVerse, isLoading, refreshData, pendingEvaluations, modules, forestStats } = useData();
  const { colors } = useTheme();

  const styles = makeStyles(colors);
  const { contentMaxWidth, isTablet, screenWidth, screenHeight } = useLayout();
  // The growth MILESTONE (server-calculated) decides the tree shown, everywhere.
  const { stageIndex, journey } = useGrowthStage();
  // How the tree looks (appearance only), from the same tree data the 3D tree draws — never the stage.
  const botany = botanicalDevelopment(stageIndex, useGrowthTree().plan);
  const stage = STAGES[stageIndex];
  const nextStage = stageIndex + 1 < PERSONAL_STAGE_COUNT ? STAGES[stageIndex + 1] : null;
  const requirements = nextRequirementsMet(journey);
  const { t } = useTranslation();

  const { modulesStarted, modulesCompleted, totalModules } = getModuleProgressCounts(modules);
  // No persistent "active mentee" relationship exists yet — see the same
  // note in learn.tsx; always false until a real peer-guide/mentee tracking
  // system is built.
  const kingdomSchoolStatus = getKingdomSchoolStatus(modulesStarted, modulesCompleted, totalModules, false);

  const [pendingElijahCheckIn, setPendingElijahCheckIn] = useState(false);
  const [pendingGuideAlertCount, setPendingGuideAlertCount] = useState(0);
  const [showGuideInvitation, setShowGuideInvitation] = useState(false);

  useEffect(() => {
    if (!profile?.id) return;
    let cancelled = false;
    AsyncStorage.getItem(`guideInvitationPending:${profile.id}`).then((v) => {
      if (!cancelled && v) setShowGuideInvitation(true);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [profile?.id]);

  // "What's new" (2026-11-18): someone who finished onboarding before the guide's current version sees ONE
  // dismissible card pointing at the new steps — never a forced replay. New participants get the full
  // introduction right after onboarding instead (app/(auth)/journey.tsx), so they never see this card.
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  useEffect(() => {
    if (!profile?.id || !profile.onboardingJourneyCompletedAt) return;
    let cancelled = false;
    void loadIntroSeen(profile.id).then((seen) => { if (!cancelled && seen < GUIDE_VERSION) setShowWhatsNew(true); });
    return () => { cancelled = true; };
  }, [profile?.id, profile?.onboardingJourneyCompletedAt]);
  const closeWhatsNew = useCallback((open: boolean) => {
    setShowWhatsNew(false);
    if (profile?.id) void markIntroSeen(profile.id);
    if (open) router.push("/get-started?whatsNew=1" as any);
  }, [profile?.id, router]);

  const dismissGuideInvitation = useCallback(async () => {
    setShowGuideInvitation(false);
    if (profile?.id) await AsyncStorage.removeItem(`guideInvitationPending:${profile.id}`);
  }, [profile?.id]);

  useEffect(() => {
    if (!profile?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${getApiUrl()}/pastoral-care/pending/${profile.id}`);
        const data = await res.json();
        if (!cancelled) setPendingElijahCheckIn(!!data);
      } catch {
        // Not critical — the card simply doesn't show this load.
      }
    })();
    return () => { cancelled = true; };
  }, [profile?.id]);

  // Pending "please check in" alerts for this user as a PEER GUIDE (not the
  // Elijah card above, which is for THEIR own inactivity) — same
  // no-push-tap-routing reasoning, surfaced as a Home card instead.
  useEffect(() => {
    if (!profile?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${getApiUrl()}/pastoral-care/guide-alerts/${profile.id}`);
        const data = await res.json();
        if (!cancelled && Array.isArray(data)) setPendingGuideAlertCount(data.length);
      } catch {
        // Not critical — the card simply doesn't show this load.
      }
    })();
    return () => { cancelled = true; };
  }, [profile?.id]);

  const firstName = profile?.displayName?.split(" ")[0] ?? "";
  // Same thresholds as before, evaluated on the device's local clock.
  const hour = new Date().getHours();
  const dayPart: DayPart = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const timeGreeting =
    dayPart === "morning" ? t("home.goodMorning") : dayPart === "afternoon" ? t("home.goodAfternoon") : t("home.goodEvening");

  // Same rule as the Kingdom School tab's "current module" (learn.tsx).
  const currentModule = currentModuleOf(modules);
  const goToKingdomSchool = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push("/kingdom-school" as any); };
  const go = (route: string) => () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push(route as any); };

  const topPad = insets.top + capsuleTopInset + (Platform.OS === "web" ? 67 : 0);

  return (
    <ScrollView
      ref={tabScrollRef}
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: topPad + 16, paddingBottom: insets.bottom + 100 }, centeredMaxWidth(contentMaxWidth)]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={isLoading}
          onRefresh={refreshData}
          tintColor={colors.accentGreen}
        />
      }
    >
      <SyncStatusBanner />
      {/* 1. Greeting + Daily Word, one spiritual welcome */}
      <HomeHero
        palette={heroPalette(colors, dayPart)}
        onPressVerse={() => router.push("/daily-word" as any)}
        dayPart={dayPart}
        greetingLine={timeGreeting}
        firstName={firstName}
        verse={dailyVerse}
        photoUrl={profile?.avatarUrl ?? null}
        onPressAvatar={go("/(tabs)/profile")}
        styles={styles}
      />

      {showWhatsNew ? (
        <View style={styles.whatsNew} accessibilityRole="summary">
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.whatsNewTitle}>{t("guide.whatsNewTitle", { defaultValue: "What's new in P2P" })}</Text>
            <Text style={styles.whatsNewBody}>{t("guide.whatsNewBody", { defaultValue: "See how to read and hear the Bible, plan your study and follow your growth." })}</Text>
          </View>
          <AppButton size="sm" label={t("guide.whatsNewOpen", { defaultValue: "Show me" })} onPress={() => closeWhatsNew(true)} />
          <TouchableOpacity onPress={() => closeWhatsNew(false)} accessibilityRole="button" accessibilityLabel={t("guide.whatsNewDismiss", { defaultValue: "Dismiss" })} hitSlop={10}>
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* 2. Current growth stage — the person's own living tree: the real Meshy 3D model of their verified
          stage (with its verified fruit), leaves moving in the wind. Opens the Living Tree. */}
      <View style={styles.growthCard}>
        <View
          // Phones: square, so the tree is the centre of the card. Tablets: a 21:9 band, made wider
          // (shorter) when that would take more than ~42% of the window height.
          style={[styles.treeCard, isTablet && { aspectRatio: Math.max(21 / 9, ((contentMaxWidth ?? screenWidth) - 40) / (screenHeight * 0.42)) }]}
        >
          {/* The tree is the card's button (Try again, if it can't load, sits beside it — never inside). */}
          <LivingTreeView stageIndex={stageIndex} mode="tree" compact background={colors.card} style={StyleSheet.absoluteFill}
            onPress={go("/living-tree")} accessibilityHint={`${t("home.stageOf", { stage: stageIndex + 1 })}. ${t("home.livingTree")}`} />
          <LinearGradient colors={["transparent", "rgba(0,0,0,0.45)"]} style={styles.treeShade} pointerEvents="none" />
          <View style={styles.stageOverlay} pointerEvents="none">
            <Text style={styles.stageOverlayText}>{stage.name}</Text>
            <Text style={styles.stageOfText}>{t("home.stageOf", { stage: stageIndex + 1 })}</Text>
          </View>
          <View style={styles.arrowOverlay} pointerEvents="none">
            <Ionicons name="chevron-forward" size={16} color="#fff" />
          </View>
        </View>

        <View style={styles.growthBody}>
          {/* Two separate things: the verified Growth Stage, and how the tree looks (never a rank). */}
          <Text style={styles.stageLine}>{t("home.yourGrowthStage", { defaultValue: "Your Growth Stage" })}: <Text style={styles.stageLineName}>{stage.name}</Text></Text>
          <Text style={styles.botanyLine} accessibilityHint={botany.note}>{botany.summary}</Text>
          <View style={styles.progressLabelRow}>
            {nextStage ? (
              <Text style={styles.progressToward} numberOfLines={2}>
                {t("home.growingToward")} {nextStage.name}
              </Text>
            ) : (
              <Text style={styles.progressToward}>{stage.name}</Text>
            )}
            {requirements ? <Text style={styles.progressCount}>{requirements.met} of {requirements.total}</Text> : null}
          </View>
          {requirements ? (
            <>
              <View style={styles.progressBarBg} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <View style={[styles.progressBarFill, { width: `${requirements.total ? (requirements.met / requirements.total) * 100 : 0}%` as any }]} />
              </View>
              <Text style={styles.progressHint}>{requirements.met} of {requirements.total} requirements met for {nextStage?.name}.</Text>
            </>
          ) : null}
          {/* Simplification 2026-12-21: opens the one My Growth hub (journey, tree, forest, discipleship). */}
          <TouchableOpacity style={styles.forestLinkRow} onPress={go("/growth")} activeOpacity={0.85} accessibilityRole="button">
            <Text style={styles.forestLinkText}>My Growth</Text>
            <Ionicons name="chevron-forward" size={15} color={colors.primaryGreen} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.forestLinkRow} onPress={go("/forest")} activeOpacity={0.85} accessibilityRole="button">
            <Text style={styles.forestLinkText}>
              View My Forest — {1 + forestStats.totalDisciples} tree{1 + forestStats.totalDisciples === 1 ? "" : "s"}, {forestStats.countriesReached.length} nation{forestStats.countriesReached.length === 1 ? "" : "s"}
            </Text>
            <Ionicons name="chevron-forward" size={15} color={colors.primaryGreen} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Elijah Protocol check-in, if pastoral care has flagged one */}
      {pendingElijahCheckIn && (
        <ElijahCheckInCard
          colors={colors}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/elijah-response" as any);
          }}
        />
      )}

      {/* Pending peer-guide check-in alerts (someone else needs a call) */}
      {pendingGuideAlertCount > 0 && (
        <PeerGuideAlertCard
          count={pendingGuideAlertCount}
          colors={colors}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/pastoral-alert" as any);
          }}
        />
      )}

      {/* One-time invitation to guide, shown right after becoming peer-guide eligible */}
      {showGuideInvitation && (
        <GuideInvitationCard
          colors={colors}
          onFind={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            dismissGuideInvitation();
            router.push("/connect/smart-match" as any);
          }}
          onDismiss={dismissGuideInvitation}
        />
      )}

      {/* Evaluations waiting */}
      {pendingEvaluations.length > 0 && (
        <TouchableOpacity accessibilityRole="button"
          style={styles.evalCard}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            router.push({ pathname: "/evaluation", params: { tab: "serving" } } as any);
          }}
          activeOpacity={0.85}
        >
          <View style={styles.evalIconWrap}>
            <Ionicons name="people-circle" size={22} color={colors.upperRoomAmber} />
            <View style={styles.evalBadge}>
              <Text style={styles.evalBadgeText}>{pendingEvaluations.length}</Text>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.evalTitle}>{t("home.evaluationsWaiting")}</Text>
            <Text style={styles.evalSub}>
              {t("home.disciplesNeedReview", { count: pendingEvaluations.length })}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.amber} />
        </TouchableOpacity>
      )}

      {/* 3. Continue — the one next step in the Kingdom School journey */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionHeading} accessibilityRole="header">{t("home.continueJourney")}</Text>
      </View>
      <ContinueJourneyCard
        module={currentModule}
        status={kingdomSchoolStatus}
        onOpenModule={(id) => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push(`/module/${id}` as any); }}
        onExplore={goToKingdomSchool}
        styles={styles}
        colors={colors}
        t={t}
      />
    </ScrollView>
  );
}

// One tab's error stays in that tab (components/ScreenErrorBoundary.tsx).
export default withScreenBoundary(HomeTab, "tabs/index");
