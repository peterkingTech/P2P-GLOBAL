import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, useWindowDimensions, type ViewToken } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { getMissionStories, getMissionMediaSignedUrl, saveMissionStory, unsaveMissionStory, getSavedMissionStories, type MissionStory } from "@/lib/missionsApi";
import { categoryForFocus } from "@/lib/missionCategories";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";
import ShareStorySheet from "@/components/kingdom-stories/ShareStorySheet";
import { missionShareMessage } from "@/lib/missionsSocialApi";

// Mission Reels (brief 2026-12-12, part 2.3): full-screen vertical video, one at a time, smooth paging. Only the
// visible video plays; tap to pause/play; mute/unmute; caption, creator, category and field over the video; save.
// Videos are the published mission stories that have a video (private bucket, short-lived signed links — nothing is
// downloaded or cached). Music, trimming and member-made Reels arrive with the Missions network + Gospel music work.
// Over video the overlay is always light text on a dark scrim, in every theme, because the picture behind it varies.

const OVER = "#FFFFFF"; // text and icons on top of video (fixed on purpose — see note above)
const SCRIM = "rgba(0,0,0,0.45)";

function Reel({ story, active, height, muted, onToggleMute, saved, onToggleSave, onShare }: {
  story: MissionStory; active: boolean; height: number; muted: boolean; onToggleMute: () => void; saved: boolean; onToggleSave: () => void; onShare: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => { if (active && !url && story.mediaPath) getMissionMediaSignedUrl(story.mediaPath).then(setUrl).catch(() => {}); }, [active, url, story.mediaPath]);
  const player = useVideoPlayer(url ? { uri: url } : null, (p) => { p.loop = true; });
  useEffect(() => { player.muted = muted; }, [player, muted]);
  useEffect(() => {
    if (!url) return;
    if (active && !paused) player.play(); else player.pause();
  }, [active, paused, url, player]);
  useEffect(() => { if (!active) setPaused(false); }, [active]);
  const cat = categoryForFocus(story.missionFocus?.[0]);

  return (
    <View style={[styles.reel, { height }]}>
      {url ? <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} /> : <ActivityIndicator color={OVER} />}
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setPaused((v) => !v)}
        accessibilityRole="button" accessibilityLabel={paused ? t("missions.v2.play") : t("missions.v2.pause")} />
      {paused ? <View style={styles.pausedIcon} pointerEvents="none"><Ionicons name="play" size={44} color={OVER} /></View> : null}
      <View style={styles.side}>
        <TouchableOpacity onPress={onToggleMute} style={styles.sideBtn} accessibilityRole="button" accessibilityLabel={muted ? t("missions.v2.unmute") : t("missions.v2.mute")}>
          <Ionicons name={muted ? "volume-mute" : "volume-high"} size={26} color={OVER} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onToggleSave} style={styles.sideBtn} accessibilityRole="button" accessibilityState={{ selected: saved }} accessibilityLabel={saved ? t("missions.v2.unsave") : t("missions.v2.save")}>
          <Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={26} color={OVER} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.push(`/missions/story/${story.id}` as any)} style={styles.sideBtn} accessibilityRole="button" accessibilityLabel={t("missions.v2.comments")}>
          <Ionicons name="chatbubble-outline" size={25} color={OVER} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onShare} style={styles.sideBtn} accessibilityRole="button" accessibilityLabel={t("missions.v2.share")}>
          <Ionicons name="share-social-outline" size={25} color={OVER} />
        </TouchableOpacity>
      </View>
      <View style={styles.caption} pointerEvents="box-none">
        <Text style={styles.who}>{story.authorName || t("missions.v2.p2pMissions")}{story.missionField ? ` · ${story.missionField.country}` : ""}</Text>
        {cat ? <Text style={styles.cat}>{t(`missions.v2.cat.${cat.key}`, cat.label)}</Text> : null}
        <Text style={styles.title} numberOfLines={2}>{story.title}</Text>
        {story.summary ? <Text style={styles.summary} numberOfLines={3}>{story.summary}</Text> : null}
        <View style={styles.audioRow}>
          <Ionicons name="musical-note" size={13} color={OVER} />
          <Text style={styles.audio}>{t("missions.v2.originalAudio")}</Text>
        </View>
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
  const [reels, setReels] = useState<MissionStory[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(false);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [sharing, setSharing] = useState<MissionStory | null>(null);
  const listRef = useRef<FlatList<MissionStory>>(null);

  useEffect(() => {
    (async () => {
      try {
        const [{ stories }, sv] = await Promise.all([getMissionStories({ limit: 50 }), getSavedMissionStories().catch(() => [])]);
        const videos = stories.filter((s) => s.mediaType === "video" && s.mediaPath);
        const i = Math.max(0, videos.findIndex((v) => v.id === start));
        setReels(videos);
        setActive(i);
        setSaved(new Set(sv.map((x) => x.story?.id).filter((x): x is string => !!x)));
        if (i > 0) setTimeout(() => listRef.current?.scrollToIndex({ index: i, animated: false }), 0);
      } finally {
        setLoading(false);
      }
    })();
  }, [start]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setActive(first.index);
  }).current;

  const toggleSave = useCallback(async (id: string) => {
    const on = !saved.has(id);
    setSaved((prev) => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n; });
    try { if (on) await saveMissionStory(id); else await unsaveMissionStory(id); }
    catch { setSaved((prev) => { const n = new Set(prev); if (on) n.delete(id); else n.add(id); return n; }); }
  }, [saved]);

  return (
    <View style={styles.screen}>
      {loading ? <ActivityIndicator color={OVER} style={{ marginTop: height / 2 }} /> : reels.length === 0 ? (
        <View style={styles.empty}><Text style={styles.summary}>{t("missions.v2.noReels")}</Text></View>
      ) : (
        <FlatList
          ref={listRef}
          data={reels}
          keyExtractor={(r) => r.id}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={height}
          getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 80 }}
          windowSize={3}
          renderItem={({ item, index }) => (
            <Reel story={item} active={index === active} height={height} muted={muted} onToggleMute={() => setMuted((m) => !m)}
              saved={saved.has(item.id)} onToggleSave={() => toggleSave(item.id)} onShare={() => setSharing(item)} />
          )}
        />
      )}
      {sharing ? <ShareStorySheet visible onClose={() => setSharing(null)} story={{ id: sharing.id, title: sharing.title }}
        message={missionShareMessage(sharing)} heading={t("missions.v2.shareHeading")} note={t("missions.v2.shareNote")} /> : null}
      <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace(MISSIONS_ROUTE as any))} style={[styles.back, { top: insets.top + 8 }]}
        accessibilityRole="button" accessibilityLabel={t("missions.v2.back")}>
        <Ionicons name="arrow-back" size={24} color={OVER} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000" },
  reel: { width: "100%", alignItems: "center", justifyContent: "center", backgroundColor: "#000000" },
  pausedIcon: { position: "absolute", width: 84, height: 84, borderRadius: 42, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  side: { position: "absolute", right: 12, bottom: 140, gap: 18, alignItems: "center" },
  sideBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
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
