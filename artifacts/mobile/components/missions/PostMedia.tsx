import React, { useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, StyleSheet, ActivityIndicator, type StyleProp, type ViewStyle } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEventListener } from "expo";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { Ionicons } from "@expo/vector-icons";
import { getMissionMediaSignedUrl } from "@/lib/missionsApi";
import { toggleMissionsMuted, useMissionsMuted } from "@/lib/missionsPlayback";

// Autoplay pieces for Missions (owner 2026-12-14): a post plays while it is on screen and starts again when it ends,
// like Instagram. One shared sound setting (lib/missionsPlayback). Only the post on screen has a player, so a long
// feed doesn't load every video at once.

const OVER = "#FFFFFF";
const SCRIM = "rgba(0,0,0,0.45)";

/** A looping video that plays only while `active`. Give `url`, or `path` for older mission stories. */
export function InlineVideo({ url, path, active, trimStart, trimEnd, contentFit = "cover", style, paused = false }: {
  url?: string | null; path?: string | null; active: boolean; trimStart?: number | null; trimEnd?: number | null;
  contentFit?: "cover" | "contain"; style?: StyleProp<ViewStyle>; paused?: boolean;
}) {
  const muted = useMissionsMuted();
  const [src, setSrc] = useState<string | null>(url ?? null);
  useEffect(() => { if (url) setSrc(url); }, [url]);
  useEffect(() => {
    if (!src && path && active) { let live = true; getMissionMediaSignedUrl(path).then((u) => { if (live) setSrc(u); }).catch(() => {}); return () => { live = false; }; }
  }, [src, path, active]);
  const player = useVideoPlayer(src ? { uri: src } : null, (p) => { p.loop = true; p.timeUpdateEventInterval = 0.25; });
  useEffect(() => { player.muted = muted; }, [player, muted]);
  useEffect(() => {
    if (!src) return;
    if (active && !paused) {
      if (trimStart && player.currentTime < trimStart) player.currentTime = trimStart;
      try { player.play(); } catch { /* the browser may refuse until the page is touched */ }
    } else player.pause();
  }, [active, paused, src, player, trimStart]);
  // Trimmed Reels loop between their start and end.
  useEventListener(player, "timeUpdate", ({ currentTime }) => { if (trimEnd && currentTime >= trimEnd) player.currentTime = trimStart ?? 0; });
  return (
    <View style={[styles.fill, style]}>
      {src ? <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={contentFit} nativeControls={false} /> : <ActivityIndicator color={OVER} />}
    </View>
  );
}

/** The song of a photo post (a one-minute clip), looping while the post is on screen. Renders nothing. */
export function PhotoMusic({ url, active }: { url: string | null | undefined; active: boolean }) {
  const muted = useMissionsMuted();
  const player = useRef<AudioPlayer | null>(null);
  useEffect(() => () => { try { player.current?.remove(); } catch {} player.current = null; }, []);
  useEffect(() => {
    if (!url) return;
    if (active) {
      if (!player.current) { player.current = createAudioPlayer({ uri: url }); player.current.loop = true; }
      player.current.muted = muted;
      try { player.current.play(); } catch {}
    } else {
      try { player.current?.pause(); } catch {}
    }
  }, [url, active, muted]);
  return null;
}

/** Speaker button over media (same setting for every post). */
export function MuteButton({ style }: { style?: StyleProp<ViewStyle> }) {
  const muted = useMissionsMuted();
  return (
    <TouchableOpacity onPress={toggleMissionsMuted} hitSlop={8} style={[styles.mute, style]} accessibilityRole="button" accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"}>
      <Ionicons name={muted ? "volume-mute" : "volume-high"} size={17} color={OVER} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%", backgroundColor: "#000000", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  mute: { position: "absolute", right: 10, bottom: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
});
