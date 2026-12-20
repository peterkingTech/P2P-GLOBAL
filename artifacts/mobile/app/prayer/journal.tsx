import { withAlpha } from "@/lib/colorUtils";
import React, { useState, useEffect, useCallback } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Modal } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, supabase } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { getMyJournal, updateJournalEntry, type JournalEntry2, type JournalStatus } from "@/lib/prayerJournal2Api";
import { getScriptureReference } from "@/lib/prayerTopicsApi";

import { useSheetWidth } from "@/hooks/useLayout";
import { openScripture } from "@/lib/openScripture";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
type Tab = "journal" | "confessions";
interface ConfessionSummary { confession_lines: { declaration: string }[] | null; morning_notification: boolean; notification_time: string | null }
const PAGE_SIZE = 20;

const STATUS_LABELS: Record<JournalStatus, string> = {
  still_praying: "Still Praying", trusting_god: "Trusting God", god_is_answering: "God Is Answering",
  answered: "Answered", no_longer_needed: "No Longer Needed",
};
// "Answered" is no longer offered (owner 2026-12-12: "remove the answered"); testimonies go on the Testimony Wall.
const STATUS_OPTIONS: JournalStatus[] = ["still_praying", "trusting_god", "god_is_answering", "no_longer_needed"];


// My Prayers (owner 2026-12-12): one personal screen — Journal (write your own prayers, private to you; paginated
// routes/prayerJournal.ts API) and Confessions (your personal faith declarations, built in /prayer/build-confession).
// No "mark as answered" step any more; earlier answered entries simply stay in the journal with their notes.
export default function PrayerJournalScreen() {
  const sheetWidth = useSheetWidth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { compose, tab: tabParam } = useLocalSearchParams<{ compose?: string; tab?: string }>();
  const { profile } = useAuth();
  const { colors } = useTheme();
  const styles = makeStyles(colors);

  const [entries, setEntries] = useState<JournalEntry2[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>(tabParam === "confessions" ? "confessions" : "journal");
  const [confession, setConfession] = useState<ConfessionSummary | null>(null);
  const [confessionLoaded, setConfessionLoaded] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [scriptureCache, setScriptureCache] = useState<Record<string, string>>({});

  const [writeOpen, setWriteOpen] = useState(compose === "true");
  const [newCategory, setNewCategory] = useState("");
  const [newText, setNewText] = useState("");
  const [saving, setSaving] = useState(false);

  const loadPage = useCallback(async (pageNum: number) => {
    const result = await getMyJournal(pageNum, PAGE_SIZE);
    setTotal(result.total);
    return result.entries;
  }, []);

  const reload = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      const first = await loadPage(0);
      setEntries(first);
      setPage(0);
    } finally {
      setLoading(false);
    }
  }, [profile?.id, loadPage]);

  useEffect(() => { reload(); }, [reload]);

  // Confessions: re-read whenever the screen comes back into view (after building or editing them).
  useFocusEffect(useCallback(() => {
    if (!profile?.id) return;
    let live = true;
    supabase.from("p2p_personal_confessions").select("confession_lines,morning_notification,notification_time").eq("user_id", profile.id).maybeSingle()
      .then(({ data }) => { if (live) { setConfession((data as ConfessionSummary) ?? null); setConfessionLoaded(true); } });
    return () => { live = false; };
  }, [profile?.id]));

  async function loadMore() {
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const more = await loadPage(nextPage);
      setEntries((prev) => [...prev, ...more]);
      setPage(nextPage);
    } finally {
      setLoadingMore(false);
    }
  }

  async function submitNewPrayer() {
    if (!newText.trim() || !profile?.id) return;
    setSaving(true);
    await supabase.from("p2p_prayer_journal").insert({ user_id: profile.id, prayer_text: newText.trim(), category: newCategory.trim() || null });
    setSaving(false);
    setNewText("");
    setNewCategory("");
    setWriteOpen(false);
    reload();
  }

  async function handleSetStatus(id: string, status: JournalStatus) {
    try {
      await updateJournalEntry(id, { status });
      reload();
    } catch (e: any) {
      showAlert("Couldn't update status", e.message ?? "Please try again.");
    }
  }

  async function handleReadScripture(entry: JournalEntry2) {
    if (!entry.scriptureReferenceId) return;
    let display = scriptureCache[entry.scriptureReferenceId];
    if (!display) {
      try {
        const ref = await getScriptureReference(entry.scriptureReferenceId);
        display = ref.referenceDisplay;
        setScriptureCache((prev) => ({ ...prev, [entry.scriptureReferenceId as string]: display }));
      } catch {
        showAlert("Couldn't load Scripture", "Please try again.");
        return;
      }
    }
    openScripture(display);
  }

  function handleContinuePath(entry: JournalEntry2) {
    if (!entry.category?.startsWith("path:")) return;
    router.push(`/prayer/paths/${entry.category.slice(5)}` as any);
  }

  function handlePrayAgain(entry: JournalEntry2) {
    setNewCategory(entry.category ?? "");
    setNewText("");
    setWriteOpen(true);
  }

  const searchLower = search.trim().toLowerCase();
  const filtered = entries.filter((e) => !searchLower || e.prayerText.toLowerCase().includes(searchLower));
  const hasMore = entries.length < total;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.headerBar}>
        <TouchableOpacity accessibilityLabel="Back" accessibilityRole="button" onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="arrow-back" size={22} color={colors.upperRoomCream} />
        </TouchableOpacity>
        <Text style={styles.headerBarTitle} accessibilityRole="header">My Prayers</Text>
        {tab === "journal" ? (
          <TouchableOpacity accessibilityLabel="Write a prayer" accessibilityRole="button" onPress={() => { setNewCategory(""); setWriteOpen(true); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="add" size={24} color={colors.upperRoomAmber} />
          </TouchableOpacity>
        ) : <View style={{ width: 24 }} />}
      </View>

      <View style={styles.tabRow} accessibilityRole="tablist">
        {([["journal", "Journal", "create-outline"], ["confessions", "Confessions", "megaphone-outline"]] as const).map(([key, label, icon]) => (
          <TouchableOpacity key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} style={[styles.tabBtn, tab === key && styles.tabBtnActive]} onPress={() => setTab(key)}>
            <Ionicons name={icon} size={14} color={tab === key ? colors.upperRoomAmber : colors.upperRoomMuted} />
            <Text style={[styles.tabBtnText, tab === key && styles.tabBtnTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === "confessions" ? (
        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 60 }]} showsVerticalScrollIndicator={false}>
          <Text style={styles.confessionIntro}>Your personal faith declarations from Scripture — speak them over your life each day.</Text>
          {!confessionLoaded ? (
            <ActivityIndicator color={colors.upperRoomAmber} style={{ marginTop: 30 }} />
          ) : confession?.confession_lines?.length ? (
            <View style={styles.entryCard}>
              {confession.confession_lines.map((l, i) => (
                <Text key={i} style={styles.confessionLine}>{l.declaration}</Text>
              ))}
              <Text style={styles.entryDate}>
                {confession.morning_notification ? `Morning reminder set${confession.notification_time ? ` · ${confession.notification_time.slice(0, 5)}` : ""}` : "No morning reminder set"}
              </Text>
            </View>
          ) : (
            <Text style={styles.emptyText}>You haven't built a personal confession yet.</Text>
          )}
          <AppButton label={confession?.confession_lines?.length ? "Edit My Confession" : "Build My Confession"} onPress={() => router.push("/prayer/build-confession" as any)}
            variant="outline" icon="hammer-outline" style={{ marginTop: 14 }} />
        </ScrollView>
      ) : (<>
      <View style={styles.searchBar}>
        <Ionicons name="search" size={16} color={colors.upperRoomMuted} />
        <TextInput style={styles.searchInput} value={search} onChangeText={setSearch} placeholder="Search your prayers..." placeholderTextColor={colors.upperRoomMuted} accessibilityLabel="Search your prayers" />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 60 }]} showsVerticalScrollIndicator={false}>
        {loading ? (
          <ActivityIndicator color={colors.upperRoomAmber} style={{ marginTop: 40 }} />
        ) : filtered.length === 0 ? (
          <View style={{ alignItems: "center", gap: 12 }}>
            <Text style={styles.emptyText}>{search.trim() ? "No prayers match your search." : "No prayers written yet."}</Text>
            {!search.trim() ? <AppButton label="Write a Prayer" onPress={() => { setNewCategory(""); setWriteOpen(true); }} variant="outline" icon="create-outline" /> : null}
          </View>
        ) : (
          filtered.map((e) => {
            const expanded = expandedId === e.id;
            const isPathEntry = e.category?.startsWith("path:");
            return (
              <TouchableOpacity accessibilityRole="button" key={e.id} style={styles.entryCard} activeOpacity={0.9} onPress={() => setExpandedId(expanded ? null : e.id)}>
                <View style={styles.entryTopRow}>
                  <Text style={styles.entryDate}>{new Date(e.createdAt).toLocaleDateString()}</Text>
                  {e.category ? <View style={styles.categoryTag}><Text style={styles.categoryTagText}>{isPathEntry ? "Prayer Path" : e.category}</Text></View> : null}
                  {e.status && e.status !== "answered" && <View style={styles.statusTag}><Text style={styles.statusTagText}>{STATUS_LABELS[e.status]}</Text></View>}
                </View>
                <Text style={styles.entryText} numberOfLines={expanded ? undefined : 2}>{e.prayerText}</Text>
                {expanded && (
                  <View style={styles.expandedBox}>
                    {/* Notes written on earlier answered entries stay visible (the person's own words). */}
                    {e.answerNotes ? <Text style={styles.answerNotesText}>{e.answerNotes}</Text> : null}
                    {!e.isAnswered && (
                      <>
                        <Text style={styles.statusLabel}>How is this prayer going?</Text>
                        <View style={styles.statusChipRow}>
                          {STATUS_OPTIONS.map((s) => (
                            <TouchableOpacity accessibilityRole="button" key={s} style={[styles.statusChip, e.status === s && styles.statusChipActive]} onPress={() => handleSetStatus(e.id, s)}>
                              <Text style={[styles.statusChipText, e.status === s && styles.statusChipTextActive]}>{STATUS_LABELS[s]}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </>
                    )}

                    <View style={styles.quickActionsRow}>
                      {!!e.scriptureReferenceId && (
                        <AppButton label="Read Scripture" onPress={() => handleReadScripture(e)} variant="outline" size="sm" icon="book-outline" />
                      )}
                      {isPathEntry && (
                        <AppButton label="Continue Path" onPress={() => handleContinuePath(e)} variant="outline" size="sm" icon="trail-sign-outline" />
                      )}
                      <AppButton label="Pray Again" onPress={() => handlePrayAgain(e)} variant="outline" size="sm" icon="refresh-outline" />
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          })
        )}

        {!loading && hasMore && (
          <AppButton label="Load More" onPress={loadMore} variant="tertiary" disabled={loadingMore} loading={loadingMore} />
        )}
      </ScrollView>
      </>)}

      <Modal visible={writeOpen} animationType="slide" transparent onRequestClose={() => setWriteOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, sheetWidth]}>
            <Text style={styles.modalTitle}>Write a Prayer</Text>
            <TextInput style={styles.modalInput} value={newCategory} onChangeText={setNewCategory} placeholder="Category (optional)" placeholderTextColor={colors.upperRoomMuted} />
            <TextInput style={[styles.modalInput, styles.modalTextarea]} value={newText} onChangeText={setNewText} placeholder="Write your prayer..." placeholderTextColor={colors.upperRoomMuted} multiline />
            <View style={styles.modalBtnRow}>
              <AppButton label="Cancel" onPress={() => setWriteOpen(false)} variant="outline" style={{ flex: 1 }} />
              <AppButton label="Save" onPress={submitNewPrayer} disabled={saving} loading={saving} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.upperRoomBg },
    headerBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14 },
    headerBarTitle: { fontSize: 16, fontWeight: "700", color: c.upperRoomCream, fontFamily: "Inter_700Bold" },
    searchBar: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.upperRoomCard, borderWidth: 1, borderColor: c.upperRoomBorder, borderRadius: 12, marginHorizontal: 16, paddingHorizontal: 12, paddingVertical: 10 },
    searchInput: { flex: 1, fontSize: 14, color: c.upperRoomCream, fontFamily: "Inter_400Regular" },
    tabRow: { flexDirection: "row", marginHorizontal: 16, marginBottom: 12, backgroundColor: c.upperRoomCard, borderRadius: 12, borderWidth: 1, borderColor: c.upperRoomBorder, padding: 4 },
    tabBtn: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingVertical: 9, borderRadius: 9 },
    tabBtnActive: { backgroundColor: withAlpha(c.upperRoomAmber, 0.18) },
    tabBtnText: { fontSize: 13, color: c.upperRoomMuted, fontFamily: "Inter_600SemiBold" },
    tabBtnTextActive: { color: c.upperRoomAmber },
    confessionIntro: { fontSize: 13, color: c.upperRoomMuted, fontFamily: "Inter_400Regular", lineHeight: 19, marginBottom: 12 },
    confessionLine: { fontSize: 14, color: c.upperRoomCream, fontFamily: "Inter_400Regular", lineHeight: 21, marginBottom: 8 },
    scroll: { padding: 16 },
    emptyText: { fontSize: 13, color: c.upperRoomMuted, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 40 },
    entryCard: { backgroundColor: c.upperRoomCard, borderWidth: 1, borderColor: c.upperRoomBorder, borderRadius: 14, padding: 14, marginBottom: 10 },
    entryTopRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" },
    entryDate: { fontSize: 11, color: c.upperRoomMuted, fontFamily: "Inter_400Regular" },
    categoryTag: { backgroundColor: withAlpha(c.upperRoomAmber, 0.12), borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
    categoryTagText: { fontSize: 10, color: c.upperRoomAmber, fontFamily: "Inter_600SemiBold" },
    statusTag: { backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
    statusTagText: { fontSize: 10, color: c.upperRoomMuted, fontFamily: "Inter_600SemiBold" },
    entryText: { fontSize: 14, color: c.upperRoomCream, fontFamily: "Inter_400Regular", lineHeight: 20 },
    expandedBox: { marginTop: 12, borderTopWidth: 1, borderTopColor: c.upperRoomBorder, paddingTop: 12 },
    answerNotesText: { fontSize: 13, color: c.upperRoomAmber, fontFamily: "Inter_400Regular", fontStyle: "italic", lineHeight: 19, marginTop: 6 },
    statusLabel: { fontSize: 11, color: c.upperRoomMuted, fontFamily: "Inter_500Medium", marginTop: 12, marginBottom: 6 },
    statusChipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    statusChip: { borderWidth: 1, borderColor: c.upperRoomBorder, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
    statusChipActive: { backgroundColor: c.upperRoomAmber, borderColor: c.upperRoomAmber },
    statusChipText: { fontSize: 11, color: c.upperRoomMuted, fontFamily: "Inter_500Medium" },
    statusChipTextActive: { color: c.upperRoomOnAmber!, fontFamily: "Inter_700Bold" },
    quickActionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
    quickActionText: { fontSize: 11, color: c.upperRoomAmber, fontFamily: "Inter_500Medium" },
    loadMoreText: { fontSize: 13, color: c.upperRoomAmber, fontFamily: "Inter_600SemiBold" },
    sectionHeading: { fontSize: 12, fontWeight: "700", color: c.upperRoomMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 20, marginBottom: 10 },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
    modalBox: { backgroundColor: c.upperRoomBg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32, borderWidth: 1, borderColor: c.upperRoomBorder, width: "100%", alignSelf: "center" },
    modalTitle: { fontSize: 17, fontWeight: "700", color: c.upperRoomCream, fontFamily: "Inter_700Bold", marginBottom: 14 },
    modalInput: { backgroundColor: c.upperRoomCard, borderWidth: 1, borderColor: c.upperRoomBorder, borderRadius: 10, padding: 12, color: c.upperRoomCream, fontSize: 14, fontFamily: "Inter_400Regular", marginBottom: 10 },
    modalTextarea: { minHeight: 100, textAlignVertical: "top" },
    modalBtnRow: { flexDirection: "row", gap: 10, marginTop: 8 },
    modalCancelText: { fontSize: 14, color: c.upperRoomMuted, fontFamily: "Inter_600SemiBold" },
    modalSaveText: { fontSize: 14, color: c.upperRoomOnAmber!, fontWeight: "700", fontFamily: "Inter_700Bold" },
  });
}
