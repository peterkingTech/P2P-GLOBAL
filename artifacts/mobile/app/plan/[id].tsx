import { withAlpha } from "@/lib/colorUtils";
import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Image,
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { getApiUrl } from "@/lib/apiUrl";
import { apiFetch } from "@/lib/apiClient";
import { sharePlan } from "@/lib/sharing";
import { useLayout, useCardPhotoWidth, centeredMaxWidth, useFullScreenPhotoHeight } from "@/hooks/useLayout";
import { AppButton } from "@/components/ui";
import ContentImage from "@/components/media/ContentImage";
import ListenPlayer, { ListenButton } from "@/components/listen/ListenPlayer";
import { listen, spokenLabels, useListenOwner, useListenState } from "@/lib/listen";
import { usePerfVisit } from "@/lib/perf";
import { loadCached, peekCached, qk } from "@/lib/query";
import { canPreviewDrafts, isUnpublished } from "@/lib/contentPreview";
import { LeaderPreviewBanner, NotAvailableYet, PreviewBanner } from "@/components/learning/PreviewBanner";

const COVER_HEIGHT = 200;

// ── Types (unified schema — a plan is a p2p_curriculums row with type='plan',
// modules/lessons are the same p2p_modules/p2p_lessons tables core curriculum
// uses) ─────────────────────────────────────────────────────────────────────
type PlanLessonDetail = { id: string; moduleId: string | null; title: string; subtitle: string | null; sortOrder: number; status: string };
type PlanModuleDetail = { id: string; title: string; description: string | null; coverImageUrl: string | null; colorTheme: string | null; sortOrder: number; status: string; lessons: PlanLessonDetail[] };
type PlanCategoryRef = { id: string; title: string; colorTheme: string };

type PlanDetail = {
  id: string; title: string; description: string | null; subtitle: string | null;
  coverImageUrl: string | null; colorTheme: string; difficultyLevel: string; estimatedWeeks: number | null;
  teachingCreditName: string | null; teachingCreditRole: string | null; teachingCreditChurch: string | null;
  teachingCreditLocation: string | null; teachingCreditYoutube: string | null; teachingCreditInstagram: string | null;
  topicNumber: number | null; category: PlanCategoryRef | null;
  modules: PlanModuleDetail[];
  /** "published", or draft / under review / archived — then only a preview for content editors (lib/contentPreview). */
  status?: string;
  /** Language the overview is showing in (client-side): "en" until a translation replaces it. */
  textLanguage?: string;
  /** From the server: "admin" review, "leader" (Leader Preview — read-only) or null (participant). */
  access?: "admin" | "leader" | null;
};
type LockedPlanInfo = { locked: true; title: string; unlockMessage: string; previousPlanId: string | null; previousPlanTitle: string | null };

export default function PlanDetailScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { readingMaxWidth } = useLayout();
  const photoWidth = useCardPhotoWidth(96);
  // The cover photo fills the device screen below the header bar.
  const coverHeight = useFullScreenPhotoHeight(insets.top + 52);
  const { profile } = useAuth();
  const { getPlanProgress, checkCategoryCompletion } = useData();
  const { colors } = useTheme();
  const styles = makeStyles(colors);

  type PlanLoad = { kind: "ok"; data: PlanDetail } | { kind: "locked"; body: LockedPlanInfo } | { kind: "missing" };
  const cachedPlan = id ? peekCached<PlanLoad>(qk.plan(id, profile?.id)) : undefined;
  const [plan, setPlan] = useState<PlanDetail | null>(cachedPlan?.kind === "ok" ? cachedPlan.data : null);
  usePerfVisit("plan", "Plan overview", id, !!plan && plan.id === id);
  const [lockedInfo, setLockedInfo] = useState<LockedPlanInfo | null>(null);
  const [loading, setLoading] = useState(cachedPlan?.kind !== "ok");
  const [imgErr, setImgErr] = useState(false);

  const loadPlan = useCallback(async () => {
    if (!id) return;
    if (!peekCached(qk.plan(id, profile?.id))) setLoading(true);
    setLockedInfo(null);
    try {
      const apiUrl = getApiUrl();
      const params = profile?.id ? `?userId=${profile.id}` : "";
      // Reused for 30 s (coming back from a lesson within that time shows it at once; after
      // that it refreshes, so a newly unlocked plan or new progress shows straight away).
      const loaded = await loadCached<PlanLoad>(qk.plan(id, profile?.id), async () => {
        // With the sign-in token: an admin reviewing content is never locked out (server: callerReviewsUnlocked).
        const res = await apiFetch(`/plans/${id}${params}`);
        if (res.status === 403) return { kind: "locked", body: (await res.json()) as LockedPlanInfo };
        if (!res.ok) return { kind: "missing" };
        return { kind: "ok", data: (await res.json()) as PlanDetail };
      }, { maxAgeMs: 30_000 });
      if (loaded.kind === "locked") {
        setLockedInfo(loaded.body);
        setPlan(null);
        return;
      }
      if (loaded.kind === "missing") { setPlan(null); return; }
      const data = loaded.data;
      setPlan(data);
      if (data.category && !isUnpublished(data.status)) void checkCategoryCompletion(data.category.id);

      // On-demand translation, English already showing — this silently
      // upgrades title/description/subtitle and module titles in place once
      // resolved. Teaching credit fields are never translated (name/role/
      // church/location are proper nouns / fixed English labels).
      const language = profile?.contentLanguage;
      if (language && language !== "en") {
        loadCached(["plan-translation", data.id, language], () => fetch(`${apiUrl}/translations/curriculum/${data.id}?language=${language}`).then((r) => r.json()), { maxAgeMs: 10 * 60_000 })
          .then((t) => {
            if (!t?.translation_available) return;
            setPlan((prev) => prev ? {
              ...prev,
              title: t.title ?? prev.title,
              description: t.description ?? prev.description,
              subtitle: t.subtitle ?? prev.subtitle,
              textLanguage: t.description || !prev.description ? language : prev.textLanguage,
            } : prev);
          })
          .catch(() => { /* keep English */ });

        Promise.all(
          data.modules.map((m) =>
            loadCached(["module-translation", m.id, language], () => fetch(`${apiUrl}/translations/module/${m.id}?language=${language}`).then((r) => r.json()), { maxAgeMs: 10 * 60_000 })
              .then((t) => ({ moduleId: m.id, t }))
              .catch(() => null)
          )
        ).then((results) => {
          const titleByModuleId = new Map<string, string>();
          for (const r of results) {
            if (r?.t?.translation_available && r.t.title) titleByModuleId.set(r.moduleId, r.t.title);
          }
          if (titleByModuleId.size === 0) return;
          setPlan((prev) => prev ? {
            ...prev,
            modules: prev.modules.map((m) => ({ ...m, title: titleByModuleId.get(m.id) ?? m.title })),
          } : prev);
        });
      }
    } finally {
      setLoading(false);
    }
  }, [id, profile?.id, profile?.contentLanguage, checkCategoryCompletion]);

  // Refetch on every focus — returning from a lesson after submitting should
  // reflect the new progress percentage immediately, and re-checks lock
  // status in case completing that lesson just unlocked this very plan.
  useFocusEffect(useCallback(() => { loadPlan(); }, [loadPlan]));

  // Listen to the plan's overview (the shared player). Its lessons open the
  // lesson screen, which has its own Listen; nothing here changes progress.
  useListenOwner("plan");
  const listenState = useListenState();
  const planListenKey = plan ? `plan:${plan.id}:${plan.textLanguage ?? "en"}` : "";
  const listeningPlan = !!plan && listenState.content?.key === planListenKey && listenState.status !== "idle";
  const onListenPlan = () => {
    if (!plan?.description?.trim()) return;
    if (listeningPlan) return listen.present();
    void listen.play({
      key: planListenKey, owner: "plan", kind: "plan", route: { pathname: "/plan/[id]", params: { id: plan.id } }, highlight: "sentence", title: plan.title, subtitle: "Overview", language: plan.textLanguage ?? "en",
      artwork: plan.coverImageUrl ? { uri: plan.coverImageUrl } : null,
      completionActions: [{ label: "Back to the plan", icon: "list-outline", open: () => {} }],
      // Announced: the plan's title, then "Overview" (in the text's language), then the overview.
      sections: [{ id: "overview", title: "Overview", parts: [
        { key: "title", text: `${plan.title}.${plan.subtitle ? ` ${plan.subtitle}.` : ""}` },
        ...(() => { const o = spokenLabels(plan.textLanguage ?? "en").overview; return o ? [{ key: "label", text: `${o}.` }] : []; })(),
        ...plan.description.split(/\n\s*\n/).map((p, i) => ({ key: `d${i}`, text: p })),
      ] }],
    }, "saved");
  };

  // Opened from a shared link (cold start) there's no screen to go back to;
  // fall back to Home instead of a back button that does nothing.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)" as any));

  if (loading) {
    return (
      <View style={[styles.root, { paddingTop: insets.top, alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator color={colors.accentGreen} />
      </View>
    );
  }

  if (lockedInfo) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.headerBar}>
          <TouchableOpacity onPress={goBack} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={colors.textDark} />
          </TouchableOpacity>
          <Text style={styles.headerBarTitle} numberOfLines={1}>{lockedInfo.title}</Text>
          <View style={{ width: 22 }} />
        </View>
        <View style={styles.lockedScreen}>
          <View style={styles.lockedIconWrap}>
            <Ionicons name="lock-closed" size={36} color={colors.textMuted} />
          </View>
          <Text style={styles.lockedHeading}>This plan is locked</Text>
          <Text style={styles.lockedMessage}>
            {lockedInfo.previousPlanTitle
              ? `Complete "${lockedInfo.previousPlanTitle}" to unlock "${lockedInfo.title}"`
              : lockedInfo.unlockMessage}
          </Text>
          {lockedInfo.previousPlanId && (
            <AppButton label="Go to Previous Plan" onPress={() => router.replace(`/plan/${lockedInfo.previousPlanId}` as any)} style={{ marginTop: 8 }} />
          )}
        </View>
      </View>
    );
  }

  if (!plan) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.headerBar}>
          <TouchableOpacity onPress={goBack} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={colors.textDark} />
          </TouchableOpacity>
          <Text style={styles.headerBarTitle} numberOfLines={1}>Plan</Text>
          <View style={{ width: 22 }} />
        </View>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 }}>
          <Text style={styles.errorText}>This plan isn't available. It may have been removed, or the link may be incomplete.</Text>
        </View>
      </View>
    );
  }

  // Not published yet: a preview for content editors (no sharing); "not available" for everyone else.
  const preview = isUnpublished(plan.status);
  if (preview && !canPreviewDrafts(profile?.role)) return <NotAvailableYet onBack={goBack} topInset={insets.top} />;

  // Leader Preview (owner brief 2026-12-08 §1): opened with mode=leader AND confirmed by the server (access
  // "leader"). Read-only: no sharing, no own progress shown, every lesson opens in Leader Preview.
  const leaderOn = mode === "leader" && plan.access === "leader";
  const progress = getPlanProgress(plan.id);
  const totalLessons = plan.modules.reduce((a, m) => a + m.lessons.length, 0);
  const hasStarted = !leaderOn && totalLessons > 0 && progress > 0;
  const hasTeachingCredit = !!plan.teachingCreditName;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.headerBar}>
        <TouchableOpacity onPress={goBack} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={colors.textDark} />
        </TouchableOpacity>
        <Text style={styles.headerBarTitle} numberOfLines={1}>{plan.title}</Text>
        {preview || leaderOn ? <View style={{ width: 20 }} /> : (
          <TouchableOpacity accessibilityLabel="Share" accessibilityRole="button"
            onPress={() => sharePlan({ id: plan.id, title: plan.title, categoryTitle: plan.category?.title ?? null }, profile?.username)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="share-outline" size={20} color={colors.textDark} />
          </TouchableOpacity>
        )}
      </View>
      {leaderOn ? <LeaderPreviewBanner what="plan" /> : preview ? <PreviewBanner status={plan.status ?? null} what="plan" /> : null}

      {plan.category && (
        <View style={styles.breadcrumbRow}>
          <TouchableOpacity accessibilityRole="button" onPress={() => router.push(`/plans/category/${plan.category!.id}` as any)}>
            <Text style={styles.breadcrumbLink}>{plan.category.title}</Text>
          </TouchableOpacity>
          <Ionicons name="chevron-forward" size={12} color={colors.textMuted} />
          <Text style={styles.breadcrumbCurrent} numberOfLines={1}>{plan.title}</Text>
        </View>
      )}

      <ScrollView
        contentContainerStyle={[
          { paddingBottom: insets.bottom + 40 },
          centeredMaxWidth(readingMaxWidth),
        ]}
        showsVerticalScrollIndicator={false}
      >
        {plan.coverImageUrl && !imgErr ? (
          <Image
            source={{ uri: plan.coverImageUrl }}
            style={[styles.cover, { height: coverHeight }]}
            resizeMode="cover"
            onError={() => setImgErr(true)}
          />
        ) : (
          <View style={[styles.cover, styles.coverPlaceholder, { backgroundColor: `${plan.colorTheme}1A` }]}>
            <Ionicons name="book-outline" size={44} color={plan.colorTheme} />
          </View>
        )}

        <View style={styles.scroll}>
          <Text style={styles.planTitle}>{plan.title}</Text>
          {plan.subtitle ? <Text style={styles.planTagline}>{plan.subtitle}</Text> : null}

          <View style={styles.metaRow}>
            <View style={[styles.difficultyBadge, { borderColor: plan.colorTheme }]}>
              <Text style={[styles.difficultyBadgeText, { color: plan.colorTheme }]}>{plan.difficultyLevel}</Text>
            </View>
            {plan.estimatedWeeks ? (
              <Text style={styles.metaText}>{plan.estimatedWeeks} week{plan.estimatedWeeks === 1 ? "" : "s"}</Text>
            ) : null}
          </View>

          {hasStarted && (
            <View style={styles.progressBlock}>
              <View style={styles.progressBarBg}>
                <View style={[styles.progressBarFill, { width: `${progress}%` as any, backgroundColor: plan.colorTheme }]} />
              </View>
              <Text style={styles.progressLabel}>{progress}% complete</Text>
            </View>
          )}

          {plan.description ? (
            <View style={styles.overviewBlock}>
              <Text style={styles.sectionHeading}>Overview</Text>
              <View style={{ alignItems: "flex-start", marginBottom: 8 }}>
                <ListenButton onPress={onListenPlan} label={listeningPlan ? "Open Read & Listen" : "Listen to the overview"} />
              </View>
              <Text style={styles.overviewText}>{plan.description}</Text>
            </View>
          ) : null}

          {preview || leaderOn ? null : <AppButton label="Share this Plan" onPress={() => sharePlan({ id: plan.id, title: plan.title, categoryTitle: plan.category?.title ?? null }, profile?.username)} icon="share-social-outline" style={{ marginTop: 20, marginBottom: 4 }} />}

          <View style={styles.lessonsBlock}>
            <Text style={styles.sectionHeading}>Modules</Text>
            {plan.modules.map((m, idx) => (
              <View key={m.id} style={styles.moduleCard}>
                <View style={styles.moduleHeaderCard}>
                  <View style={styles.moduleHeaderContent}>
                    <View style={styles.moduleNameRow}>
                      <View style={[styles.moduleBadge, { backgroundColor: plan.colorTheme }]}>
                        <Text style={styles.moduleBadgeText}>{idx + 1}</Text>
                      </View>
                      <Text style={styles.moduleName} numberOfLines={2}>{m.title}</Text>
                    </View>
                    <Text style={styles.moduleLessonCount}>
                      {m.lessons.length} lesson{m.lessons.length === 1 ? "" : "s"}
                    </Text>
                  </View>
                  <View style={[styles.moduleHeaderPhotoWrap, { width: photoWidth }]}>
                    <ContentImage uri={m.coverImageUrl} color={m.colorTheme ?? plan.colorTheme} iconSize={22}
                      style={styles.moduleHeaderPhoto} fallbackStyle={styles.moduleHeaderPhotoFallback} />
                  </View>
                </View>
                {m.lessons.map((lesson) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={lesson.id}
                    style={styles.lessonRow}
                    onPress={() => router.push((leaderOn ? `/lesson/${lesson.id}?mode=leader` : `/lesson/${lesson.id}`) as any)}
                    activeOpacity={0.82}
                  >
                    <Ionicons name="play-circle-outline" size={18} color={colors.textMuted} />
                    <Text style={styles.lessonTitle} numberOfLines={1}>{lesson.title}</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </View>

          {hasTeachingCredit && (
            <View style={styles.teacherBlock}>
              <Text style={styles.teacherBlockHeading}>
                <Ionicons name="person-circle-outline" size={14} color={colors.accentGreen} /> TEACHING CREDIT
              </Text>
              <Text style={styles.teacherName}>Teaching credit: {plan.teachingCreditName}</Text>
              {(plan.teachingCreditRole || plan.teachingCreditChurch) ? (
                <Text style={styles.teacherDetail}>
                  {[plan.teachingCreditRole, plan.teachingCreditChurch].filter(Boolean).join(", ")}
                </Text>
              ) : null}
              {plan.teachingCreditLocation ? <Text style={styles.teacherDetail}>{plan.teachingCreditLocation}</Text> : null}
              {(plan.teachingCreditYoutube || plan.teachingCreditInstagram) && (
                <View style={styles.teacherSocials}>
                  {plan.teachingCreditYoutube ? (
                    <AppButton label={`${plan.teachingCreditYoutube}`} onPress={() => Linking.openURL(plan.teachingCreditYoutube!.startsWith("http") ? plan.teachingCreditYoutube! : `https://youtube.com/${plan.teachingCreditYoutube}`)} variant="secondary" size="sm" icon="logo-youtube" />
                  ) : null}
                  {plan.teachingCreditInstagram ? (
                    <AppButton label={`${plan.teachingCreditInstagram}`} onPress={() => Linking.openURL(plan.teachingCreditInstagram!.startsWith("http") ? plan.teachingCreditInstagram! : `https://instagram.com/${plan.teachingCreditInstagram!.replace("@", "")}`)} variant="secondary" size="sm" icon="logo-instagram" />
                  ) : null}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>
      <ListenPlayer owner="plan" bottomInset={insets.bottom} />
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.lightCream },
    headerBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14, backgroundColor: c.lightCream, borderBottomWidth: 1, borderBottomColor: c.borderBeige, gap: 12 },
    headerBarTitle: { flex: 1, fontSize: 16, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", textAlign: "center" },

    breadcrumbRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingVertical: 10 },
    breadcrumbLink: { fontSize: 12, color: c.accentText!, fontFamily: "Inter_600SemiBold" },
    breadcrumbCurrent: { flex: 1, fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },

    lockedScreen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 14 },
    lockedIconWrap: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.cardBeige, alignItems: "center", justifyContent: "center" },
    lockedHeading: { fontSize: 18, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    lockedMessage: { fontSize: 14, color: c.textMuted, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
    scroll: { paddingHorizontal: 20, paddingTop: 20 },
    errorText: { fontSize: 15, lineHeight: 22, color: c.textMuted, fontFamily: "Inter_400Regular", textAlign: "center" },

    cover: { width: "100%", height: COVER_HEIGHT },
    coverPlaceholder: { alignItems: "center", justifyContent: "center" },

    planTitle: { fontSize: 24, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", lineHeight: 30 },
    planTagline: { fontSize: 14, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 6, lineHeight: 20 },

    metaRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
    difficultyBadge: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 },
    difficultyBadgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold", textTransform: "capitalize" },
    metaText: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },

    progressBlock: { marginTop: 16 },
    progressBarBg: { height: 6, backgroundColor: c.progressTrack, borderRadius: 3, overflow: "hidden" },
    progressBarFill: { height: 6, borderRadius: 3 },
    progressLabel: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 6 },
    overviewBlock: { marginTop: 20 },
    sectionHeading: { fontSize: 14, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", marginBottom: 12, textTransform: "uppercase", letterSpacing: 0.6 },
    overviewText: { fontSize: 14, color: c.textMid, fontFamily: "Inter_400Regular", lineHeight: 22 },

    lessonsBlock: { marginTop: 24 },
    moduleCard: { marginBottom: 18 },
    // Same split-layout convention as the category cards: a fixed-width
    // text column on the left, a dedicated cropped photo block on the
    // right — as two independent flex children, never an overlapping
    // background, so the photo can be as large as the design wants without
    // ever compressing the title/lesson-count text.
    moduleHeaderCard: {
      // Fixed, not minHeight — see curriculum/[id].tsx's identical comment:
      // the photo column's height:"100%" needs a concrete parent height,
      // otherwise it falls back to the image's own native pixel size and
      // can blow the whole row up to near full-screen height.
      flexDirection: "row", height: 88, backgroundColor: c.card, borderRadius: 14,
      borderWidth: 1, borderColor: c.borderBeige, overflow: "hidden", marginBottom: 10,
    },
    moduleHeaderContent: { flex: 1, padding: 12, justifyContent: "center" },
    moduleHeaderPhotoWrap: { alignSelf: "stretch" },
    moduleHeaderPhoto: { width: "100%", height: "100%" },
    moduleHeaderPhotoFallback: { alignItems: "center", justifyContent: "center" },
    moduleNameRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
    moduleBadge: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", flexShrink: 0 },
    moduleBadgeText: { fontSize: 11, fontWeight: "700", color: "#fff", fontFamily: "Inter_700Bold" },
    moduleName: { flex: 1, fontSize: 14, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    moduleLessonCount: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_400Regular" },

    lessonRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.card, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, padding: 12, marginBottom: 8 },
    lessonTitle: { flex: 1, fontSize: 13, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold" },

    teacherBlock: { marginTop: 20, marginBottom: 4, backgroundColor: withAlpha(c.accentGreen, 0.06), borderRadius: 14, borderWidth: 1, borderColor: withAlpha(c.accentGreen, 0.2), padding: 16 },
    teacherBlockHeading: { fontSize: 11, fontWeight: "700", color: c.accentText!, fontFamily: "Inter_700Bold", letterSpacing: 0.8, marginBottom: 10, textTransform: "uppercase" },
    teacherName: { fontSize: 15, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    teacherDetail: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 2 },
    teacherSocials: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 8 },
    socialHandle: { fontSize: 12, color: c.textDark, fontFamily: "Inter_500Medium" },
  });
}
