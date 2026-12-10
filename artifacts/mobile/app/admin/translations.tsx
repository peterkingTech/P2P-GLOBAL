import React, { useState, useEffect, useCallback } from "react";
import LanguageFlag from "@/components/language/LanguageFlag";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  TextInput,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import colors from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
import { apiFetch } from "@/lib/apiClient";
import { getApiUrl } from "@/lib/apiUrl";
import { supabase } from "@/contexts/AuthContext";
import TC from "@/constants/colors";

// ── Types ──────────────────────────────────────────────────────────────────────

type Language = { code: string; name_en: string; flag_emoji: string | null };
type CoverageRow = {
  code: string; name: string;
  modules: { total: number; approved: number; draft: number };
  lessons: { total: number; approved: number; draft: number };
};
type JobCounts = { pending: number; processing: number; failed: number; retrying: number };

// ── Helpers ────────────────────────────────────────────────────────────────────

function pct(n: number, total: number): number {
  if (!total) return 0;
  return Math.round((n / total) * 100);
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function TranslationsDashboard() {
  const router = useRouter();

  const [languages, setLanguages] = useState<Language[]>([]);
  const [coverage, setCoverage] = useState<Map<string, CoverageRow>>(new Map());
  const [jobCounts, setJobCounts] = useState<JobCounts>({ pending: 0, processing: 0, failed: 0, retrying: 0 });
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [languagesError, setLanguagesError] = useState<string | null>(null);

  // Single-lesson manual trigger — the bulk "Translate Curriculum" batch job
  // is gone (translations now happen automatically, on-demand, per lesson
  // request; see curriculum.ts's GET /lessons/:lessonId). This modal is kept
  // only as a manual escape hatch, e.g. to pre-warm the cache for a specific
  // lesson/language pair.
  const [triggerModal, setTriggerModal] = useState(false);
  const [triggerLessonId, setTriggerLessonId] = useState("");
  const [triggerLang, setTriggerLang] = useState("");
  const [triggerRunning, setTriggerRunning] = useState(false);
  const [triggerResult, setTriggerResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLanguagesError(null);
    try {
      const [{ data: langs, error: langsErr }, { data: mods }, { data: lessons }, { data: trans }, { data: jobs }, { data: drafts }] =
        await Promise.all([
          supabase.from("p2p_languages").select("code,name_en,flag_emoji").neq("code", "en").order("name_en"),
          supabase.from("p2p_modules").select("id", { count: "exact", head: true }),
          supabase.from("p2p_lessons").select("id", { count: "exact", head: true }),
          supabase.from("p2p_content_translations").select("language_code,content_type,status"),
          supabase.from("p2p_translation_jobs").select("status"),
          supabase.from("p2p_content_translations").select("id", { count: "exact", head: true }).eq("status", "draft"),
        ]);

      if (langsErr) {
        setLanguagesError("Could not load languages");
      }

      const totalMods = (mods as any)?.count ?? 0;
      const totalLess = (lessons as any)?.count ?? 0;

      // Build coverage map from fetched translations
      const map = new Map<string, CoverageRow>();
      for (const lang of (langs ?? []) as Language[]) {
        map.set(lang.code, {
          code: lang.code, name: lang.name_en,
          modules: { total: totalMods, approved: 0, draft: 0 },
          lessons: { total: totalLess, approved: 0, draft: 0 },
        });
      }
      for (const row of (trans ?? []) as { language_code: string; content_type: string; status: string }[]) {
        const entry = map.get(row.language_code);
        if (!entry) continue;
        if (row.content_type === "module") {
          if (row.status === "approved") entry.modules.approved++;
          else if (row.status === "draft") entry.modules.draft++;
        } else if (row.content_type === "lesson") {
          if (row.status === "approved") entry.lessons.approved++;
          else if (row.status === "draft") entry.lessons.draft++;
        }
      }

      const counts = { pending: 0, processing: 0, failed: 0, retrying: 0 };
      for (const j of (jobs ?? []) as { status: string }[]) {
        if (j.status in counts) counts[j.status as keyof typeof counts]++;
      }

      setLanguages((langs ?? []) as Language[]);
      setCoverage(map);
      setJobCounts(counts);
      setReviewCount((drafts as any)?.count ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!triggerModal) return;
    // Reset state left over from a previous open (e.g. a prior result/error)
    // so it doesn't appear to show a result before this attempt has run.
    setTriggerResult(null);
  }, [triggerModal]);

  async function runSingleLessonTrigger() {
    if (!triggerLessonId.trim() || !triggerLang) return showAlert("Enter a lesson ID and select a language", "");
    setTriggerRunning(true);
    setTriggerResult("Translating…");
    try {
      let res: Response;
      try {
        res = await apiFetch("/translations/admin/trigger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentType: "lesson", contentId: triggerLessonId.trim(), lang: triggerLang, force: true }),
        });
      } catch {
        // A thrown fetch (as opposed to a non-2xx response) means the
        // request never reached any server — network-level failure, not
        // an API error. Surface the URL we tried so it's actionable.
        throw new Error(`Could not reach the API server at ${getApiUrl()}. Is it running?`);
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `Request failed (HTTP ${res.status})`);
      setTriggerResult(`Done — translation cached for this lesson in ${triggerLang}.`);
      await load();
    } catch (e: any) {
      setTriggerResult(`Error: ${e.message}`);
    } finally {
      setTriggerRunning(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primaryGreen} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>

      {/* ── Header row ── */}
      <View style={styles.headerRow}>
        <Text style={styles.pageTitle}>Translation Dashboard</Text>
        <TouchableOpacity accessibilityLabel="Refresh" accessibilityRole="button" hitSlop={10} style={styles.refreshBtn} onPress={load}>
          <Ionicons name="refresh" size={16} color={colors.primaryGreen} />
        </TouchableOpacity>
      </View>

      {/* ── Status cards ── */}
      <View style={styles.cardsRow}>
        <StatCard label="Pending" value={jobCounts.pending} color="#F59E0B" icon="time" />
        <StatCard label="Processing" value={jobCounts.processing} color="#3B82F6" icon="sync" />
        <StatCard label="Failed" value={jobCounts.failed} color={TC.error!} icon="alert-circle" />
        <StatCard label="Review Queue" value={reviewCount} color={colors.primaryGreen} icon="checkmark-circle" />
      </View>

      {/* ── Quick actions ── */}
      <View style={styles.actionsRow}>
        <AppButton label={`Review Queue (${reviewCount})`} onPress={() => router.push("/admin/translation-review" as any)} size="sm" icon="eye-outline" />
        <AppButton label="Job Log" onPress={() => router.push("/admin/translation-jobs" as any)} variant="secondary" size="sm" icon="list" />
        <AppButton label="Translate a Lesson" onPress={() => setTriggerModal(true)} variant="secondary" size="sm" icon="flash" />
      </View>

      {/* ── On-demand translation notice ── */}
      <View style={styles.infoBanner}>
        <Ionicons name="information-circle-outline" size={16} color={colors.primaryGreen} />
        <Text style={styles.infoBannerText}>
          Translations are now generated automatically when users request lessons in their language and cached permanently. No manual translation runs are needed.
        </Text>
      </View>

      {/* ── Language coverage grid ── */}
      <Text style={styles.sectionTitle}>Language Coverage</Text>
      <View style={styles.table}>
        <View style={[styles.tableRow, styles.tableHeader]}>
          <Text style={[styles.tableCell, styles.tableCellLang, styles.tableHeaderText]}>Language</Text>
          <Text style={[styles.tableCell, styles.tableCellNum, styles.tableHeaderText]}>Modules</Text>
          <Text style={[styles.tableCell, styles.tableCellNum, styles.tableHeaderText]}>Lessons</Text>
          <Text style={[styles.tableCell, styles.tableCellAction]} />
        </View>
        {languages.map((lang) => {
          const cov = coverage.get(lang.code);
          const modPct = pct(cov?.modules.approved ?? 0, cov?.modules.total ?? 1);
          const lesPct = pct(cov?.lessons.approved ?? 0, cov?.lessons.total ?? 1);
          const modDraft = cov?.modules.draft ?? 0;
          const lesDraft = cov?.lessons.draft ?? 0;
          return (
            <View key={lang.code} style={styles.tableRow}>
              <View style={[styles.tableCell, styles.tableCellLang, { flexDirection: "row", alignItems: "center", gap: 6 }]}>
                <LanguageFlag language={lang.code} size={16} />
                <Text style={styles.langName}>{lang.name_en}</Text>
                <Text style={styles.langCode}>({lang.code})</Text>
              </View>
              <View style={[styles.tableCell, styles.tableCellNum]}>
                <CoverageBar pct={modPct} draft={modDraft} total={cov?.modules.total ?? 0} />
              </View>
              <View style={[styles.tableCell, styles.tableCellNum]}>
                <CoverageBar pct={lesPct} draft={lesDraft} total={cov?.lessons.total ?? 0} />
              </View>
              <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={`Translate a lesson into ${lang.name_en}`}
                style={[styles.tableCell, styles.tableCellAction, styles.translateBtn]}
                onPress={() => {
                  setTriggerLang(lang.code);
                  setTriggerModal(true);
                }}
              >
                <Ionicons name="flash" size={12} color={colors.primaryGreen} />
              </TouchableOpacity>
            </View>
          );
        })}
        {languages.length === 0 && (
          <View style={styles.emptyRow}>
            <Text style={styles.emptyText}>No languages configured. Run migration 002 in Supabase.</Text>
          </View>
        )}
      </View>

      {/* ── Single-lesson manual translate modal ── */}
      <Modal visible={triggerModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Translate a Lesson</Text>
            <Text style={styles.modalSubtitle}>
              Manual escape hatch only — lessons translate automatically when a user opens them in their language.
            </Text>

            <Text style={styles.modalLabel}>Lesson ID</Text>
            <TextInput
              style={styles.textInput}
              value={triggerLessonId}
              onChangeText={setTriggerLessonId}
              placeholder="Paste the lesson's UUID"
              placeholderTextColor={TC.inputPlaceholder}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.modalLabel}>Target Language</Text>
            {languagesError ? (
              <View style={styles.progressBox}>
                <Text style={styles.progressText}>{languagesError}</Text>
              </View>
            ) : (
              <ScrollView style={styles.pickerScroll} nestedScrollEnabled>
                {languages.map((l) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={l.code}
                    style={[styles.pickerItem, triggerLang === l.code && styles.pickerItemActive]}
                    onPress={() => setTriggerLang(l.code)}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <LanguageFlag language={l.code} size={16} />
                      <Text style={[styles.pickerItemText, triggerLang === l.code && styles.pickerItemTextActive]}>{l.name_en}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {triggerResult ? (
              <View style={styles.progressBox}>
                <Text style={styles.progressText}>{triggerResult}</Text>
              </View>
            ) : null}

            <View style={styles.modalButtons}>
              <AppButton label="Cancel" onPress={() => { setTriggerModal(false); setTriggerResult(null); setTriggerLessonId(""); }} variant="outline" disabled={triggerRunning} style={{ flex: 1 }} />
              <AppButton label="Translate" onPress={runSingleLessonTrigger} disabled={triggerRunning} loading={triggerRunning} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

    </ScrollView>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function StatCard({ label, value, color, icon }: {
  label: string; value: number; color: string; icon: any;
}) {
  return (
    <View style={[styles.statCard, { borderLeftColor: color }]}>
      <Ionicons name={icon} size={16} color={color} />
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function CoverageBar({ pct: p, draft, total }: { pct: number; draft: number; total: number }) {
  return (
    <View>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${p}%` as any }]} />
      </View>
      <Text style={styles.barLabel}>{p}% approved{draft > 0 ? ` · ${draft} draft` : ""}</Text>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.lightCream },
  content: { padding: 16, gap: 0 },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },

  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  pageTitle: { fontSize: 20, fontWeight: "700", color: colors.primaryText!, fontFamily: "Inter_700Bold" },
  refreshBtn: { padding: 6 },

  cardsRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  statCard: {
    flex: 1, backgroundColor: colors.card, borderRadius: 10, padding: 10,
    borderLeftWidth: 3, alignItems: "center", gap: 2,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, shadowOffset: { width: 0, height: 1 },
  },
  statValue: { fontSize: 22, fontWeight: "700", fontFamily: "Inter_700Bold" },
  statLabel: { fontSize: 10, color: TC.textSecondary!, textAlign: "center", fontFamily: "Inter_500Medium" },

  actionsRow: { flexDirection: "row", gap: 8, marginBottom: 20, flexWrap: "wrap" },

  infoBanner: {
    flexDirection: "row", gap: 8, alignItems: "flex-start",
    backgroundColor: colors.primaryGreen + "11", borderRadius: 10, borderWidth: 1,
    borderColor: colors.primaryGreen + "33", padding: 12, marginBottom: 20,
  },
  infoBannerText: { flex: 1, fontSize: 12, color: TC.textSecondary!, lineHeight: 18, fontFamily: "Inter_400Regular" },

  sectionTitle: { fontSize: 15, fontWeight: "700", color: TC.textPrimary!, marginBottom: 8, fontFamily: "Inter_700Bold" },

  table: { backgroundColor: colors.card, borderRadius: 12, overflow: "hidden", marginBottom: 24 },
  tableRow: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: TC.borderBeige },
  tableHeader: { backgroundColor: TC.cardBeige },
  tableHeaderText: { fontFamily: "Inter_600SemiBold", color: TC.textSecondary!, fontSize: 11 },
  tableCell: { padding: 10 },
  tableCellLang: { flex: 2 },
  tableCellNum: { flex: 2 },
  tableCellAction: { width: 36, alignItems: "center", justifyContent: "center" },
  translateBtn: { padding: 6 },
  langName: { fontSize: 13, color: TC.textPrimary!, fontFamily: "Inter_500Medium" },
  langCode: { fontSize: 11, color: TC.textMuted, fontFamily: "Inter_400Regular" },
  emptyRow: { padding: 16 },
  emptyText: { color: TC.textMuted, fontSize: 13, textAlign: "center" },

  barTrack: { height: 6, backgroundColor: "#E5E7EB", borderRadius: 3, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: colors.primaryGreen, borderRadius: 3 },
  barLabel: { fontSize: 10, color: TC.textSecondary!, marginTop: 2, fontFamily: "Inter_400Regular" },

  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 24 },
  modalBox: { backgroundColor: colors.card, borderRadius: 16, padding: 20, gap: 10 },
  modalTitle: { fontSize: 18, fontWeight: "700", color: TC.textPrimary!, fontFamily: "Inter_700Bold", marginBottom: 4 },
  modalSubtitle: { fontSize: 12, color: TC.textMuted, fontFamily: "Inter_400Regular", marginBottom: 4 },
  modalLabel: { fontSize: 13, color: TC.textSecondary!, fontFamily: "Inter_600SemiBold" },
  textInput: {
    borderWidth: 1, borderColor: TC.borderBeige, borderRadius: 8,
    padding: 10, fontSize: 13, color: TC.textPrimary!, fontFamily: "Inter_400Regular",
  },
  pickerScroll: { maxHeight: 140, borderWidth: 1, borderColor: TC.borderBeige, borderRadius: 8 },
  pickerItem: { padding: 10, borderBottomWidth: 1, borderBottomColor: TC.borderBeige },
  pickerItemActive: { backgroundColor: colors.primaryGreen + "22" },
  pickerItemText: { fontSize: 13, color: TC.textPrimary!, fontFamily: "Inter_400Regular" },
  pickerItemTextActive: { color: colors.primaryText!, fontFamily: "Inter_600SemiBold" },
  progressBox: { backgroundColor: TC.cardBeige, borderRadius: 8, padding: 10 },
  progressText: { fontSize: 12, color: TC.textSecondary!, fontFamily: "Inter_400Regular" },
  modalButtons: { flexDirection: "row", gap: 10, marginTop: 4 },
}));
