import React, { useCallback, useRef, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, Alert, type ViewToken } from "react-native";
import { Stack, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useData, ChurchAnnouncement, ChurchAnnouncementType } from "@/contexts/DataContext";
import { AnnouncementGallery } from "@/components/church/AnnouncementMedia";
import colors from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";

import { AppButton } from "@/components/ui";
import TC from "@/constants/colors";
const TYPE_LABELS: Record<ChurchAnnouncementType, string> = {
  general: "General", bible_study: "Bible Study", discipleship: "Discipleship", prayer: "Prayer",
  learning_goal: "Learning Goal", study_plan: "Study Plan", event: "Event", important: "Important",
  reminder: "Reminder", other: "Other",
};

export default function ChurchAnnouncementsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { userChurch, isChurchLeader, getAnnouncements, pinAnnouncement } = useData();
  const [announcements, setAnnouncements] = useState<ChurchAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [mediaW, setMediaW] = useState(0);
  // Only the announcement most on screen plays its video (one at a time); scrolling away pauses it.
  const [activeId, setActiveId] = useState<string | null>(null);
  const [focused, setFocused] = useState(true);
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    setActiveId(first ? (first.item as ChurchAnnouncement).id : null);
  }).current;

  const load = useCallback(async () => {
    if (!userChurch) { setLoading(false); return; } // not in a church: show the empty state, not a spinner
    setLoading(true);
    setAnnouncements(await getAnnouncements(userChurch.id));
    setLoading(false);
  }, [userChurch, getAnnouncements]);

  useFocusEffect(useCallback(() => { load(); setFocused(true); return () => setFocused(false); }, [load]));

  function handleLongPress(a: ChurchAnnouncement) {
    if (!isChurchLeader || !userChurch) return;
    Alert.alert(a.title, undefined, [
      {
        text: a.isPinned ? "Unpin" : "Pin", onPress: async () => {
          await pinAnnouncement(userChurch.id, a.id, !a.isPinned);
          load();
        },
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + 16 }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.headerRow}>
        <TouchableOpacity accessibilityLabel="Back" accessibilityRole="button" hitSlop={10} onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color={colors.textDark} /></TouchableOpacity>
        <Text style={styles.title}>Announcements</Text>
        {isChurchLeader ? (
          <TouchableOpacity accessibilityLabel="Settings" accessibilityRole="button" hitSlop={10} onPress={() => router.push("/church/settings/announcements" as any)}>
            <Ionicons name="settings-outline" size={20} color={colors.textDark} />
          </TouchableOpacity>
        ) : <View style={{ width: 22 }} />}
      </View>

      {isChurchLeader && (
        // One composer for announcements (photos, videos, preview): Manage Announcements.
        <AppButton label="New Announcement" onPress={() => router.push("/church/settings/announcements?compose=1" as any)} icon="add" style={{ marginHorizontal: 16 }} />
      )}

      {loading ? (
        <View style={styles.centerFill}><ActivityIndicator color={colors.accentGreen} /></View>
      ) : (
        <FlatList
          data={announcements}
          keyExtractor={(a) => a.id}
          contentContainerStyle={{ padding: 16, gap: 10, width: "100%", maxWidth: 760, alignSelf: "center" }}
          onViewableItemsChanged={onViewable} viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          ListEmptyComponent={
            <Text style={styles.emptyText}>No announcements yet.{"\n"}When your church leadership posts something, it'll show up here.</Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity style={[styles.card, item.isPinned && styles.cardPinned, item.isFeatured && styles.cardFeatured]} onLongPress={() => handleLongPress(item)}>
              <View style={styles.cardTopRow}>
                {item.isFeatured && <Text style={styles.featuredBadge}>⭐ FEATURED</Text>}
                <Text style={styles.typeTag}>{TYPE_LABELS[item.announcementType] ?? "General"}</Text>
              </View>
              <Text style={styles.cardTitle}>{item.isPinned ? "📌 " : ""}{item.title}</Text>
              {item.body ? <Text style={styles.cardBody}>{item.body}</Text> : null}
              <View onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w && Math.abs(w - mediaW) > 1) setMediaW(w); }}>
                <AnnouncementGallery
                  media={item.media?.length ? item.media : [...(item.imageUrl ? [{ type: "image" as const, url: item.imageUrl }] : []), ...(item.videoUrl ? [{ type: "video" as const, url: item.videoUrl }] : [])]}
                  width={mediaW} active={focused && activeId === item.id} />
              </View>
              <Text style={styles.cardMeta}>
                Posted by {item.authorName ?? "Church leadership"} · {new Date(item.createdAt).toLocaleDateString()}
              </Text>
            </TouchableOpacity>
          )}
        />
      )}

    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.lightCream },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 12 },
  title: { fontSize: 17, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  emptyText: { textAlign: "center", color: colors.textMuted, marginTop: 40, fontFamily: "Inter_400Regular" },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 12, padding: 14 },
  cardPinned: { borderColor: colors.accentGreen, borderWidth: 1.5 },
  cardFeatured: { borderColor: TC.warning!, borderWidth: 1.5 },
  cardTopRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  featuredBadge: { fontSize: 10, fontWeight: "700", color: TC.warning!, fontFamily: "Inter_700Bold" },
  typeTag: {
    fontSize: 10, fontWeight: "600", color: colors.textMid, fontFamily: "Inter_600SemiBold",
    backgroundColor: colors.lightCream, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2,
  },
  cardTitle: { fontSize: 15, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  cardBody: { fontSize: 13, color: colors.textMid, marginTop: 4, lineHeight: 19, fontFamily: "Inter_400Regular" },
  cardImage: { width: "100%", height: 160, borderRadius: 10, marginTop: 8, backgroundColor: colors.lightCream },
  videoBadgeRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8 },
  cardMeta: { fontSize: 11, color: colors.textMuted, marginTop: 8, fontFamily: "Inter_400Regular" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  modalSheet: { backgroundColor: colors.lightCream, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 10, width: "100%", alignSelf: "center" },
  modalTitle: { fontSize: 17, fontWeight: "700", color: colors.textDark, marginBottom: 6, fontFamily: "Inter_700Bold" },
  input: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 12, color: colors.textDark, fontSize: 14, fontFamily: "Inter_400Regular",
  },
  textArea: { minHeight: 90, textAlignVertical: "top" },
  modalBtnRow: { flexDirection: "row", gap: 10, marginTop: 10 },
}));