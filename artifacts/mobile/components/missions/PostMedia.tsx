import React, { useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, StyleSheet, ActivityIndicator, Image, type StyleProp, type ViewStyle } from "react-native";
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
export function InlineVideo({ url, path, active, trimStart, trimEnd, contentFit = "cover", style, paused = false, muted: mutedProp, loop = true, onEnd, onPlayingChange, restartKey }: {
  url?: string | null; path?: string | null; active: boolean; trimStart?: number | null; trimEnd?: number | null;
  contentFit?: "cover" | "contain"; style?: StyleProp<ViewStyle>; paused?: boolean;
  /** Church Announcements (2026-12-14): their own sound setting (start muted) instead of the Missions one. */
  muted?: boolean;
  /** false = play once (announcements show a Replay button via onEnd). */
  loop?: boolean;
  onEnd?: () => void;
  onPlayingChange?: (playing: boolean) => void;
  /** Change to start again from the beginning (Replay). */
  restartKey?: number;
}) {
  const missionsMuted = useMissionsMuted();
  const muted = mutedProp ?? missionsMuted;
  const [src, setSrc] = useState<string | null>(url ?? null);
  useEffect(() => { if (url) setSrc(url); }, [url]);
  useEffect(() => {
    if (!src && path) { let live = true; getMissionMediaSignedUrl(path).then((u) => { if (live) setSrc(u); }).catch(() => {}); return () => { live = false; }; }
  }, [src, path]);
  const player = useVideoPlayer(src ? { uri: src } : null, (p) => { p.loop = loop; p.timeUpdateEventInterval = 0.25; });
  useEffect(() => { player.loop = loop; }, [player, loop]);
  useEffect(() => { player.muted = muted; }, [player, muted]);
  useEffect(() => {
    if (!src) return;
    if (active && !paused) {
      if (trimStart && player.currentTime < trimStart) player.currentTime = trimStart;
      try { player.play(); } catch { /* the browser may refuse until the page is touched */ }
    } else player.pause();
  }, [active, paused, src, player, trimStart]);
  useEffect(() => {
    if (!restartKey || !src) return;
    player.currentTime = trimStart ?? 0;
    try { player.play(); } catch { /* ignore */ }
  }, [restartKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Trimmed Reels loop between their start and end.
  useEventListener(player, "timeUpdate", ({ currentTime }) => { if (trimEnd && currentTime >= trimEnd) player.currentTime = trimStart ?? 0; });
  useEventListener(player, "playToEnd", () => { onEnd?.(); });
  useEventListener(player, "playingChange", ({ isPlaying }) => { onPlayingChange?.(isPlaying); });
  return (
    <View style={[styles.fill, style]}>
      {/* width/height 100%: on the web a <video> otherwise keeps its own pixel size and spills out of the frame */}
      {src ? <VideoView player={player} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} contentFit={contentFit} nativeControls={false} /> : <ActivityIndicator color={OVER} />}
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

/**
 * Responsive "stage" for full-screen posts (owner 2026-12-14: "it should fit all screens"). Phones and narrow windows:
 * the post fills the screen edge to edge. Tablets and computers: the post sits in a tall centred frame sized from the
 * screen's height (so a portrait photo or Reel isn't cropped to a strip), and the rest of the screen shows a blurred,
 * darkened copy of the same picture — the whole screen is still used.
 */
export function stageFor(width: number, height: number, mediaRatio?: number | null) {
  const wide = width >= 700 && width > height * 0.75;
  if (!wide) return { wide, stageW: width, left: 0 }; // phones: unchanged, edge to edge
  // Bigger screens (owner 2026-12-14): the frame takes the post's own shape and grows as big as the screen allows, so
  // the whole photo or video shows large and uncut. Text posts / unknown sizes: a generous portrait frame.
  const target = mediaRatio && mediaRatio > 0 ? height * mediaRatio : height * 0.8;
  const stageW = Math.round(Math.min(width - 150, Math.max(420, target)));
  return { wide, stageW, left: Math.round((width - stageW) / 2) };
}

/** Width ÷ height of a post's first photo or video, when known. */
export function mediaRatioOf(m: { width?: number | null; height?: number | null } | null | undefined): number | null {
  return m && m.width && m.height ? m.width / m.height : null;
}

/** Full-screen background behind the stage on wide screens. */
export function Backdrop({ imageUrl, tone = "#000000" }: { imageUrl?: string | null; tone?: string }) {
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: tone }]} pointerEvents="none">
      {imageUrl ? <Image source={{ uri: imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={40} /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.55)" }]} />
    </View>
  );
}

/**
 * How a photo or video fits its frame (owner 2026-12-14: "it looks cropped out"). If its shape is close to the frame's
 * (within ~20%) it fills the frame edge to edge; otherwise the WHOLE picture is shown — never cut off — and the space
 * around it is filled (photos: a blurred copy of themselves; videos: dark). Unknown size → fill.
 */
export function fitFor(mediaW: number | null | undefined, mediaH: number | null | undefined, frameW: number, frameH: number): "cover" | "contain" {
  if (!mediaW || !mediaH || !frameW || !frameH) return "cover";
  const ratio = (mediaW / mediaH) / (frameW / frameH);
  return ratio >= 0.8 && ratio <= 1.25 ? "cover" : "contain";
}

/** A photo that fills its frame when the shapes match, or shows whole over a blurred copy of itself when they don't. */
export function FitImage({ url, mediaW, mediaH, width, height }: { url: string; mediaW?: number | null; mediaH?: number | null; width: number; height: number }) {
  const fit = fitFor(mediaW, mediaH, width, height);
  return (
    <View style={{ width, height, overflow: "hidden", backgroundColor: "#000000" }}>
      {fit === "contain" ? (
        <>
          <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={36} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.35)" }]} />
        </>
      ) : null}
      <Image source={{ uri: url }} style={{ width, height }} resizeMode={fit} accessibilityIgnoresInvertColors />
    </View>
  );
}
