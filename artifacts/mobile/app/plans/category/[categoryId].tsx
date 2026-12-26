import { withAlpha } from "@/lib/colorUtils";
import React, { useState, useCallback, useRef } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { Stack, useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, supabase } from "@/contexts/AuthContext";
import { useData, PlanWithLockStatus } from "@/contexts/DataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { getApiUrl } from "@/lib/apiUrl";
import { shareCategory } from "@/lib/sharing";
import { canPreviewDrafts } from "@/lib/contentPreview";
import { loadCached, peekCached, qk } from "@/lib/query";

/** The saved copy of a collection's details (instant screens). */
type SavedDetail = { ok: boolean; status: number; body: PlanCategory | null };
const savedCategory = (id?: string) => (id ? peekCached<SavedDetail>(qk.planCategory(id))?.body ?? null : null);
import { PreviewBanner } from "@/components/learning/PreviewBanner";
import ContentImage from "@/components/media/ContentImage";
import { useCardPhotoWidth } from "@/hooks/useLayout";

type PlanCategory = {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  colorTheme: string;
  displayOrder: number | null;
  planCount: number;
  totalLessons: number;
  /** The collection's picture (shown behind the header, and beside each sub-category). */
  coverImage?: string | null;
  /** Sub-categories (Kingdom Influence → Religion, Family, Education, …), each opening its own plans. */
  subcategories?: PlanCategory[];
  /** Set when this is a sub-category. */
  parent?: { id: string; title: string; colorTheme: string } | null;
  /** Preview only: the status of an unpublished category (lib/contentPreview). */
  status?: string;
};
type CategoryPlan = PlanWithLockStatus & { subcategoryId?: string | null; status?: string };

/**
 * An unpublished category (or sub-category) for a content editor: read straight from the tables (any signed-in
 * account can read them; only editors are offered this) — its sub-categories and plans, drafts included.
 */
async function loadPreviewCategory(categoryId: string): Promise<{ category: PlanCategory; plans: CategoryPlan[] } | null> {
  const { data: cat } = await supabase.from("p2p_curriculums").select("id,title,description,tags,color_theme,display_order,status,parent_category_id").eq("id", categoryId).eq("type", "plan_category").maybeSingle();
  if (!cat) return null;
  const { data: subs } = await supabase.from("p2p_curriculums").select("id,title,description,tags,color_theme,display_order,status").eq("type", "plan_category").eq("parent_category_id", categoryId).order("display_order", { ascending: true, nullsFirst: false });
  const ids = [categoryId, ...((subs ?? []).map((s) => s.id as string))];
  const { data: plans } = await supabase.from("p2p_curriculums").select("id,title,description,subtitle,topic_number,estimated_weeks,difficulty_level,parent_category_id,status").eq("type", "plan").in("parent_category_id", ids).order("topic_number", { ascending: true, nullsFirst: false });
  const planIds = (plans ?? []).map((p) => p.id as string);
  const { data: mods } = planIds.length ? await supabase.from("p2p_modules").select("id,curriculum_id").in("curriculum_id", planIds) : { data: [] };
  const modToPlan = new Map((mods ?? []).map((m) => [m.id as string, m.curriculum_id as string]));
  const lessonsByPlan = new Map<string, number>(), modulesByPlan = new Map<string, number>();
  for (const m of mods ?? []) modulesByPlan.set(m.curriculum_id as string, (modulesByPlan.get(m.curriculum_id as string) ?? 0) + 1);
  const modIds = [...modToPlan.keys()];
  for (let i = 0; i < modIds.length; i += 150) {
    const { data: les } = await supabase.from("p2p_lessons").select("module_id").in("module_id", modIds.slice(i, i + 150));
    for (const l of les ?? []) { const p = modToPlan.get(l.module_id as string); if (p) lessonsByPlan.set(p, (lessonsByPlan.get(p) ?? 0) + 1); }
  }
  const { data: parent } = cat.parent_category_id ? await supabase.from("p2p_curriculums").select("id,title,color_theme").eq("id", cat.parent_category_id).maybeSingle() : { data: null };
  const mapped: CategoryPlan[] = (plans ?? []).map((p) => ({
    id: p.id as string, title: p.title as string, description: (p.description as string) ?? null, subtitle: (p.subtitle as string) ?? null,
    topicNumber: (p.topic_number as number) ?? null, moduleCount: modulesByPlan.get(p.id as string) ?? 0, lessonCount: lessonsByPlan.get(p.id as string) ?? 0,
    difficultyLevel: (p.difficulty_level as string) ?? "beginner", estimatedWeeks: (p.estimated_weeks as number) ?? null, locked: false, unlockMessage: null,
    progressPercent: 0, subcategoryId: p.parent_category_id === categoryId ? null : (p.parent_category_id as string), status: p.status as string,
  } as CategoryPlan));
  const summary = (c: Record<string, unknown>): PlanCategory => {
    const own = mapped.filter((p) => (p.subcategoryId ?? categoryId) === c.id);
    return { id: c.id as string, title: c.title as string, description: (c.description as string) ?? null, category: ((c.tags as string[]) ?? [])[0] ?? null,
      colorTheme: (c.color_theme as string) ?? "#1D9E75", displayOrder: (c.display_order as number) ?? null, planCount: own.length,
      totalLessons: own.reduce((n, p) => n + p.lessonCount, 0), status: c.status as string };
  };
  const subcategories = (subs ?? []).map((s) => summary(s as Record<string, unknown>));
  return {
    category: { ...summary(cat as Record<string, unknown>), planCount: mapped.length, totalLessons: mapped.reduce((n, p) => n + p.lessonCount, 0), subcategories,
      parent: parent ? { id: parent.id as string, title: parent.title as string, colorTheme: (parent.color_theme as string) ?? "#1D9E75" } : null },
    plans: mapped,
  };
}

export default function CategoryDetailScreen() {
  const { categoryId } = useLocalSearchParams<{ categoryId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { getCategoryPlans } = useData();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  // Plan pictures sit on the right of each card, like Kingdom School's journeys (owner 2026-12-24).
  const photoWidth = useCardPhotoWidth(120);

  // Instant screens (2026-12-08): the last copy of this collection shows at once, then refreshes.
  const [category, setCategory] = useState<PlanCategory | null>(() => savedCategory(categoryId));
  const [plans, setPlans] = useState<CategoryPlan[]>(() => (categoryId ? peekCached<CategoryPlan[]>(qk.categoryPlans(categoryId, profile?.id)) ?? [] : []));
  const [loading, setLoading] = useState(() => !savedCategory(categoryId));
  const [celebration, setCelebration] = useState<string | null>(null);
  // An unpublished category opened by a content editor: shown as a preview (drafts included); others: not found.
  const [preview, setPreview] = useState(false);
  const previouslyLockedIds = useRef<Set<string> | null>(null);
  const editor = canPreviewDrafts(profile?.role);

  const load = useCallback(async () => {
    if (!categoryId) return;
    // Spinner only when nothing is on screen yet (instant screens keep the last copy visible while refreshing).
    if (!savedCategory(categoryId)) setLoading(true);
    try {
      // Coming back from a lesson: locks / progress always re-checked (fresh), the collection's details shared.
      const [detail, planData] = await Promise.all([
        loadCached<SavedDetail>(qk.planCategory(categoryId), async () => {
          const r = await fetch(`${getApiUrl()}/plans/categories/${categoryId}`);
          return { ok: r.ok, status: r.status, body: r.ok ? ((await r.json()) as PlanCategory) : null };
        }, { maxAgeMs: 30_000 }),
        getCategoryPlans(categoryId, { fresh: previouslyLockedIds.current !== null }) as Promise<CategoryPlan[]>,
      ]);
      const detailRes = detail;
      let match: PlanCategory | null = null;
      if (detailRes.ok) match = detailRes.body;
      else if (detailRes.status === 404 && editor) {
        const pv = await loadPreviewCategory(categoryId);
        if (pv) { setPreview(true); setCategory(pv.category); setPlans(pv.plans); return; }
      } else if (detailRes.status !== 404) {
        // A server from before sub-categories: the list of categories still has this one.
        const categories = (await (await fetch(`${getApiUrl()}/plans/categories`)).json()) as PlanCategory[];
        match = Array.isArray(categories) ? categories.find((c) => c.id === categoryId) ?? null : null;
      }
      setPreview(false);
      setCategory(match ?? null);

      // A plan that was locked on the previous load and is unlocked now —
      // the user just completed its prerequisite. Celebrate once, on the
      // first load after the transition (not on the very first load ever,
      // when previouslyLockedIds is still null).
      if (previouslyLockedIds.current) {
        const newlyUnlocked = planData.find((p) => !p.locked && previouslyLockedIds.current!.has(p.id));
        if (newlyUnlocked) setCelebration(`🎉 ${newlyUnlocked.title} is now unlocked!`);
      }
      previouslyLockedIds.current = new Set(planData.filter((p) => p.locked).map((p) => p.id));

      setPlans(planData);
    } catch {
      setCategory(null);
      setPlans([]);
    } finally {
      setLoading(false);
    }
  }, [categoryId, getCategoryPlans, editor]);

  // Refetch on focus — enrollment/completion status can change after
  // returning from a lesson, which is exactly when a new plan may unlock.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const goToPlanOrQuestions = useCallback(async (planId: string) => {
    if (!profile?.id) { router.push(`/plan/${planId}` as any); return; }
    const { data } = await supabase
      .from("p2p_plan_enrollments")
      .select("id")
      .eq("user_id", profile.id)
      .eq("plan_id", planId)
      .maybeSingle();
    if (data) router.push(`/plan/${planId}` as any);
    else router.push(`/plans/pre-plan-questions?planId=${planId}` as any);
  }, [profile?.id, router]);

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.root, { paddingTop: insets.top, alignItems: "center", justifyContent: "center" }]}>
          <ActivityIndicator color={colors.accentGreen} />
        </View>
      </>
    );
  }

  if (!category) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.root, { paddingTop: insets.top, alignItems: "center", justifyContent: "center" }]}>
          <Text style={styles.errorText}>Category not found.</Text>
        </View>
      </>
    );
  }

  // A category with sub-categories shows them; its plan list then holds only the plans directly in it (the server
  // also lists the sub-categories' plans, for app versions without sub-category screens).
  const subcategories = category.subcategories ?? [];
  const shownPlans = subcategories.length ? plans.filter((p) => !p.subcategoryId) : plans;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { backgroundColor: category.colorTheme }]}>
        {/* The collection's picture behind the overview, darkened so the white text stays readable. */}
        {category.coverImage ? (
          <>
            <ContentImage uri={category.coverImage} color={category.colorTheme} style={StyleSheet.absoluteFill} fallbackStyle={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.55)" }]} pointerEvents="none" />
          </>
        ) : null}
        <View style={styles.headerTopRow}>
          <TouchableOpacity accessibilityLabel="Back" accessibilityRole="button" onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          {preview ? null : (
            <TouchableOpacity accessibilityLabel="Share" accessibilityRole="button"
              onPress={() => shareCategory({ id: category.id, title: category.title, planCount: category.planCount })}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="share-outline" size={20} color="#fff" />
            </TouchableOpacity>
          )}
        </View>
        {category.parent ? (
          <TouchableOpacity accessibilityRole="link" accessibilityLabel={`Back to ${category.parent.title}`} onPress={() => router.push(`/plans/category/${category.parent!.id}` as any)} style={styles.parentLink}>
            <Text style={styles.parentLinkText}>{category.parent.title}</Text>
            <Ionicons name="chevron-forward" size={12} color="rgba(255,255,255,0.85)" />
          </TouchableOpacity>
        ) : null}
        <Text style={styles.headerTitle}>{category.title}</Text>
        {category.description ? <Text style={styles.headerDescription}>{category.description}</Text> : null}
        <Text style={styles.headerCount}>
          {subcategories.length ? `${subcategories.length} areas · ` : ""}{category.planCount} plan{category.planCount === 1 ? "" : "s"}
        </Text>
      </View>
      {preview ? <PreviewBanner status={category.status ?? null} what="plan" recordsNothing={false} /> : null}

      {celebration && (
        <TouchableOpacity accessibilityRole="button" style={styles.celebrationBanner} onPress={() => setCelebration(null)} activeOpacity={0.85}>
          <Text style={styles.celebrationText}>{celebration}</Text>
          <Ionicons name="close" size={16} color="#fff" />
        </TouchableOpacity>
      )}

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        {/* Sub-categories (Kingdom Influence → Religion, Family, Education, …): each opens its own plans. */}
        {subcategories.map((s) => (
          <TouchableOpacity key={s.id} accessibilityRole="button" activeOpacity={0.88}
            accessibilityLabel={`${s.title}. ${s.planCount} plan${s.planCount === 1 ? "" : "s"}.`}
            style={[styles.subCard, { borderLeftColor: s.colorTheme || category.colorTheme }]}
            onPress={() => router.push(`/plans/category/${s.id}` as any)}>
            {s.coverImage ? <ContentImage uri={s.coverImage} color={s.colorTheme || category.colorTheme} style={styles.subPhoto} fallbackStyle={styles.subPhoto} /> : null}
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.subTitle}>{s.title}</Text>
              {s.description ? <Text style={styles.planDesc} numberOfLines={2}>{s.description}</Text> : null}
              <Text style={styles.planMetaText}>
                {s.planCount} plan{s.planCount === 1 ? "" : "s"} · {s.totalLessons} lesson{s.totalLessons === 1 ? "" : "s"}
                {preview && s.status && s.status !== "published" ? ` · ${s.status.charAt(0).toUpperCase()}${s.status.slice(1)}` : ""}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        ))}
        {subcategories.length > 0 && shownPlans.length > 0 ? <Text style={styles.sectionLabel}>More plans</Text> : null}
        {subcategories.length > 0 && shownPlans.length === 0 ? null : shownPlans.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="albums-outline" size={32} color={colors.textMuted} />
            <Text style={styles.emptyStateText}>No plans in this category yet.</Text>
          </View>
        ) : (
          shownPlans.map((p) => {
            const isCompleted = p.progressPercent === 100;
            const isInProgress = !isCompleted && p.progressPercent > 0;
            const firstLine = (p.description ?? "").split("\n")[0];
            return (
              <TouchableOpacity accessibilityRole="button"
                key={p.id}
                style={[styles.planCard, p.locked && styles.planCardLocked]}
                activeOpacity={0.88}
                onPress={() => (p.locked ? undefined : router.push(`/plan/${p.id}` as any))}
              >
                <View style={styles.planCardBody}>
                <View style={styles.planCardTopRow}>
                  {p.topicNumber ? (
                    <View style={[styles.topicBadge, { borderColor: p.locked ? colors.textMuted : category.colorTheme }]}>
                      <Text style={[styles.topicBadgeText, { color: p.locked ? colors.textMuted : category.colorTheme }]}>Topic {p.topicNumber}</Text>
                    </View>
                  ) : null}
                  {isCompleted ? (
                    <View style={styles.completedBadge}>
                      <Ionicons name="checkmark-circle" size={13} color={colors.accentGreen} />
                      <Text style={styles.completedBadgeText}>Completed</Text>
                    </View>
                  ) : p.locked ? (
                    <Ionicons name="lock-closed" size={16} color={colors.textMuted} />
                  ) : (
                    <Ionicons name="lock-open" size={16} color={category.colorTheme} />
                  )}
                </View>
                <Text style={[styles.planTitle, p.locked && styles.planTitleLocked]} numberOfLines={2}>{p.title}</Text>
                {p.locked && p.unlockMessage ? (
                  <Text style={styles.lockMessage}>{p.unlockMessage}</Text>
                ) : firstLine ? (
                  <Text style={styles.planDesc} numberOfLines={2}>{firstLine}</Text>
                ) : null}

                {isInProgress && (
                  <View style={styles.progressRow}>
                    <View style={styles.progressBarBg}>
                      <View style={[styles.progressBarFill, { width: `${p.progressPercent}%` as any, backgroundColor: category.colorTheme }]} />
                    </View>
                    <Text style={styles.progressPctText}>{p.progressPercent}%</Text>
                  </View>
                )}

                <View style={styles.planMetaRow}>
                  <Text style={styles.planMetaText}>
                    {p.moduleCount} module{p.moduleCount === 1 ? "" : "s"} · {p.lessonCount} lesson{p.lessonCount === 1 ? "" : "s"}
                  </Text>
                  {p.estimatedWeeks ? (
                    <Text style={styles.planMetaText}>~{p.estimatedWeeks} wk{p.estimatedWeeks === 1 ? "" : "s"}</Text>
                  ) : null}
                </View>

                {p.locked ? (
                  <View style={styles.actionBtnLocked}>
                    <Ionicons name="lock-closed" size={13} color={colors.textMuted} />
                    <Text style={styles.actionBtnLockedText}>Locked</Text>
                  </View>
                ) : (
                  <TouchableOpacity accessibilityRole="button"
                    style={[styles.actionBtn, { backgroundColor: category.colorTheme }]}
                    // Preview never starts (enrols in) a plan: it opens the plan's own preview.
                    onPress={(e) => { e.stopPropagation?.(); if (preview) router.push(`/plan/${p.id}` as any); else goToPlanOrQuestions(p.id); }}
                  >
                    <Text style={styles.actionBtnText}>{preview ? (p.status && p.status !== "published" ? "Preview Plan · Draft" : "View Plan") : isCompleted ? "Do Again" : isInProgress ? "Continue" : "Start Plan"}</Text>
                  </TouchableOpacity>
                )}
                </View>
                {p.coverImageUrl ? (
                  <View style={[styles.planPhotoWrap, { width: photoWidth }]} accessibilityElementsHidden importantForAccessibility="no">
                    <ContentImage uri={p.coverImageUrl} color={category.colorTheme} style={[StyleSheet.absoluteFill, p.locked ? { opacity: 0.45 } : null]} fallbackStyle={StyleSheet.absoluteFill} />
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.lightCream },
    errorText: { fontSize: 15, color: c.textMuted, fontFamily: "Inter_400Regular" },

    header: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 20, gap: 8, overflow: "hidden" },
    headerTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    headerTitle: { fontSize: 22, fontWeight: "700", color: "#fff", fontFamily: "Inter_700Bold", marginTop: 10 },
    headerDescription: { fontSize: 13, color: "rgba(255,255,255,0.88)", fontFamily: "Inter_400Regular", lineHeight: 19 },
    headerCount: { fontSize: 12, color: "rgba(255,255,255,0.75)", fontFamily: "Inter_500Medium", marginTop: 2 },
    parentLink: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8, alignSelf: "flex-start" },
    parentLinkText: { fontSize: 12.5, color: "rgba(255,255,255,0.9)", fontFamily: "Inter_600SemiBold" },
    subCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, borderLeftWidth: 5, padding: 16, marginBottom: 12 },
    subTitle: { fontSize: 16.5, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    sectionLabel: { fontSize: 12, letterSpacing: 0.6, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", marginTop: 10, marginBottom: 10 },

    celebrationBanner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: c.accentGreen, paddingHorizontal: 16, paddingVertical: 10 },
    celebrationText: { color: "#fff", fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold", flex: 1 },

    scroll: { padding: 20 },
    emptyState: { alignItems: "center", paddingVertical: 40, gap: 10 },
    emptyStateText: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_400Regular" },

    planCard: { flexDirection: "row", backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, marginBottom: 14, overflow: "hidden" },
    planCardBody: { flex: 1, padding: 16 },
    // Absolute-filled picture in a stretched column: the card's height comes from the text, never from the image.
    planPhotoWrap: { alignSelf: "stretch", minHeight: 140 },
    subPhoto: { width: 64, height: 64, borderRadius: 12, overflow: "hidden" },
    planCardLocked: { backgroundColor: c.cardBeige, opacity: 0.85 },
    planCardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    topicBadge: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
    topicBadgeText: { fontSize: 11, fontWeight: "700", fontFamily: "Inter_700Bold" },
    completedBadge: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: withAlpha(c.accentGreen, 0.12), borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
    completedBadgeText: { fontSize: 11, color: c.accentText!, fontFamily: "Inter_600SemiBold" },

    planTitle: { fontSize: 16, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", marginTop: 10 },
    planTitleLocked: { color: c.textMuted },
    planDesc: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 4, lineHeight: 18 },
    lockMessage: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_500Medium", marginTop: 4, fontStyle: "italic" },

    progressRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
    progressBarBg: { flex: 1, height: 5, backgroundColor: c.progressTrack, borderRadius: 3, overflow: "hidden" },
    progressBarFill: { height: 5, borderRadius: 3 },
    progressPctText: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_400Regular", minWidth: 30 },

    planMetaRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 10 },
    planMetaText: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_400Regular" },

    actionBtn: { borderRadius: 10, paddingVertical: 10, alignItems: "center", marginTop: 14 },
    actionBtnText: { color: "#fff", fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold" },
    actionBtnLocked: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, paddingVertical: 10, marginTop: 14, backgroundColor: c.borderBeige },
    actionBtnLockedText: { color: c.textMuted, fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold" },
  });
}