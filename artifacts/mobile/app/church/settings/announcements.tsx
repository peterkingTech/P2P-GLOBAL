import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, ActivityIndicator, Platform, Modal, FlatList, Image, Switch } from "react-native";
import { Stack, useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { useAuth } from "@/contexts/AuthContext";
import { useData, ChurchAnnouncement, ChurchAnnouncementType } from "@/contexts/DataContext";
import { resolveMediaUpload } from "@/lib/mediaUpload";
import { AnnouncementGallery } from "@/components/church/AnnouncementMedia";
import type { AnnouncementMediaItem } from "@/contexts/data/types";
import colors from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";

import { useSheetWidth } from "@/hooks/useLayout";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
import { useMessagePlaceholder } from "@/lib/messagePrivacy";
import TC from "@/constants/colors";
const TYPE_OPTIONS: { value: ChurchAnnouncementType; label: string }[] = [
  { value: "general", label: "General" }, { value: "bible_study", label: "Bible Study" },
  { value: "discipleship", label: "Discipleship" }, { value: "prayer", label: "Prayer" },
  { value: "learning_goal", label: "Learning Goal" }, { value: "study_plan", label: "Study Plan" },
  { value: "event", label: "Event" }, { value: "important", label: "Important" },
  { value: "reminder", label: "Reminder" }, { value: "other", label: "Other" },
];
const STATUS_COLORS: Record<string, string> = {
  draft: colors.textMuted, scheduled: "#D97706", published: colors.accentGreen, archived: colors.textMuted,
};
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_MEDIA_ITEMS = 10; // same limit as the server (lib/announcementMedia.ts)
const MAX_VIDEO_SECONDS = 90;

export default function ChurchAnnouncementsManagementScreen() {
  const privacyPlaceholder = useMessagePlaceholder(); // privacy reminder in the empty composer (lib/messagePrivacy)
  const sheetWidth = useSheetWidth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { supabase } = useAuth();
  const { userChurch, isChurchLeader, getAnnouncements, createAnnouncement, updateAnnouncement } = useData();
  const [items, setItems] = useState<ChurchAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [typePickerOpen, setTypePickerOpen] = useState(false);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [announcementType, setAnnouncementType] = useState<ChurchAnnouncementType>("general");
  const [announcementTypeOther, setAnnouncementTypeOther] = useState("");
  // Photos + videos, in the order members will see them (brief 2026-12-14). Uploaded to this church's announcement
  // folder in church-media (leadership-only storage rule) — never Missions storage.
  const [media, setMedia] = useState<AnnouncementMediaItem[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState<string | null>(null);
  const [previewW, setPreviewW] = useState(0);
  const { compose } = useLocalSearchParams<{ compose?: string }>();
  useEffect(() => { if (compose === "1") setComposerOpen(true); }, [compose]);
  const [scheduleLater, setScheduleLater] = useState(false);
  const [publishAt, setPublishAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [isFeatured, setIsFeatured] = useState(false);
  const [posting, setPosting] = useState(false);

  const load = useCallback(async () => {
    if (!userChurch) { setLoading(false); return; } // not in a church: show the empty state, not a spinner
    setLoading(true);
    setItems(await getAnnouncements(userChurch.id, true));
    setLoading(false);
  }, [userChurch, getAnnouncements]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  function resetForm() {
    setTitle(""); setBody(""); setAnnouncementType("general"); setAnnouncementTypeOther("");
    setMedia([]); setScheduleLater(false); setPublishAt(""); setExpiresAt(""); setIsFeatured(false);
  }

  async function handlePickMedia() {
    if (!userChurch) return;
    const room = MAX_MEDIA_ITEMS - media.length;
    if (room <= 0) { showAlert("That's the most", `An announcement can have up to ${MAX_MEDIA_ITEMS} photos and videos.`); return; }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { showAlert("Permission needed", "Please allow photo library access to attach media."); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All, quality: 0.8, videoMaxDuration: MAX_VIDEO_SECONDS,
      allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true,
    });
    if (result.canceled || !result.assets?.length) return;
    const assets = result.assets.slice(0, room);
    const skipped: string[] = [];
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i];
      if (asset.fileSize && asset.fileSize > MAX_MEDIA_BYTES) { skipped.push("a file over 25 MB"); continue; }
      if (asset.type === "video" && asset.duration && asset.duration / 1000 > MAX_VIDEO_SECONDS) { skipped.push(`a video over ${MAX_VIDEO_SECONDS} seconds`); continue; }
      setUploadingMedia(`Uploading ${i + 1} of ${assets.length}…`);
      try {
        const isVideo = asset.type === "video";
        const { ext, contentType } = resolveMediaUpload({ ...asset, mimeType: asset.mimeType ?? (isVideo ? "video/mp4" : "image/jpeg") });
        const path = `${userChurch.id}/announcements/${Date.now()}-${i}/media.${ext}`;
        const response = await fetch(asset.uri);
        const arrayBuffer = await response.arrayBuffer();
        const { error } = await supabase.storage.from("church-media").upload(path, arrayBuffer, { contentType, upsert: true });
        if (error) { skipped.push(`one file (${error.message})`); continue; }
        const { data } = supabase.storage.from("church-media").getPublicUrl(path);
        const item: AnnouncementMediaItem = {
          type: isVideo ? "video" : "image", url: data.publicUrl,
          width: asset.width || null, height: asset.height || null,
          durationSeconds: isVideo && asset.duration ? (asset.duration > 1000 ? asset.duration / 1000 : asset.duration) : null,
        };
        setMedia((list) => [...list, item]);
      } catch { skipped.push("one file"); }
    }
    setUploadingMedia(null);
    if (skipped.length) showAlert("Some files weren't added", `Skipped: ${skipped.join(", ")}.`);
  }

  const moveMedia = (i: number, d: -1 | 1) => setMedia((list) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const next = [...list]; [next[i], next[j]] = [next[j], next[i]]; return next;
  });
  const removeMedia = (i: number) => setMedia((list) => list.filter((_, k) => k !== i));
  const canPublish = !!title.trim() && (!!body.trim() || media.length > 0) && !uploadingMedia;

  async function handlePost() {
    if (!userChurch || !canPublish) return;
    if (scheduleLater && !publishAt.trim()) { showAlert("Choose a publish date", ""); return; }
    setPosting(true);
    const { error } = await createAnnouncement(userChurch.id, {
      title: title.trim(), body: body.trim(),
      announcementType, announcementTypeOther: announcementType === "other" ? announcementTypeOther.trim() : undefined,
      media,
      publishAt: scheduleLater ? new Date(publishAt).toISOString() : undefined,
      expiresAt: expiresAt.trim() ? new Date(expiresAt).toISOString() : undefined,
      isFeatured,
    });
    setPosting(false);
    if (error) { showAlert("Couldn't post announcement", error); return; }
    resetForm(); setComposerOpen(false); load();
  }

  async function handleArchive(item: ChurchAnnouncement) {
    if (!userChurch) return;
    const err = await updateAnnouncement(userChurch.id, item.id, { status: "archived" });
    if (err) showAlert("Couldn't archive", err);
    else load();
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + (Platform.OS === "web" ? 40 : 16) }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" accessibilityRole="button" hitSlop={10} onPress={() => router.back()} style={styles.backBtn}><Ionicons name="arrow-back" size={22} color={colors.textDark} /></TouchableOpacity>
        <Text style={styles.headerTitle}>Manage Announcements</Text>
      </View>

      {!isChurchLeader ? (
        <View style={styles.content}><Text style={styles.lockedText}>Only church leadership can manage announcements.</Text></View>
      ) : (
        <>
          <AppButton label="New Announcement" onPress={() => setComposerOpen(true)} icon="add" style={{ marginHorizontal: 16, marginTop: 16 }} />

          {loading ? (
            <ActivityIndicator color={colors.accentGreen} style={{ marginTop: 20 }} />
          ) : (
            <FlatList
              data={items}
              keyExtractor={(a) => a.id}
              contentContainerStyle={styles.content}
              ListEmptyComponent={<Text style={styles.emptyText}>No announcements yet.{"\n"}Your church's latest updates will appear here.</Text>}
              renderItem={({ item }) => (
                <View style={styles.card}>
                  <View style={styles.cardTopRow}>
                    <Text style={[styles.statusBadge, { backgroundColor: STATUS_COLORS[item.status] }]}>{item.status.toUpperCase()}</Text>
                    {item.isFeatured && <Text style={styles.featuredBadge}>⭐ Featured</Text>}
                  </View>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.cardBody} numberOfLines={2}>{item.body}</Text>
                  <Text style={styles.cardMeta}>
                    {item.status === "scheduled" && item.publishAt ? `Publishes ${new Date(item.publishAt).toLocaleString()}` : new Date(item.createdAt).toLocaleDateString()}
                  </Text>
                  {item.status !== "archived" && (
                    <TouchableOpacity accessibilityRole="button" onPress={() => handleArchive(item)}><Text style={styles.archiveText}>Archive</Text></TouchableOpacity>
                  )}
                </View>
              )}
            />
          )}
        </>
      )}

      <Modal visible={composerOpen} animationType="slide" transparent onRequestClose={() => setComposerOpen(false)}>
        <View style={styles.modalOverlay}>
          <ScrollView style={[styles.modalSheet, sheetWidth]} contentContainerStyle={{ gap: 10 }}>
            <Text style={styles.modalTitle}>New Announcement</Text>
            <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor={colors.textMuted} />
            <TextInput style={[styles.input, styles.textArea]} value={body} onChangeText={setBody} placeholder={privacyPlaceholder} placeholderTextColor={colors.textMuted} multiline />

            <AppButton label={`${TYPE_OPTIONS.find((t) => t.value === announcementType)?.label}`} onPress={() => setTypePickerOpen(true)} variant="secondary" icon="chevron-down" iconPosition="trailing" />
            {announcementType === "other" && (
              <TextInput style={styles.input} value={announcementTypeOther} onChangeText={setAnnouncementTypeOther} placeholder="Example: Weekly Discipleship Challenge" placeholderTextColor={colors.textMuted} />
            )}

            <AppButton label={media.length ? "Add more photos or videos" : "Add photos or videos"} onPress={handlePickMedia} variant="secondary" size="sm" icon="images-outline" disabled={!!uploadingMedia || media.length >= MAX_MEDIA_ITEMS} loading={!!uploadingMedia} />
            {uploadingMedia ? <Text style={styles.helperText}>{uploadingMedia}</Text> : <Text style={styles.helperText}>Up to {MAX_MEDIA_ITEMS} photos and videos (videos up to {MAX_VIDEO_SECONDS} seconds, files up to 25 MB). Use the arrows to change the order.</Text>}
            {media.map((m, i) => (
              <View key={m.url + i} style={styles.mediaRow}>
                {m.type === "image"
                  ? <Image source={{ uri: m.url }} style={styles.mediaThumb} accessibilityIgnoresInvertColors />
                  : <View style={[styles.mediaThumb, styles.videoThumb]}><Ionicons name="videocam" size={20} color="#fff" /></View>}
                <Text style={[styles.toggleLabel, { flex: 1 }]}>{m.type === "image" ? `Photo ${i + 1}` : `Video ${i + 1}${m.durationSeconds ? ` · ${Math.round(m.durationSeconds)} s` : ""}`}</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Move earlier" disabled={i === 0} onPress={() => moveMedia(i, -1)} hitSlop={6} style={styles.iconBtn}><Ionicons name="arrow-up" size={18} color={i === 0 ? colors.borderBeige : colors.textDark} /></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Move later" disabled={i === media.length - 1} onPress={() => moveMedia(i, 1)} hitSlop={6} style={styles.iconBtn}><Ionicons name="arrow-down" size={18} color={i === media.length - 1 ? colors.borderBeige : colors.textDark} /></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove" onPress={() => removeMedia(i)} hitSlop={6} style={styles.iconBtn}><Ionicons name="close-circle-outline" size={20} color={colors.textMuted} /></TouchableOpacity>
              </View>
            ))}

            {title.trim() || body.trim() || media.length ? (
              <View style={{ gap: 6, marginTop: 6 }}>
                <Text style={styles.toggleLabel}>Preview — how members will see it</Text>
                <View style={styles.card}>
                  {isFeatured ? <Text style={styles.featuredBadge}>⭐ FEATURED</Text> : null}
                  <Text style={styles.cardTitle}>{title.trim() || "Title"}</Text>
                  {body.trim() ? <Text style={[styles.cardBody, { lineHeight: 19 }]}>{body.trim()}</Text> : null}
                  <View onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w && Math.abs(w - previewW) > 1) setPreviewW(w); }}>
                    <AnnouncementGallery media={media} width={previewW} active={composerOpen} />
                  </View>
                </View>
              </View>
            ) : null}

            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>Feature this announcement</Text>
              <Switch value={isFeatured} onValueChange={setIsFeatured} trackColor={{ true: colors.accentGreen }} />
            </View>
            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>Schedule for later</Text>
              <Switch value={scheduleLater} onValueChange={setScheduleLater} trackColor={{ true: colors.accentGreen }} />
            </View>
            {scheduleLater && (
              <TextInput style={styles.input} value={publishAt} onChangeText={setPublishAt} placeholder="Publish at (YYYY-MM-DD HH:MM)" placeholderTextColor={colors.textMuted} />
            )}
            <TextInput style={styles.input} value={expiresAt} onChangeText={setExpiresAt} placeholder="Expires (optional, YYYY-MM-DD)" placeholderTextColor={colors.textMuted} />

            <View style={styles.modalBtnRow}>
              <AppButton label="Cancel" onPress={() => { setComposerOpen(false); resetForm(); }} variant="outline" style={{ flex: 1 }} />
              <AppButton label={scheduleLater ? "Schedule" : "Publish"} onPress={handlePost} disabled={posting || !canPublish} loading={posting} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={typePickerOpen} animationType="slide" transparent onRequestClose={() => setTypePickerOpen(false)}>
        <TouchableOpacity accessibilityRole="button" style={styles.modalOverlay} activeOpacity={1} onPress={() => setTypePickerOpen(false)}>
          <View style={[styles.modalSheet, sheetWidth]}>
            <Text style={styles.modalTitle}>Announcement Type</Text>
            <FlatList data={TYPE_OPTIONS} keyExtractor={(o) => o.value} renderItem={({ item }) => (
              <TouchableOpacity accessibilityRole="button" style={styles.optionRow} onPress={() => { setAnnouncementType(item.value); setTypePickerOpen(false); }}>
                <Text style={styles.optionRowText}>{item.label}</Text>
              </TouchableOpacity>
            )} />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.lightCream },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.borderBeige },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  content: { padding: 16, paddingBottom: 60, gap: 10 },
  lockedText: { textAlign: "center", color: colors.textMuted, marginTop: 40, fontFamily: "Inter_400Regular" },
  emptyText: { textAlign: "center", color: colors.textMuted, marginTop: 40, lineHeight: 20, fontFamily: "Inter_400Regular" },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 12, padding: 14 },
  cardTopRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  statusBadge: { fontSize: 10, fontWeight: "700", color: "#fff", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, fontFamily: "Inter_700Bold" },
  featuredBadge: { fontSize: 11, color: TC.warning!, fontWeight: "700", fontFamily: "Inter_700Bold" },
  cardTitle: { fontSize: 15, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  cardBody: { fontSize: 13, color: colors.textMid, marginTop: 4, fontFamily: "Inter_400Regular" },
  cardMeta: { fontSize: 11, color: colors.textMuted, marginTop: 8, fontFamily: "Inter_400Regular" },
  archiveText: { fontSize: 12, color: TC.error!, marginTop: 8, fontFamily: "Inter_500Medium" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  modalSheet: { backgroundColor: colors.lightCream, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: "85%", width: "100%", alignSelf: "center" },
  modalTitle: { fontSize: 17, fontWeight: "700", color: colors.textDark, marginBottom: 6, fontFamily: "Inter_700Bold" },
  input: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 12, color: colors.textDark, fontSize: 14, fontFamily: "Inter_400Regular",
  },
  textArea: { minHeight: 80, textAlignVertical: "top" },
  mediaRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 10, padding: 8 },
  mediaThumb: { width: 52, height: 52, borderRadius: 8, backgroundColor: colors.lightCream },
  videoThumb: { backgroundColor: "#1F2937", alignItems: "center", justifyContent: "center" },
  iconBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  helperText: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 4 },
  toggleLabel: { fontSize: 13, color: colors.textDark, fontFamily: "Inter_500Medium" },
  modalBtnRow: { flexDirection: "row", gap: 10, marginTop: 10, marginBottom: 20 },
  optionRow: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.borderBeige },
  optionRowText: { color: colors.textDark, fontSize: 14, fontFamily: "Inter_400Regular" },
}));