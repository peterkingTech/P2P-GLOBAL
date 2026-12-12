import { withAlpha } from "@/lib/colorUtils";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, TextInput } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import {
  getMissionStory, saveMissionStory, unsaveMissionStory, getSavedMissionStories,
  MISSION_FOCUS_LABELS, type MissionStoryDetail, getMissionMediaSignedUrl } from "@/lib/missionsApi";
import { getScriptureReference, type ScriptureReference } from "@/lib/prayerTopicsApi";
import VideoPlayer from "@/components/media/VideoPlayer";
import SignedPhotoView from "@/components/SignedPhotoView";
import { openScripture } from "@/lib/openScripture";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
import { timeAgo } from "@/lib/timeFormat";
import ShareStorySheet from "@/components/kingdom-stories/ShareStorySheet";
import {
  getStorySocial, likeStory, commentOnStory, deleteMissionComment, likeMissionComment, missionShareMessage,
  type MissionStorySocial,
} from "@/lib/missionsSocialApi";


// Missions story page. Owner 2026-12-12: the only actions are LIKE, COMMENT (each comment can be liked) and SHARE
// (inside P2P to a chat, or outside with the phone's share sheet). Pray / Pray With Me / Kingdom School buttons and
// the Prayer Points list were removed from this page — nothing was deleted (prayer points stay in the database).
// Likes and comments need migration 274; until then the page offers Share and says comments open with the update.
export default function MissionStoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors: c } = useTheme();
  const styles = makeStyles(c);
  const { id } = useLocalSearchParams<{ id: string }>();

  const [loading, setLoading] = useState(true);
  const [story, setStory] = useState<MissionStoryDetail | null>(null);
  const [scripture, setScripture] = useState<ScriptureReference | null>(null);
  const [saved, setSaved] = useState(false);
  const [social, setSocial] = useState<MissionStorySocial>({ enabled: false, likeCount: 0, iLike: false, comments: [] });
  const [comment, setComment] = useState("");
  const [posting, setPosting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const loadSocial = async (storyId: string) => setSocial(await getStorySocial(storyId));

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const s = await getMissionStory(id);
        setStory(s);
        if (s.scriptureReferenceId) {
          getScriptureReference(s.scriptureReferenceId).then(setScripture).catch(() => {});
        }
        void loadSocial(id);
        const savedList = await getSavedMissionStories();
        setSaved(savedList.some((x) => x.story?.id === id));
      } catch (e: any) {
        showAlert("Couldn't open this story", e.message ?? "Please try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  async function handleSaveToggle() {
    if (!story) return;
    try {
      if (saved) { await unsaveMissionStory(story.id); setSaved(false); }
      else { await saveMissionStory(story.id); setSaved(true); }
    } catch (e: any) {
      showAlert("Couldn't update", e.message ?? "Please try again.");
    }
  }

  async function toggleLike() {
    if (!story || !social.enabled) return;
    const on = !social.iLike;
    setSocial((x) => ({ ...x, iLike: on, likeCount: x.likeCount + (on ? 1 : -1) }));
    try { await likeStory(story.id, on); } catch { void loadSocial(story.id); }
  }

  async function toggleCommentLike(id: string, on: boolean) {
    if (!story) return;
    setSocial((x) => ({ ...x, comments: x.comments.map((c) => (c.id === id ? { ...c, iLike: on, likeCount: c.likeCount + (on ? 1 : -1) } : c)) }));
    try { await likeMissionComment(id, on); } catch { void loadSocial(story.id); }
  }

  async function sendComment() {
    if (!story || !comment.trim() || posting) return;
    setPosting(true);
    try { await commentOnStory(story.id, comment.trim()); setComment(""); await loadSocial(story.id); }
    catch (e: any) { showAlert("Couldn't post your comment", e.message ?? "Please try again."); }
    finally { setPosting(false); }
  }

  async function removeComment(id: string) {
    if (!story) return;
    try { await deleteMissionComment(id); await loadSocial(story.id); } catch (e: any) { showAlert("Couldn't delete", e.message ?? "Please try again."); }
  }

  if (loading) return <View style={[styles.screen, styles.centerFill]}><ActivityIndicator color={c.accentGreen} /></View>;
  if (!story) return <View style={[styles.screen, styles.centerFill]}><Text style={styles.emptyText}>This story isn't available.</Text></View>;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity hitSlop={10} onPress={() => router.back()} accessibilityLabel="Back" accessibilityRole="button">
          <Ionicons name="arrow-back" size={22} color={c.textDark} />
        </TouchableOpacity>
        <Text style={styles.headerType}>{story.storyType.replace("_", " ").toUpperCase()}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={saved ? "Remove from saved" : "Save"} accessibilityState={{ selected: !!saved }} hitSlop={10} onPress={handleSaveToggle}>
          <Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={20} color={c.accentGreen} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.title}>{story.title}</Text>
        <View style={styles.metaRow}>
          {!!story.missionField && (
            <TouchableOpacity accessibilityRole="button" onPress={() => router.push(`/missions/field/${story.missionField!.slug}` as any)}>
              <Text style={styles.fieldLink}>{story.missionField.title}, {story.missionField.country}</Text>
            </TouchableOpacity>
          )}
        </View>
        {story.missionFocus.length > 0 && (
          <View style={styles.focusRow}>
            {story.missionFocus.map((f) => <View key={f} style={styles.focusTag}><Text style={styles.focusTagText}>{MISSION_FOCUS_LABELS[f]}</Text></View>)}
          </View>
        )}
        {!!story.authorName && <Text style={styles.authorText}>Shared by {story.authorName}</Text>}

        {story.mediaType === "video" && story.mediaPath && (
          <View style={{ marginTop: 14 }}><VideoPlayer mediaPath={story.mediaPath} resolveUrl={getMissionMediaSignedUrl} durationSeconds={story.mediaDurationSeconds} /></View>
        )}
        {story.mediaType === "photo" && story.mediaPath && (
          <View style={{ marginTop: 14 }}><SignedPhotoView bucket="mission-media" path={story.mediaPath} /></View>
        )}

        <Text style={styles.body}>{story.body}</Text>

        {scripture && (
          <TouchableOpacity accessibilityRole="button" style={styles.scriptureRow} onPress={() => openScripture(scripture.referenceDisplay)}>
            <Ionicons name="book" size={14} color={c.accentGreen} />
            <Text style={styles.scriptureText}>{scripture.referenceDisplay}</Text>
            <Ionicons name="open-outline" size={13} color={c.accentGreen} />
          </TouchableOpacity>
        )}

        <View style={styles.actionsRow}>
          {social.enabled ? (
            <TouchableOpacity style={styles.action} onPress={toggleLike} accessibilityRole="button" accessibilityState={{ selected: social.iLike }}
              accessibilityLabel={social.iLike ? `Unlike. ${social.likeCount} likes` : `Like. ${social.likeCount} likes`}>
              <Ionicons name={social.iLike ? "heart" : "heart-outline"} size={22} color={social.iLike ? c.accentGreen : c.textMid} />
              <Text style={styles.actionText}>{social.likeCount || ""} Like</Text>
            </TouchableOpacity>
          ) : null}
          <View style={styles.action} accessibilityLabel={`${social.comments.length} comments`}>
            <Ionicons name="chatbubble-outline" size={21} color={c.textMid} />
            <Text style={styles.actionText}>{social.comments.length || ""} Comment</Text>
          </View>
          <TouchableOpacity style={styles.action} onPress={() => setSharing(true)} accessibilityRole="button" accessibilityLabel="Share inside P2P or outside">
            <Ionicons name="share-social-outline" size={21} color={c.textMid} />
            <Text style={styles.actionText}>Share</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.commentsWrap}>
          <Text style={styles.sectionHeading}>Comments</Text>
          {!social.enabled ? (
            <Text style={styles.emptyText}>Likes and comments open with the next Missions update. You can share this story now.</Text>
          ) : (
            <>
              {social.comments.length === 0 ? <Text style={styles.emptyText}>No comments yet.</Text> : social.comments.map((cm) => (
                <View key={cm.id} style={styles.commentCard}>
                  <View style={styles.commentHead}>
                    <Text style={styles.commentWho}>{cm.isMine ? "You" : cm.authorName}<Text style={styles.commentTime}> · {timeAgo(cm.createdAt, "ago")}</Text></Text>
                    {cm.isMine ? (
                      <TouchableOpacity hitSlop={10} onPress={() => removeComment(cm.id)} accessibilityRole="button" accessibilityLabel="Delete your comment">
                        <Ionicons name="trash-outline" size={15} color={c.textMuted} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={styles.commentBody}>{cm.body}</Text>
                  <TouchableOpacity style={styles.commentLike} onPress={() => toggleCommentLike(cm.id, !cm.iLike)} hitSlop={6} accessibilityRole="button"
                    accessibilityState={{ selected: cm.iLike }} accessibilityLabel={`${cm.iLike ? "Unlike" : "Like"} comment. ${cm.likeCount} likes`}>
                    <Ionicons name={cm.iLike ? "heart" : "heart-outline"} size={15} color={cm.iLike ? c.accentGreen : c.textMuted} />
                    {cm.likeCount ? <Text style={styles.commentTime}>{cm.likeCount}</Text> : null}
                  </TouchableOpacity>
                </View>
              ))}
              <View style={styles.composer}>
                <TextInput style={styles.input} value={comment} onChangeText={setComment} placeholder="Write a comment" placeholderTextColor={c.textMuted}
                  maxLength={1000} multiline accessibilityLabel="Write a comment" />
                <AppButton label="Post" size="sm" onPress={sendComment} loading={posting} disabled={!comment.trim()} />
              </View>
            </>
          )}
        </View>

        {story.relatedStories.length > 0 && (
          <View style={{ marginTop: 24 }}>
            <Text style={styles.sectionHeading}>Related Stories</Text>
            {story.relatedStories.map((r) => (
              <TouchableOpacity accessibilityRole="button" key={r.id} style={styles.relatedCard} onPress={() => router.push(`/missions/story/${r.id}` as any)}>
                <Text style={styles.relatedTitle}>{r.title}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>
      <ShareStorySheet visible={sharing} onClose={() => setSharing(false)} story={{ id: story.id, title: story.title }}
        message={missionShareMessage(story)} heading="Share this mission story" note="Only the story's title, summary and link are shared." />
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    centerFill: { alignItems: "center", justifyContent: "center" },
    emptyText: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_400Regular" },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 10 },
    headerType: { fontSize: 12, color: c.accentText!, fontFamily: "Inter_700Bold" },
    title: { fontSize: 21, color: c.textDark, fontFamily: "Inter_700Bold", marginTop: 6 },
    metaRow: { marginTop: 4 },
    fieldLink: { fontSize: 13, color: c.accentText!, fontFamily: "Inter_600SemiBold" },
    focusRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
    focusTag: { backgroundColor: withAlpha(c.accentGreen, 0.08), borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
    focusTagText: { fontSize: 11, color: c.accentText!, fontFamily: "Inter_600SemiBold" },
    authorText: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 8 },
    body: { fontSize: 14, color: c.textMid, fontFamily: "Inter_400Regular", lineHeight: 21, marginTop: 16 },
    scriptureRow: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: withAlpha(c.accentGreen, 0.08), borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, marginTop: 14 },
    scriptureText: { fontSize: 13, color: c.accentText!, fontFamily: "Inter_600SemiBold" },
    prayerPointsWrap: { marginTop: 24, gap: 8 },
    sectionHeading: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 },
    prayerPointCard: { backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, borderRadius: 12, padding: 12, gap: 4 },
    prayerPointTitle: { fontSize: 13, color: c.textDark, fontFamily: "Inter_700Bold" },
    prayerPointDesc: { fontSize: 12, color: c.textMid, fontFamily: "Inter_400Regular", lineHeight: 17 },
    actionsRow: { flexDirection: "row", gap: 8, marginTop: 22, borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.borderBeige, paddingVertical: 6 },
    action: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44 },
    actionText: { fontSize: 13.5, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    commentsWrap: { marginTop: 20, gap: 10 },
    commentCard: { backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, borderRadius: 12, padding: 12, gap: 6 },
    commentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    commentWho: { flexShrink: 1, fontSize: 13, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    commentTime: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },
    commentBody: { fontSize: 14, color: c.textMid, fontFamily: "Inter_400Regular", lineHeight: 20 },
    commentLike: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: 28 },
    composer: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
    input: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, color: c.textDark, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14.5, fontFamily: "Inter_400Regular" },
    relatedCard: { backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, borderRadius: 10, padding: 12, marginBottom: 8 },
    relatedTitle: { fontSize: 13, color: c.textDark, fontFamily: "Inter_600SemiBold" },
  });
}
