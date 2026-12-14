import React, { useEffect, useState, useSyncExternalStore } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, AccessibilityInfo, useWindowDimensions, type NativeSyntheticEvent, type NativeScrollEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { InlineVideo, FitImage } from "@/components/missions/PostMedia";
import type { AnnouncementMediaItem } from "@/contexts/data/types";

// Church Announcements media (owner brief 2026-12-14; docs/content-review/plan.md). Reuses the Missions playback
// pieces (InlineVideo, FitImage) — only the playback, never Missions storage or posts.
//   • Several photos / videos swipe as a carousel; photos fit without cropping (a blurred copy fills the frame).
//   • A video plays when its announcement is the one on screen (`active`), MUTED by default, once (Replay at the end);
//     only one plays at a time; it pauses when scrolled away. Sound, play/pause, replay and full screen are buttons.
//   • Reduce Motion on (or autoplay blocked): nothing starts by itself — a clear play button is shown.

// One sound setting for announcements, starting muted (never forced on).
let muted = true;
const subs = new Set<() => void>();
const setMuted = (v: boolean) => { muted = v; subs.forEach((f) => f()); };
function useAnnouncementMuted() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => muted, () => muted);
}
function useReduceMotion() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (live) setOn(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setOn);
    return () => { live = false; sub.remove(); };
  }, []);
  return on;
}

const OVER = "#FFFFFF";
const SCRIM = "rgba(0,0,0,0.5)";

/** Frame height for a gallery: from the first item's shape, kept between wide (16:9) and portrait (4:5). */
function frameHeight(width: number, first?: AnnouncementMediaItem) {
  const r = first?.width && first?.height ? first.height / first.width : 0.8;
  return Math.round(width * Math.min(1.25, Math.max(0.5625, r)));
}

function VideoItem({ item, width, height, active, fullscreen, onOpen }: { item: AnnouncementMediaItem; width: number; height: number; active: boolean; fullscreen?: boolean; onOpen?: () => void }) {
  const isMuted = useAnnouncementMuted();
  const reduceMotion = useReduceMotion();
  const [userPaused, setUserPaused] = useState<boolean | null>(null); // null = not touched yet
  const [ended, setEnded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [restart, setRestart] = useState(0);
  useEffect(() => { if (!active) { setUserPaused(null); } }, [active]);
  // Autoplay only when allowed: not with Reduce Motion unless the person pressed play.
  const wantPlay = active && !ended && (userPaused === false || (userPaused === null && !reduceMotion));
  const toggle = () => {
    if (ended) { setEnded(false); setUserPaused(false); setRestart((n) => n + 1); return; }
    setUserPaused(playing ? true : false);
  };
  return (
    <View style={{ width, height, backgroundColor: "#000" }}>
      <InlineVideo url={item.url} active={wantPlay} muted={isMuted} loop={false} contentFit="contain" restartKey={restart}
        onEnd={() => { setEnded(true); setPlaying(false); }} onPlayingChange={setPlaying} />
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={toggle} accessibilityRole="button" accessibilityLabel={ended ? "Replay video" : playing ? "Pause video" : "Play video"} />
      {!playing ? (
        <View style={st.center} pointerEvents="none">
          <View style={st.bigBtn}><Ionicons name={ended ? "refresh" : "play"} size={34} color={OVER} /></View>
          {ended ? <Text style={st.endText}>Replay</Text> : null}
        </View>
      ) : null}
      <TouchableOpacity onPress={() => setMuted(!isMuted)} style={[st.corner, { right: 10, bottom: 10 }]} accessibilityRole="button" accessibilityLabel={isMuted ? "Turn sound on" : "Turn sound off"}>
        <Ionicons name={isMuted ? "volume-mute" : "volume-high"} size={17} color={OVER} />
      </TouchableOpacity>
      {!fullscreen && onOpen ? (
        <TouchableOpacity onPress={onOpen} style={[st.corner, { right: 10, top: 10 }]} accessibilityRole="button" accessibilityLabel="Open full screen">
          <Ionicons name="expand" size={17} color={OVER} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function Pager({ media, width, height, active, fullscreen, onOpen, startIndex = 0 }: {
  media: AnnouncementMediaItem[]; width: number; height: number; active: boolean; fullscreen?: boolean; onOpen?: (i: number) => void; startIndex?: number;
}) {
  const [page, setPage] = useState(startIndex);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)));
  return (
    <View>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll} style={{ width, height }}
        contentOffset={{ x: startIndex * width, y: 0 }} accessibilityLabel={`${media.length} ${media.length === 1 ? "item" : "photos and videos"}`}>
        {media.map((m, i) => (
          <View key={m.url + i} style={{ width, height }}>
            {m.type === "video"
              ? <VideoItem item={m} width={width} height={height} active={active && i === page} fullscreen={fullscreen} onOpen={onOpen ? () => onOpen(i) : undefined} />
              : (
                <TouchableOpacity activeOpacity={0.95} disabled={!onOpen} onPress={() => onOpen?.(i)} accessibilityRole="imagebutton" accessibilityLabel="Open photo">
                  <FitImage url={m.url} mediaW={m.width ?? null} mediaH={m.height ?? null} width={width} height={height} />
                </TouchableOpacity>
              )}
          </View>
        ))}
      </ScrollView>
      {media.length > 1 ? (
        <View style={[st.dots, fullscreen && { bottom: 24 }]} pointerEvents="none">
          {media.map((m, i) => <View key={i} style={[st.dot, i === page && st.dotOn]} />)}
        </View>
      ) : null}
      {media.length > 1 ? <Text style={st.counter}>{page + 1}/{media.length}</Text> : null}
    </View>
  );
}

/** An announcement's photos and videos, sized to `width`. `active` = this announcement is the one on screen. */
export function AnnouncementGallery({ media, width, active }: { media: AnnouncementMediaItem[]; width: number; active: boolean }) {
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const [viewer, setViewer] = useState<number | null>(null);
  if (!media.length || width <= 0) return null;
  const h = frameHeight(width, media[0]);
  return (
    <View style={st.wrap}>
      <Pager media={media} width={width} height={h} active={active && viewer === null} onOpen={setViewer} />
      <Modal visible={viewer !== null} animationType="fade" onRequestClose={() => setViewer(null)} supportedOrientations={["portrait", "landscape"]}>
        <View style={{ flex: 1, backgroundColor: "#000", justifyContent: "center" }}>
          {viewer !== null ? <Pager media={media} width={W} height={H} active fullscreen startIndex={viewer} /> : null}
          <TouchableOpacity onPress={() => setViewer(null)} style={[st.close, { top: insets.top + 10 }]} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={24} color={OVER} />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { marginTop: 10, borderRadius: 12, overflow: "hidden", backgroundColor: "#000" },
  center: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 6 },
  bigBtn: { width: 66, height: 66, borderRadius: 33, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  endText: { color: OVER, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  corner: { position: "absolute", width: 36, height: 36, borderRadius: 18, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  dots: { position: "absolute", bottom: 10, alignSelf: "center", flexDirection: "row", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.5)" },
  dotOn: { backgroundColor: OVER },
  counter: { position: "absolute", top: 10, left: 10, color: OVER, fontSize: 12, fontFamily: "Inter_700Bold", backgroundColor: SCRIM, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" },
  close: { position: "absolute", left: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
});
