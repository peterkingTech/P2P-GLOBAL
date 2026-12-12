import { withAlpha } from "@/lib/colorUtils";
import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Platform,
  ActivityIndicator,
  Switch,
  KeyboardAvoidingView,
  Alert,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  useData,
  PrayerWallPost,
  PrayerWallComment,
  PrayerWallVisibility,
} from "@/contexts/DataContext";
import { useAuth, supabase } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
import { timeAgo } from "@/lib/timeFormat";

// The Prayer page, simplified (owner 2026-12-12: "cut it down … remove the answered, just leave the testimony wall").
// One clear way to do each thing:
//   • Begin with Jesus — one line at the top.
//   • Pray the Word (with "What are you carrying?" and Prayer Paths beside it).
//   • My Prayers (journal + confessions) and the Testimony Wall.
//   • The Prayer Wall: post a request to everyone or to your peer group; others pray, say Amen and comment.
// Removed from this page (screens and data are kept, nothing is deleted): Pray Now / availability / invitations /
// upcoming prayer / Pray With Me / Prayer Requests / My Prayer commitments, the written-prayer library, the
// "Most engaged" sort, and every "mark as answered" step. Testimonies are shared on the Testimony Wall only.

function flagEmoji(code?: string | null): string {
  if (!code || code.length !== 2) return "🌍";
  const upper = code.toUpperCase();
  const codePoints = [...upper].map((c) => 127397 + c.charCodeAt(0));
  try {
    return String.fromCodePoint(...codePoints);
  } catch {
    return "🌍";
  }
}

function CommentsPanel({ postId }: { postId: string }) {
  const { getComments, addComment } = useData();
  const [comments, setComments] = useState<PrayerWallComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { t } = useTranslation();

  const load = useCallback(async () => {
    setLoading(true);
    setComments(await getComments(postId));
    setLoading(false);
  }, [postId, getComments]);

  useEffect(() => { load(); }, [load]);

  async function submit() {
    if (!text.trim()) return;
    setPosting(true);
    const err = await addComment(postId, text.trim());
    setPosting(false);
    if (!err) {
      setText("");
      await load();
    }
  }

  return (
    <View style={styles.commentsPanel}>
      {loading ? (
        <ActivityIndicator color={colors.upperRoomAmber} size="small" />
      ) : comments.length === 0 ? (
        <Text style={styles.commentEmpty}>{t("prayer.noComments")}</Text>
      ) : (
        comments.map((c) => (
          <View key={c.id} style={styles.commentRow}>
            <Text style={styles.commentName}>{c.userName || t("prayer.aBeliever")}</Text>
            <Text style={styles.commentBody}>{c.body}</Text>
          </View>
        ))
      )}
      <View style={styles.commentInputRow}>
        <TextInput
          style={styles.commentInput}
          value={text}
          onChangeText={setText}
          placeholder={t("prayer.writeComment")}
          placeholderTextColor={colors.upperRoomMuted}
          accessibilityLabel={t("prayer.writeComment")}
        />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Send comment" onPress={submit} disabled={posting || !text.trim()} style={styles.commentSendBtn}>
          {posting ? (
            <ActivityIndicator size="small" color={colors.upperRoomAmber} />
          ) : (
            <Ionicons name="send" size={16} color={colors.upperRoomAmber} />
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function PostCard({
  item,
  onReact,
  onReport,
}: {
  item: PrayerWallPost;
  onReact: (id: string, type: "praying" | "amen") => void;
  onReport: (post: PrayerWallPost) => void;
}) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { t } = useTranslation();
  const [showComments, setShowComments] = useState(false);
  // Earlier testimony posts on the wall still show (and keep their sparkle); new testimonies go to the Testimony Wall.
  const isTestimony = item.postType === "testimony";

  return (
    <View style={[styles.prayerCard, isTestimony && styles.testimonyCard]}>
      <View style={styles.prayerHeader}>
        <View style={styles.prayerAvatar}>
          <Text style={styles.prayerAvatarText}>{item.isAnonymous ? "?" : (item.userName || "?").charAt(0)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={styles.prayerName}>{item.userName || t("prayer.aBeliever")}</Text>
            <Text style={styles.flag}>{flagEmoji(item.nationCode)}</Text>
            {item.visibility === "peer_group" && (
              <Ionicons name="people" size={12} color={colors.upperRoomMuted} />
            )}
          </View>
          <Text style={styles.prayerMeta}>
            {timeAgo(item.createdAt, "ago")} · {isTestimony ? t("prayer.testimony") : t("prayer.request")}
          </Text>
        </View>
        {isTestimony && <Ionicons name="sparkles" size={18} color={colors.upperRoomAmber} />}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Report" style={styles.reportBtn} onPress={() => onReport(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="flag-outline" size={15} color={colors.upperRoomMuted} />
        </TouchableOpacity>
      </View>

      <Text style={styles.prayerText}>{item.body}</Text>

      <View style={styles.actionsRow}>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.reactBtn, item.myReactions.includes("praying") && styles.reactBtnActive]}
          onPress={() => {
            if (!item.myReactions.includes("praying")) {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onReact(item.id, "praying");
            }
          }}
        >
          <Ionicons name="hand-left" size={14} color={item.myReactions.includes("praying") ? colors.upperRoomAmber : colors.upperRoomMuted} />
          <Text style={[styles.reactBtnText, item.myReactions.includes("praying") && styles.reactBtnTextActive]}>
            {t("prayer.prayingCount", { count: item.prayingCount })}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.reactBtn, item.myReactions.includes("amen") && styles.reactBtnActive]}
          onPress={() => {
            if (!item.myReactions.includes("amen")) {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onReact(item.id, "amen");
            }
          }}
        >
          <Ionicons name="checkmark-circle" size={14} color={item.myReactions.includes("amen") ? colors.upperRoomAmber : colors.upperRoomMuted} />
          <Text style={[styles.reactBtnText, item.myReactions.includes("amen") && styles.reactBtnTextActive]}>
            {t("prayer.amenCount", { count: item.amenCount })}
          </Text>
        </TouchableOpacity>
        <AppButton label={`${item.commentCount}`} onPress={() => setShowComments((s) => !s)} variant="secondary" size="sm" icon="chatbubble-outline"
          accessibilityLabel={`${item.commentCount} comments. ${showComments ? "Hide" : "Show"} comments`} />
      </View>

      {showComments && <CommentsPanel postId={item.id} />}
    </View>
  );
}

// Shown inside the More tab (app/(tabs)/more.tsx), which passes its Prayer / Discover switch as topSlot.
export default function PrayerTab({ topSlot, reselectKey = "more" }: { topSlot?: React.ReactNode; reselectKey?: string } = {}) {
  const insets = useSafeAreaInsets();
  const capsuleTopInset = useTabCapsuleTopInset(insets.top);
  const tabScrollRef = React.useRef<ScrollView>(null);
  useScrollToTopOnTabReselect(reselectKey, tabScrollRef);
  const router = useRouter();
  const { profile } = useAuth();
  const { getPrayerWallPosts, createPrayerWallPost, reactToPost, reportContent } = useData();
  const { t } = useTranslation();

  // ── Prayer Wall ──
  const [section, setSection] = useState<"global" | "peer_group">("global");
  const [posts, setPosts] = useState<PrayerWallPost[]>([]);
  const [wallLoading, setWallLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [body, setBody] = useState("");
  const [nationCode, setNationCode] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [visibility, setVisibility] = useState<PrayerWallVisibility>("global");
  const [submitting, setSubmitting] = useState(false);

  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { contentMaxWidth } = useLayout();

  const topPad = insets.top + capsuleTopInset + (Platform.OS === "web" ? 67 : 0);

  // Newest first, always (the "Most engaged" sort was removed).
  const loadWall = useCallback(async () => {
    setWallLoading(true);
    setPosts(await getPrayerWallPosts("recent"));
    setWallLoading(false);
  }, [getPrayerWallPosts]);

  useEffect(() => { loadWall(); }, [loadWall]);

  const visiblePosts = posts.filter((p) => p.visibility === section);

  async function handleReact(id: string, type: "praying" | "amen") {
    setPosts((prev) => prev.map((p) => p.id === id
      ? {
          ...p,
          myReactions: [...p.myReactions, type],
          prayingCount: type === "praying" ? p.prayingCount + 1 : p.prayingCount,
          amenCount: type === "amen" ? p.amenCount + 1 : p.amenCount,
        }
      : p
    ));
    await reactToPost(id, type);
    if (type === "praying" && profile?.id) {
      const post = posts.find((p) => p.id === id);
      void supabase.from("p2p_user_activity_events").insert({
        user_id: profile.id,
        event_type: "prayer_offered",
        metadata: { prayer_id: id, recipient_id: post?.userId ?? null },
      });
    }
  }

  function handleReport(post: PrayerWallPost) {
    Alert.alert(
      t("prayer.reportTitle"),
      t("prayer.reportMessage"),
      [
        { text: t("prayer.cancel"), style: "cancel" },
        {
          text: t("prayer.report"),
          style: "destructive",
          onPress: async () => {
            const err = await reportContent("prayer_post", post.id, "Reported from prayer wall");
            showAlert(err ? t("prayer.couldntSendReport") : t("prayer.reported"), err || t("prayer.reportedMessage"));
          },
        },
      ]
    );
  }

  function openNewPost() {
    setBody("");
    setNationCode("");
    setVisibility(section);
    setShowForm((s) => !s);
  }

  async function handleSubmit() {
    if (!body.trim()) return;
    setSubmitting(true);
    const err = await createPrayerWallPost({
      postType: "request",
      nationCode: nationCode.trim() ? nationCode.trim().slice(0, 2).toUpperCase() : null,
      body: body.trim(),
      isAnonymous,
      visibility,
      answeredFromPostId: null,
    });
    setSubmitting(false);
    if (!err) {
      setBody("");
      setNationCode("");
      setShowForm(false);
      setSection(visibility === "peer_group" ? "peer_group" : "global");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await loadWall();
    }
  }

  return (
    <KeyboardAvoidingView style={[styles.container, { paddingTop: topPad }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[{ flex: 1 }, centeredMaxWidth(contentMaxWidth)]}>
      {topSlot}
      <ScrollView ref={tabScrollRef} contentContainerStyle={{ paddingBottom: insets.bottom + 100 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: 20 }]}>
          <View>
            <Text style={styles.headerTitle} accessibilityRole="header">{t("prayer.title")}</Text>
            <Text style={styles.headerSub}>{t("prayer.subtitle")}</Text>
          </View>
        </View>

        {/* Begin with Jesus — one quiet line, easy to find. */}
        <TouchableOpacity accessibilityRole="button" style={styles.beginRow} activeOpacity={0.85} onPress={() => router.push("/prayer/sinners-prayer" as any)}
          accessibilityLabel="Begin with Jesus. A prayer of commitment and surrender">
          <Ionicons name="sparkles" size={16} color={colors.upperRoomAmber} />
          <Text style={styles.beginText}><Text style={styles.beginTitle}>Begin with Jesus</Text> · a prayer of commitment and surrender</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.upperRoomMuted} />
        </TouchableOpacity>

        {/* Pray the Word — Scripture-centred prayer. */}
        <View style={styles.sectionBlock}>
          <TouchableOpacity accessibilityRole="button" style={styles.ptwHero} onPress={() => router.push("/prayer/pray-the-word" as any)} activeOpacity={0.9}
            accessibilityLabel="Pray the Word. Turn Scripture into prayer">
            <Ionicons name="book" size={22} color={colors.upperRoomAmber} />
            <View style={{ flex: 1 }}>
              <Text style={styles.ptwHeroTitle}>Pray the Word</Text>
              <Text style={styles.ptwHeroSub}>Turn Scripture into prayer</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.upperRoomAmber} />
          </TouchableOpacity>
          <View style={styles.cardRow}>
            <TouchableOpacity accessibilityRole="button" style={styles.actionCard} onPress={() => router.push("/prayer/discover" as any)}>
              <Ionicons name="compass-outline" size={20} color={colors.upperRoomAmber} />
              <Text style={styles.actionTitle}>What Are You Carrying?</Text>
              <Text style={styles.actionSub}>Find Scripture for today</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={styles.actionCard} onPress={() => router.push("/prayer/paths" as any)}>
              <Ionicons name="trail-sign-outline" size={20} color={colors.upperRoomAmber} />
              <Text style={styles.actionTitle}>Prayer Paths</Text>
              <Text style={styles.actionSub}>Guided Scripture journeys</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.cardRow}>
            <TouchableOpacity accessibilityRole="button" style={styles.actionCard} onPress={() => router.push("/prayer/journal" as any)}>
              <Ionicons name="create-outline" size={20} color={colors.upperRoomAmber} />
              <Text style={styles.actionTitle}>My Prayers</Text>
              <Text style={styles.actionSub}>Your journal & confessions</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={styles.actionCard} onPress={() => router.push("/prayer/testimony/feed" as any)}>
              <Ionicons name="sparkles-outline" size={20} color={colors.upperRoomAmber} />
              <Text style={styles.actionTitle}>Testimony Wall</Text>
              <Text style={styles.actionSub}>Share what God has done</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Prayer Wall */}
        <View style={styles.sectionBlock}>
          <View style={styles.communityHeaderRow}>
            <Text style={styles.sectionHeading} accessibilityRole="header">Prayer Wall</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={showForm ? "Close the form" : "Ask for prayer"} hitSlop={10} style={styles.addBtn} onPress={openNewPost}>
              <Ionicons name={showForm ? "close" : "add"} size={20} color={colors.upperRoomCream} />
            </TouchableOpacity>
          </View>

          <View style={styles.segmentRow} accessibilityRole="tablist">
            {([["global", t("prayer.global"), "earth"], ["peer_group", t("prayer.myPeerGroup"), "people"]] as const).map(([key, label, icon]) => (
              <TouchableOpacity key={key} accessibilityRole="tab" accessibilityState={{ selected: section === key }} style={[styles.segmentBtn, section === key && styles.segmentBtnActive]} onPress={() => setSection(key)}>
                <Ionicons name={icon} size={13} color={section === key ? colors.upperRoomAmber : colors.upperRoomMuted} />
                <Text style={[styles.segmentText, section === key && styles.segmentTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {showForm && (
            <View style={styles.form}>
              <Text style={styles.formTitle}>{t("prayer.prayerRequest")}</Text>
              <TextInput
                style={styles.formInput}
                value={body}
                onChangeText={setBody}
                placeholder={t("prayer.sharePrayerPlaceholder")}
                placeholderTextColor={colors.upperRoomMuted}
                accessibilityLabel={t("prayer.prayerRequest")}
                multiline
                numberOfLines={3}
              />
              <TextInput
                style={[styles.formInput, { marginTop: 8 }]}
                value={nationCode}
                onChangeText={setNationCode}
                placeholder={t("prayer.nationCodePlaceholder")}
                placeholderTextColor={colors.upperRoomMuted}
                accessibilityLabel={t("prayer.nationCodePlaceholder")}
                autoCapitalize="characters"
                maxLength={2}
              />

              <View style={styles.visibilityRow}>
                <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: visibility === "global" }}
                  style={[styles.visBtn, visibility === "global" && styles.visBtnActive]}
                  onPress={() => setVisibility("global")}
                >
                  <Ionicons name="earth" size={14} color={visibility === "global" ? colors.upperRoomAmber : colors.upperRoomMuted} />
                  <Text style={[styles.visBtnText, visibility === "global" && styles.visBtnTextActive]}>{t("prayer.global")}</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: visibility === "peer_group" }}
                  style={[styles.visBtn, visibility === "peer_group" && styles.visBtnActive]}
                  onPress={() => setVisibility("peer_group")}
                >
                  <Ionicons name="people" size={14} color={visibility === "peer_group" ? colors.upperRoomAmber : colors.upperRoomMuted} />
                  <Text style={[styles.visBtnText, visibility === "peer_group" && styles.visBtnTextActive]}>{t("prayer.myPeerGroup")}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.anonRow}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                  <Ionicons name="eye-off-outline" size={16} color={colors.upperRoomAmber} />
                  <Text style={styles.anonLabel}>{t("prayer.postAnonymously")}</Text>
                </View>
                <Switch
                  value={isAnonymous}
                  onValueChange={setIsAnonymous}
                  trackColor={{ false: colors.upperRoomBorder, true: colors.upperRoomAmber }}
                  thumbColor={colors.upperRoomCream}
                  accessibilityLabel={t("prayer.postAnonymously")}
                />
              </View>

              <AppButton label={t("prayer.submitRequest")} onPress={handleSubmit} disabled={submitting || !body.trim()} loading={submitting} style={{ marginTop: 12 }} />
            </View>
          )}

          {wallLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.upperRoomAmber} />
            </View>
          ) : visiblePosts.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="radio-outline" size={40} color={colors.upperRoomBorder} />
              <Text style={styles.emptyText}>
                {section === "peer_group" ? t("prayer.noPrivatePosts") : t("prayer.noPostsYet")}
              </Text>
              {!showForm ? <AppButton label="Ask for prayer" onPress={openNewPost} variant="secondary" size="sm" icon="add" /> : null}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {visiblePosts.map((item) => (
                <PostCard key={item.id} item={item} onReact={handleReact} onReport={handleReport} />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: c.upperRoomBg },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: c.upperRoomBorder,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  headerTitle: { fontSize: 20, fontWeight: "700", color: c.upperRoomCream, fontFamily: "Inter_700Bold" },
  headerSub: { fontSize: 12, color: c.upperRoomMuted, marginTop: 2, fontFamily: "Inter_400Regular" },

  beginRow: {
    flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginTop: 16, minHeight: 44,
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
    backgroundColor: withAlpha(c.upperRoomAmber, 0.08), borderWidth: 1, borderColor: withAlpha(c.upperRoomAmber, 0.25),
  },
  beginText: { flex: 1, fontSize: 12.5, color: c.upperRoomMuted, fontFamily: "Inter_400Regular" },
  beginTitle: { color: c.upperRoomCream, fontFamily: "Inter_700Bold" },

  sectionBlock: { paddingHorizontal: 16, marginTop: 22 },
  sectionHeading: { fontSize: 13, fontWeight: "700", color: c.upperRoomMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },

  ptwHero: {
    flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: withAlpha(c.upperRoomAmber, 0.10),
    borderWidth: 1, borderColor: withAlpha(c.upperRoomAmber, 0.35), borderRadius: 16, padding: 16,
  },
  ptwHeroTitle: { fontSize: 16, color: c.upperRoomCream, fontFamily: "Inter_700Bold" },
  ptwHeroSub: { fontSize: 12, color: c.upperRoomMuted, fontFamily: "Inter_400Regular", marginTop: 2 },
  cardRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  actionCard: {
    flex: 1, backgroundColor: c.upperRoomCard, borderWidth: 1, borderColor: c.upperRoomBorder,
    borderRadius: 14, padding: 14, gap: 6, alignItems: "flex-start",
  },
  actionTitle: { fontSize: 13, color: c.upperRoomCream, fontFamily: "Inter_700Bold" },
  actionSub: { fontSize: 11, color: c.upperRoomMuted, fontFamily: "Inter_400Regular" },

  communityHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  addBtn: {
    width: 38, height: 38, borderRadius: 10,
    backgroundColor: withAlpha(c.upperRoomAmber, 0.15),
    borderWidth: 1, borderColor: c.upperRoomBorder,
    alignItems: "center", justifyContent: "center",
  },
  segmentRow: {
    flexDirection: "row", marginBottom: 12,
    backgroundColor: c.upperRoomCard, borderRadius: 12,
    borderWidth: 1, borderColor: c.upperRoomBorder, padding: 4,
  },
  segmentBtn: { flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 8, borderRadius: 9, alignItems: "center" },
  segmentBtnActive: { backgroundColor: withAlpha(c.upperRoomAmber, 0.18) },
  segmentText: { fontSize: 13, fontWeight: "600", color: c.upperRoomMuted, fontFamily: "Inter_600SemiBold" },
  segmentTextActive: { color: c.upperRoomAmber },
  form: {
    marginBottom: 16,
    padding: 14,
    backgroundColor: c.upperRoomCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.upperRoomBorder,
  },
  formTitle: { fontSize: 14, color: c.upperRoomCream, fontFamily: "Inter_700Bold", marginBottom: 10 },
  formInput: {
    backgroundColor: c.upperRoomCard,
    borderWidth: 1, borderColor: c.upperRoomBorder,
    borderRadius: 10, padding: 12,
    color: c.upperRoomCream, fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  visibilityRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  visBtn: {
    flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center",
    paddingVertical: 8, borderRadius: 8,
    backgroundColor: c.upperRoomCard, borderWidth: 1, borderColor: c.upperRoomBorder,
  },
  visBtnActive: { backgroundColor: withAlpha(c.upperRoomAmber, 0.15), borderColor: c.upperRoomAmber },
  visBtnText: { fontSize: 12, color: c.upperRoomMuted, fontFamily: "Inter_500Medium" },
  visBtnTextActive: { color: c.upperRoomAmber, fontWeight: "600" },
  anonRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    marginTop: 12, padding: 10, borderRadius: 10,
    backgroundColor: withAlpha(c.upperRoomAmber, 0.08), borderWidth: 1, borderColor: withAlpha(c.upperRoomAmber, 0.25),
  },
  anonLabel: { fontSize: 12, color: c.upperRoomCream, fontFamily: "Inter_500Medium", flex: 1 },
  loading: { alignItems: "center", justifyContent: "center", paddingVertical: 40 },
  empty: { alignItems: "center", paddingTop: 30, paddingBottom: 20, gap: 12 },
  emptyText: { color: c.upperRoomMuted, fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center" },
  prayerCard: {
    backgroundColor: c.upperRoomCard,
    borderRadius: 14, borderWidth: 1, borderColor: c.upperRoomBorder,
    padding: 14,
  },
  testimonyCard: { borderColor: withAlpha(c.upperRoomAmber, 0.4) },
  prayerHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  reportBtn: { padding: 2 },
  prayerAvatar: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: withAlpha(c.upperRoomAmber, 0.15),
    borderWidth: 1, borderColor: c.upperRoomBorder,
    alignItems: "center", justifyContent: "center",
  },
  prayerAvatarText: { fontSize: 14, fontWeight: "700", color: c.upperRoomAmber, fontFamily: "Inter_700Bold" },
  prayerName: { fontSize: 13, fontWeight: "600", color: c.upperRoomCream, fontFamily: "Inter_600SemiBold" },
  flag: { fontSize: 13 },
  prayerMeta: { fontSize: 11, color: c.upperRoomMuted, fontFamily: "Inter_400Regular", marginTop: 1 },
  prayerText: { fontSize: 14, color: c.upperRoomCream, lineHeight: 22, fontFamily: "Inter_400Regular", marginBottom: 12, opacity: 0.9 },
  actionsRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  reactBtn: {
    flexDirection: "row", gap: 6, alignItems: "center",
    backgroundColor: c.upperRoomCard,
    borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6,
    borderWidth: 1, borderColor: c.upperRoomBorder,
  },
  reactBtnActive: { backgroundColor: withAlpha(c.upperRoomAmber, 0.12), borderColor: withAlpha(c.upperRoomAmber, 0.3) },
  reactBtnText: { fontSize: 12, color: c.upperRoomMuted, fontFamily: "Inter_500Medium" },
  reactBtnTextActive: { color: c.upperRoomAmber },
  commentsPanel: { marginTop: 12, borderTopWidth: 1, borderTopColor: c.upperRoomBorder, paddingTop: 10, gap: 8 },
  commentEmpty: { fontSize: 12, color: c.upperRoomMuted, fontFamily: "Inter_400Regular" },
  commentRow: { gap: 2 },
  commentName: { fontSize: 11, fontWeight: "600", color: c.upperRoomAmber, fontFamily: "Inter_600SemiBold" },
  commentBody: { fontSize: 13, color: c.upperRoomCream, fontFamily: "Inter_400Regular" },
  commentInputRow: { flexDirection: "row", gap: 8, alignItems: "center", marginTop: 4 },
  commentInput: {
    flex: 1, backgroundColor: c.upperRoomCard, borderWidth: 1, borderColor: c.upperRoomBorder,
    borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: c.upperRoomCream, fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  commentSendBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  });
}
