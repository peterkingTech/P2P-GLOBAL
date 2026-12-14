import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, useWindowDimensions, type ViewToken } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEventListener } from "expo";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { getMissionStories, getMissionMediaSignedUrl, getSavedMissionStories } from "@/lib/missionsApi";
import { getFeed, getCounts, like, savePost } from "@/lib/missionsNetApi";
import { saveMissionStory, unsaveMissionStory } from "@/lib/missionsApi";
import { categoryForFocus, categoryLabel } from "@/lib/missionCategories";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";
import CommentsSheet from "@/components/missions/CommentsSheet";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import { feedItemKey, type FeedItem } from "@/components/missions/MissionCard";

// Mission Reels: full-screen vertical video, one at a time. Member Reels (posts) and video mission stories together,
// newest first. Only the visible video plays; tap to pause; mute; a Reel's trim (start/end) is respected. Side bar:
// like, comment (opens everyone's comments), share (in P2P / outside), save. Over video the controls are always light
// on a dark scrim, in every theme, because the picture behind them varies.

const OVER = "#FFFFFF";
const SCRIM = "rgba(0,0,0,0.45)";
type Reel = FeedItem & { videoPath?: string; videoUrl?: string | null; trimStart?: number | null; trimEnd?: number | null; title: string; who: string; caption: string | null; category: string | null; place: string | null };

function ReelView({ reel, active, height, muted, onToggleMute, onLike, onComments, onShare, onSave }: {
  reel: Reel; active: boolean; height: number; muted: boolean; onToggleMute: () => void; onLike: () => void; onComments: () => void; onShare: () => void; onSave: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(reel.videoUrl ?? null);
  const [paused, setPaused] = useState(false);
  useEffect(() => { if (active && !url && reel.videoPath) getMissionMediaSignedUrl(reel.videoPath).then(setUrl).catch(() => {}); }, [active, url, reel.videoPath]);
  const player = useVideoPlayer(url ? { uri: url } : null, (p) => { p.loop = true; p.timeUpdateEventInterval = 0.25; });
  useEffect(() => { player.muted = muted; }, [player, muted]);
  useEffect(() => {
    if (!url) return;
    if (active && !paused) { if (reel.trimStart && player.currentTime < reel.trimStart) player.currentTime = reel.trimStart; player.play(); } else player.pause();
  }, [active, paused, url, player]);
  useEffect(() => { if (!active) setPaused(false); }, [active]);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    if (reel.trimEnd && currentTime >= reel.trimEnd) player.currentTime = reel.trimStart ?? 0;
  });

  return (
    <View style={[styles.reel, { height }]}>
      {url ? <VideoView player={player} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} contentFit="cover" nativeControls={false} /> : <ActivityIndicator color={OVER} />}
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setPaused((v) => !v)} accessibilityRole="button" accessibilityLabel={paused ? t("missions.v2.play") : t("missions.v2.pause")} />
      {paused ? <View style={styles.pausedIcon} pointerEvents="none"><Ionicons name="play" size={44} color={OVER} /></View> : null}
      <View style={styles.side}>
        <TouchableOpacity onPress={onLike} style={styles.sideBtn} accessibilityRole="button" accessibilityState={{ selected: reel.iLike }} accessibilityLabel={reel.iLike ? "Unlike" : "Like"}>
          <Ionicons name={reel.iLike ? "heart" : "heart-outline"} size={28} color={OVER} />
        </TouchableOpacity>
        {reel.likeCount ? <Text style={styles.count}>{reel.likeCount}</Text> : null}
        <TouchableOpacity onPress={onComments} style={styles.sideBtn} accessibilityRole="button" accessibilityLabel={`Comments (${reel.commentCount})`}>
          <Ionicons name="chatbubble-outline" size={26} color={OVER} />
        </TouchableOpacity>
        {reel.commentCount ? <Text style={styles.count}>{reel.commentCount}</Text> : null}
        <TouchableOpacity onPress={onShare} style={styles.sideBtn} accessibilityRole="button" accessibilityLabel={t("missions.v2.share")}>
          <Ionicons name="paper-plane-outline" size={25} color={OVER} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onSave} style={styles.sideBtn} accessibilityRole="button" accessibilityState={{ selected: reel.saved }} accessibilityLabel={reel.saved ? t("missions.v2.unsave") : t("missions.v2.save")}>
          <Ionicons name={reel.saved ? "bookmark" : "bookmark-outline"} size={25} color={OVER} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onToggleMute} style={styles.sideBtn} accessibilityRole="button" accessibilityLabel={muted ? t("missions.v2.unmute") : t("missions.v2.mute")}>
          <Ionicons name={muted ? "volume-mute" : "volume-high"} size={24} color={OVER} />
        </TouchableOpacity>
      </View>
      <View style={styles.caption} pointerEvents="box-none">
        <Text style={styles.who} onPress={reel.type === "post" && reel.post.account ? () => router.push(`/missions/profile/${reel.post.account!.id}` as any) : undefined}>{reel.who}{reel.place ? ` · ${reel.place}` : ""}</Text>
        {reel.category ? <Text style={styles.cat}>{reel.category}</Text> : null}
        {reel.title ? <Text style={styles.title} numberOfLines={2}>{reel.title}</Text> : null}
        {reel.caption ? <Text style={styles.summary} numberOfLines={3}>{reel.caption}</Text> : null}
        <View style={styles.audioRow}><Ionicons name="musical-note" size={13} color={OVER} /><Text style={styles.audio} numberOfLines={1}>{reel.type === "post" && reel.post.music?.status === "ready" ? [reel.post.music.title, reel.post.music.artist].filter(Boolean).join(" · ") : t("missions.v2.originalAudio")}</Text></View>
      </View>
    </View>
  );
}

export default function MissionReelsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const { start } = useLocalSearchParams<{ start?: string }>();
  const [reels, setReels] = useState<Reel[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(false);
  const [comments, setComments] = useState<{ kind: "stories" | "posts"; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);
  const listRef = useRef<FlatList<Reel>>(null);

  useEffect(() => {
    (async () => {
      try {
        const [{ stories }, sv, feed] = await Promise.all([getMissionStories({ limit: 50 }), getSavedMissionStories().catch(() => []), getFeed("forYou").catch(() => ({ posts: [] }))]);
        const savedIds = new Set(sv.map((x) => x.story?.id).filter(Boolean) as string[]);
        const vids = stories.filter((s) => s.mediaType === "video" && s.mediaPath);
        const counts = vids.length ? await getCounts(vids.map((v) => v.id), []).catch(() => null) : null;
        const fromStories: Reel[] = vids.map((st) => ({
          type: "story", story: st, likeCount: counts?.stories?.[st.id]?.likeCount ?? 0, iLike: !!counts?.stories?.[st.id]?.iLike, commentCount: counts?.stories?.[st.id]?.commentCount ?? 0, saved: savedIds.has(st.id),
          videoPath: st.mediaPath!, title: st.title, who: st.authorName || t("missions.v2.p2pMissions"), caption: st.summary, category: categoryForFocus(st.missionFocus?.[0])?.label ?? null, place: st.missionField?.country ?? null,
        }));
        const fromPosts: Reel[] = feed.posts.filter((p) => p.kind === "reel" && p.media[0]?.type === "video").map((p) => ({
          type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved,
          videoUrl: p.media[0].url, trimStart: p.media[0].trimStart ?? null, trimEnd: p.media[0].trimEnd ?? null,
          title: "", who: p.account?.name ?? "P2P Missions", caption: p.caption, category: categoryLabel(p.category), place: p.placeLabel ?? p.countryCode,
        }));
        const all = [...fromPosts, ...fromStories].sort((a, b) => ((b.type === "post" ? b.post.publishedAt : b.story.publishedAt) ?? "").localeCompare((a.type === "post" ? a.post.publishedAt : a.story.publishedAt) ?? ""));
        const i = Math.max(0, all.findIndex((r) => feedItemKey(r) === start));
        setReels(all); setActive(i);
        if (i > 0) setTimeout(() => listRef.current?.scrollToIndex({ index: i, animated: false }), 0);
      } finally { setLoading(false); }
    })();
  }, [start]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setActive(first.index);
  }).current;
  const patch = useCallback((key: string, f: (r: Reel) => Reel) => setReels((l) => l.map((r) => (feedItemKey(r) === key ? f(r) : r))), []);
  async function toggleLike(r: Reel) {
    const on = !r.iLike; const key = feedItemKey(r);
    patch(key, (x) => ({ ...x, iLike: on, likeCount: x.likeCount + (on ? 1 : -1) }));
    try { await like(r.type === "post" ? "posts" : "stories", r.type === "post" ? r.post.id : r.story.id, on); } catch { patch(key, () => r); }
  }
  async function toggleSave(r: Reel) {
    const on = !r.saved; const key = feedItemKey(r);
    patch(key, (x) => ({ ...x, saved: on }));
    try { if (r.type === "post") await savePost(r.post.id, on); else if (on) await saveMissionStory(r.story.id); else await unsaveMissionStory(r.story.id); }
    catch { patch(key, () => r); }
  }

  return (
    <View style={styles.screen}>
      {loading ? <ActivityIndicator color={OVER} style={{ marginTop: height / 2 }} /> : reels.length === 0 ? (
        <View style={styles.empty}><Text style={styles.summary}>{t("missions.v2.noReels")}</Text></View>
      ) : (
        <FlatList
          ref={listRef} data={reels} keyExtractor={(r) => feedItemKey(r)} pagingEnabled showsVerticalScrollIndicator={false} decelerationRate="fast" snapToInterval={height}
          getItemLayout={(_, index) => ({ length: height, offset: height * index, index })} onViewableItemsChanged={onViewable} viewabilityConfig={{ itemVisiblePercentThreshold: 80 }} windowSize={3}
          renderItem={({ item, index }) => (
            <ReelView reel={item} active={index === active} height={height} muted={muted} onToggleMute={() => setMuted((m) => !m)}
              onLike={() => toggleLike(item)} onComments={() => setComments({ kind: item.type === "post" ? "posts" : "stories", id: item.type === "post" ? item.post.id : item.story.id })}
              onShare={() => setSharing(item)} onSave={() => toggleSave(item)} />
          )}
        />
      )}
      <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace(MISSIONS_ROUTE as any))} style={[styles.back, { top: insets.top + 8 }]} accessibilityRole="button" accessibilityLabel={t("missions.v2.back")}>
        <Ionicons name="arrow-back" size={24} color={OVER} />
      </TouchableOpacity>
      <CommentsSheet target={comments} onClose={() => setComments(null)} onCountChange={(k, id, n) => patch(`${k === "posts" ? "p" : "s"}:${id}`, (x) => ({ ...x, commentCount: n }))} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000" },
  reel: { width: "100%", alignItems: "center", justifyContent: "center", backgroundColor: "#000000" },
  pausedIcon: { position: "absolute", width: 84, height: 84, borderRadius: 42, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  side: { position: "absolute", right: 10, bottom: 120, gap: 6, alignItems: "center" },
  sideBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center", marginTop: 6 },
  count: { color: OVER, fontSize: 12.5, fontFamily: "Inter_700Bold" },
  caption: { position: "absolute", left: 0, right: 72, bottom: 0, padding: 16, paddingBottom: 36, gap: 4, backgroundColor: SCRIM },
  who: { color: OVER, fontSize: 14, fontFamily: "Inter_700Bold" },
  cat: { color: OVER, fontSize: 11.5, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6, opacity: 0.9 },
  title: { color: OVER, fontSize: 17, lineHeight: 22, fontFamily: "Inter_700Bold" },
  summary: { color: OVER, fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  audioRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  audio: { color: OVER, fontSize: 12.5, fontFamily: "Inter_500Medium" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  back: { position: "absolute", left: 12, width: 44, height: 44, borderRadius: 22, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
});
