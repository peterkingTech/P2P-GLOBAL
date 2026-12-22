import React, { useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Platform, ActivityIndicator, FlatList, InteractionManager, Pressable } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { useData, getModuleProgressCounts } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import LearningHub, { type LearningHubDetails } from "@/components/LearningHub";
import { FeaturedLearningCard, CompactLearningCard, type FeaturedLearning } from "@/components/learning/LearningCards";
import { getDiscoverHome, type DiscoverHome } from "@/lib/kingdomStoriesApi";
import { getMyStudies, type MyStudies } from "@/lib/studyTogetherApi";
import { getLearningOverview, type LearningOverview } from "@/lib/learningCentreApi";
import { loadPosition, type ReadingPosition } from "@/lib/bibleReadingPrefs";
import { bookByCode } from "@/lib/bibleReaderApi";
import { continueItems, isStoryInProgress, type ContinueItem } from "@/lib/learningHome";
import { COMPREHENSIVE_CHECKS } from "@/lib/terminology";
import { loadCached, peekCached, qk } from "@/lib/query";
import { usePerfVisit } from "@/lib/perf";
import { BIBLE_COVER, BIBLE_COVER_RATIO } from "@/constants/artwork";
import { withScreenBoundary } from "@/components/ScreenErrorBoundary";
import { IntroVideoGate } from "@/components/introVideo/useIntroVideo";

// The Learning tab. One clean starting point:
//   a personal header (your name, what's under way);
//   Continue Learning — the most relevant unfinished activity (real progress
//     only: Kingdom School module, Kingdom Story, shared study, Bible chapter);
//   Explore Learning — an icon launcher: Kingdom School, Kingdom Stories, Learning Centre,
//     My Evaluations (Bible has its own tab; Study Together opens from the resources that support it).
//   The learning dashboard (Kingdom School progress, Comprehensive Checks) lives in the Learning
//   Centre, which is "My Learning" — so it isn't repeated here.
// Kingdom School's full dashboard lives on its own screen (/kingdom-school);
// nothing is duplicated here. Each section loads on its own, so one slow or
// failed source never blocks the others. Everything comes from the shared
// cache first (instant on return), then refreshes: the stories home is the
// same cached copy Kingdom Stories uses, so the two never fetch it twice.

function LearnTab() {
  const insets = useSafeAreaInsets();
  const capsuleTopInset = useTabCapsuleTopInset(insets.top);
  const scrollRef = React.useRef<ScrollView>(null);
  useScrollToTopOnTabReselect("learn", scrollRef);
  const router = useRouter();
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const { contentMaxWidth, isTablet, isLargeTablet } = useLayout();
  const { modules, pendingEvaluations, loadPlanCategories, getCurriculumCatalog } = useData();
  const { profile } = useAuth();

  const [stories, setStories] = useState<DiscoverHome | null>(() => peekCached<DiscoverHome>(qk.storiesHome()) ?? null);
  const [studies, setStudies] = useState<MyStudies["active"] | null>(() => peekCached<MyStudies>(qk.myStudies())?.active ?? null);
  const [overview, setOverview] = useState<LearningOverview | null>(() => peekCached<LearningOverview>(qk.learningOverview()) ?? null);
  const [bible, setBible] = useState<ReadingPosition | null>(null);
  const [loaded, setLoaded] = useState(() => ({ stories: !!stories, studies: !!studies }));

  const load = useCallback(() => {
    // Speed (owner 2026-12-10): show what is already known at once — including saved copies restored after the app
    // started — and let the fresh answers below replace it quietly. "Continue Learning" never waits on the network
    // when there is something to show.
    const s0 = peekCached<DiscoverHome>(qk.storiesHome()), m0 = peekCached<MyStudies>(qk.myStudies()), o0 = peekCached<LearningOverview>(qk.learningOverview());
    if (s0) setStories((x) => x ?? s0);
    if (m0) setStudies((x) => x ?? m0.active);
    if (o0) setOverview((x) => x ?? o0);
    if (s0 || m0) setLoaded((l) => ({ stories: l.stories || !!s0, studies: l.studies || !!m0 }));
    // Stories home: shared with Kingdom Stories (finishing a chapter marks it outdated).
    loadCached(qk.storiesHome(), () => getDiscoverHome(), { maxAgeMs: 30_000 }).then(setStories).catch(() => {}).finally(() => setLoaded((l) => ({ ...l, stories: true })));
    // Studies and Comprehensive Checks change elsewhere — shown from memory, always refreshed.
    loadCached(qk.myStudies(), () => getMyStudies(), { fresh: true }).then((r) => setStudies(r.active)).catch(() => setStudies((x) => x ?? [])).finally(() => setLoaded((l) => ({ ...l, studies: true })));
    loadCached(qk.learningOverview(), () => getLearningOverview(), { fresh: true }).then(setOverview).catch(() => {});
    loadPosition().then(setBible).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // Performance (2026-12-08): once this tab has drawn, quietly load what its tiles open next — Find Plans' collections
  // and Kingdom School's catalogue — so tapping them shows content at once (shared + saved copies, lib/query).
  React.useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      void loadPlanCategories();
      if (profile?.id) void loadCached(qk.curriculumCatalog(profile.id), () => getCurriculumCatalog()).catch(() => {});
    });
    return () => task.cancel();
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  usePerfVisit("learn", "Learning Centre", "learn", loaded.stories && loaded.studies);

  // Every story cover the discover home already returned, by story id — so a
  // shared study of a story can show that story's photo too.
  const storyCovers = useMemo(() => {
    const out: Record<string, string> = {};
    if (!stories) return out;
    const all = [stories.continueLearning, stories.favourites, stories.later, stories.recentlyViewed, stories.recentlyAdded,
      ...stories.collections.map((c) => c.stories), ...stories.categoryRows.map((r) => r.stories)].flat();
    for (const st of all) { const p = st.media?.[0]?.mediaPath; if (p && !out[st.id]) out[st.id] = p; }
    if (stories.featured?.hero && !out[stories.featured.id]) out[stories.featured.id] = stories.featured.hero.mediaPath;
    return out;
  }, [stories]);
  const bibleAt = bible ? { book: bible.book, bookName: bookByCode(bible.book)?.name ?? bible.book, chapter: bible.chapter, translation: bible.translation } : null;
  const items: ContinueItem[] = useMemo(() => continueItems({
    modules,
    stories: stories?.continueLearning ?? [],
    studies: (studies ?? []).slice(0, 3),
    bible: bibleAt,
    storyCovers,
  }), [modules, stories, studies, bible, storyCovers]);
  // Simplification 2026-12-21: Continue Learning shows the real next step, Kingdom School included, instead of
  // pointing to Home ("Your next lesson is on Home" confused people).
  const [lead, ...more] = items;
  const { modulesCompleted, totalModules } = getModuleProgressCounts(modules);
  const storiesUnderWay = (stories?.continueLearning ?? []).filter(isStoryInProgress).length;
  const go = (r: ContinueItem["route"]) => router.push(r as any);
  const topPad = insets.top + capsuleTopInset + (Platform.OS === "web" ? 67 : 0);
  const wide = isTablet;

  // Header: what's actually under way (nothing invented).
  const underWay = items.filter((i) => i.progress === null || i.progress > 0).length;
  const toDo = overview?.toDo.length ?? 0;
  const summary = [
    underWay ? `${underWay} ${underWay === 1 ? "activity" : "activities"} in progress` : null,
    toDo ? `${toDo} ${COMPREHENSIVE_CHECKS} to do` : null,
  ].filter(Boolean).join(" · ") || "Grow in Scripture, understanding and discipleship.";

  // Explore Learning: "where you are" in each experience, from the data above.
  const hub: LearningHubDetails = {
    school: { status: totalModules ? `${modulesCompleted} of ${totalModules} modules complete` : null },
    stories: { status: storiesUnderWay ? `${storiesUnderWay} ${storiesUnderWay === 1 ? "story" : "stories"} in progress` : null },
    evaluations: { status: [toDo ? `${toDo} ${COMPREHENSIVE_CHECKS} to do` : null, pendingEvaluations.length ? `${pendingEvaluations.length} waiting for you` : null].filter(Boolean).join(" · ") || null },
  };

  return (
    <>
    <IntroVideoGate id="07" context="learning" />
    <View style={[s.screen, { paddingTop: topPad }]}>
      <ScrollView ref={scrollRef} contentContainerStyle={[s.scroll, wide && { paddingHorizontal: isLargeTablet ? 32 : 24 }, { paddingBottom: insets.bottom + 100 }, centeredMaxWidth(contentMaxWidth)]} showsVerticalScrollIndicator={false}>
        {/* Header — personal, compact, so the learning content gets the space */}
        {/* Screen standard (2026-12-21): one title from the word list — the greeting stays on Home only. */}
        <View style={s.header}>
          <Text style={[s.title, wide && { fontSize: 34, lineHeight: 40 }]} accessibilityRole="header">Learning</Text>
          <Text style={s.subtitle}>{summary}</Text>
        </View>

        {/* Continue Learning */}
        <SectionHeading s={s} title="Continue Learning" />
        {lead ? (
          <FeaturedLearningCard item={featured(lead)} colors={colors} wide={wide} onPress={() => go(lead.route)} />
        ) : !loaded.stories || !loaded.studies ? <ActivityIndicator color={colors.accentGreen} style={{ marginVertical: 24 }} accessibilityLabel="Loading your learning" />
          : (
            <View style={s.empty}>
              <Ionicons name="compass-outline" size={22} color={colors.accentGreen} />
              <Text style={[s.meta, { flex: 1 }]}>Nothing in progress yet. Choose where to begin below — Kingdom School's Foundations or the first Kingdom Story are good places to start.</Text>
            </View>
          )}
        {more.length > 0 && (
          <FlatList horizontal data={more} keyExtractor={(x) => x.key} showsHorizontalScrollIndicator={Platform.OS === "web"}
            style={s.rail} contentContainerStyle={[{ gap: 10, paddingTop: 12 }, s.railContent]}
            renderItem={({ item }) => <CompactLearningCard item={featured(item)} colors={colors} onPress={() => go(item.route)} />} />
        )}

        {/* To do — only when a check or a review is actually waiting (My Evaluations = the Learning Centre, /learning). */}
        {hub.evaluations?.status ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`To do. ${hub.evaluations.status}`} onPress={() => router.push("/learning" as any)}
            style={({ pressed }) => [s.todo, pressed && { opacity: 0.85 }]}>
            <Ionicons name="checkmark-done-circle" size={22} color={colors.accentGreen} />
            <View style={{ flex: 1 }}>
              <Text style={s.todoTitle}>My Evaluations — to do</Text>
              <Text style={s.meta}>{hub.evaluations.status}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}

        {/* Explore Learning */}
        <SectionHeading s={s} title="Explore Learning" />
        <LearningHub colors={colors} details={hub} columns={wide ? 4 : 2} />

      </ScrollView>
    </View>
    </>
  );
}

function SectionHeading({ s, title, action }: { s: ReturnType<typeof makeStyles>; title: string; action?: React.ReactNode }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.section} accessibilityRole="header">{title}</Text>
      {action}
    </View>
  );
}

// A Continue Learning item as card content: its own picture — a story cover,
// a Kingdom School module photo, or the Bible cover (shown whole) — or its icon.
function featured(item: ContinueItem): FeaturedLearning {
  const art = item.kind === "bible" ? { bundled: BIBLE_COVER, background: "transparent", ratio: BIBLE_COVER_RATIO }   // the book itself, no square behind it
    : item.imagePath ? { path: item.imagePath } : { url: item.imageUrl ?? null };
  return { typeLabel: item.typeLabel, title: item.title, detail: item.detail, progress: item.progress, icon: item.icon, art };
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    scroll: { paddingHorizontal: 16 },
    header: { gap: 4, paddingTop: 6 },
    eyebrow: { fontSize: 12, lineHeight: 16, color: c.amber, fontFamily: "Inter_700Bold", letterSpacing: 1.2, textTransform: "uppercase" },
    title: { fontSize: 28, lineHeight: 34, color: c.textDark, fontFamily: "Inter_700Bold", letterSpacing: -0.6 },
    subtitle: { fontSize: 14, lineHeight: 20, color: c.textMuted, fontFamily: "Inter_500Medium" },
    sectionRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 30, marginBottom: 12, minHeight: 32 },
    section: { flex: 1, fontSize: 19, lineHeight: 25, color: c.textDark, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
    meta: { fontSize: 12.5, lineHeight: 18, color: c.textMuted, fontFamily: "Inter_400Regular" },
    // The row runs to the screen edges so cards slide out of view naturally.
    rail: { marginHorizontal: -16 },
    railContent: { paddingHorizontal: 16 },
    empty: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderRadius: 18, backgroundColor: c.card },
    todo: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, marginTop: 14, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    todoTitle: { fontSize: 15, lineHeight: 20, color: c.textDark, fontFamily: "Inter_700Bold" },
  });
}

// One tab's error stays in that tab (components/ScreenErrorBoundary.tsx).
export default withScreenBoundary(LearnTab, "tabs/learn");
