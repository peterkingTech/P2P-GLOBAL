import React from "react";
import { View, Text, TouchableOpacity, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { withAlpha } from "@/lib/colorUtils";
import { InlineVideo } from "@/components/missions/PostMedia";
import type { MissionPost } from "@/lib/missionsNetApi";

// A profile's posts as a three-column grid of square tiles, like Instagram (owner 2026-12-16). Tap a tile to open the
// post. Photos show the first picture (a stacked mark when there are several); videos show their first frame, paused
// and silent, with a play mark; text updates show the start of the text. Nothing plays or makes sound in the grid.
export default function ProfilePostGrid({ posts, width, onOpen }: { posts: MissionPost[]; width: number; onOpen: (p: MissionPost) => void }) {
  const { colors: c } = useTheme();
  const gap = 2;
  const tile = Math.floor((width - gap * 2) / 3);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap, width }}>
      {posts.map((p) => {
        const video = p.media.find((m) => m.type === "video");
        const image = p.media.find((m) => m.type === "image");
        const several = p.media.length > 1;
        const label = p.caption?.trim() || (video ? "Video" : image ? "Photo" : "Update");
        return (
          <TouchableOpacity key={p.id} onPress={() => onOpen(p)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Open post: ${label.slice(0, 80)}`}
            style={{ width: tile, height: tile, overflow: "hidden", backgroundColor: withAlpha(c.accentGreen, 0.12) }}>
            {video?.url ? (
              <View pointerEvents="none" style={{ width: tile, height: tile }}>
                <InlineVideo url={video.url} active={false} paused muted trimStart={video.trimStart ?? null} trimEnd={video.trimEnd ?? null} contentFit="cover" style={{ width: tile, height: tile }} />
              </View>
            ) : image?.url ? (
              <Image source={{ uri: image.url }} style={{ width: tile, height: tile }} resizeMode="cover" />
            ) : (
              <View style={{ flex: 1, padding: 8, justifyContent: "center" }}>
                <Text numberOfLines={5} style={{ color: c.textDark, fontSize: 12, lineHeight: 16, fontFamily: "Inter_500Medium" }}>{label}</Text>
              </View>
            )}
            {video ? <Ionicons name="play" size={18} color="#FFFFFF" style={{ position: "absolute", top: 6, right: 6, textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 4 }} /> : null}
            {!video && several ? <Ionicons name="copy" size={16} color="#FFFFFF" style={{ position: "absolute", top: 6, right: 6, textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 4 }} /> : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
