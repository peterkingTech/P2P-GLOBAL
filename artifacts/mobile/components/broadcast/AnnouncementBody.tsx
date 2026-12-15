import React, { useState } from "react";
import { View, Text, Linking, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { AnnouncementGallery } from "@/components/church/AnnouncementMedia";
import { formatText, type Broadcast } from "@/lib/broadcastsApi";

// The content of an official P2P announcement — used by the member's announcement page and the admin preview, so
// admins see exactly what people will receive. Light formatting (headings, bold, italic, bullets), photos / videos
// (the same gallery as church announcements: videos start muted, Replay, full screen) and links.

export default function AnnouncementBody({ b }: { b: Pick<Broadcast, "title" | "body" | "media" | "links" | "important" | "kind" | "publishedAt"> }) {
  const { colors, s } = useMissionStyles();
  const [w, setW] = useState(0);
  const media = b.media.filter((m) => m.url).map((m) => ({ type: m.type, url: m.url!, width: m.width, height: m.height }));
  return (
    <View style={{ gap: 10 }} onLayout={(e) => { const v = Math.round(e.nativeEvent.layout.width); if (v && Math.abs(v - w) > 1) setW(v); }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accentGreen, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={b.kind === "service" ? "shield-checkmark" : "megaphone"} size={17} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.strong}>P2P Global</Text>
          <Text style={s.muted}>{b.kind === "service" ? "Service notice" : "Official announcement"}{b.publishedAt ? ` · ${new Date(b.publishedAt).toLocaleDateString()}` : ""}</Text>
        </View>
        {b.important ? <Text style={s.badge}>Important</Text> : null}
      </View>
      <Text style={[s.title, { fontSize: 22, lineHeight: 29 }]} accessibilityRole="header">{b.title}</Text>
      {media.length ? <AnnouncementGallery media={media} width={w} active /> : null}
      {formatText(b.body ?? "").map((blk, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 8 }}>
          {blk.kind === "li" ? <Text style={[s.text, { lineHeight: 23 }]}>•</Text> : null}
          <Text style={[blk.kind === "h" ? [s.strong, { fontSize: 17, marginTop: 6 }] : [s.text, { lineHeight: 23, flex: 1 }]]}>
            {blk.parts.map((p, k) => <Text key={k} style={[p.bold && { fontFamily: "Inter_700Bold" }, p.italic && { fontStyle: "italic" }]}>{p.text}</Text>)}
          </Text>
        </View>
      ))}
      {b.links.length ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          {b.links.map((l) => (
            <TouchableOpacity key={l.url} onPress={() => Linking.openURL(l.url)} style={[s.option, { minHeight: 48 }]} accessibilityRole="link" accessibilityLabel={`${l.label}, opens outside P2P`}>
              <Ionicons name="open-outline" size={18} color={colors.accentGreen} />
              <Text style={[s.optionLabel, { flex: 1 }]} numberOfLines={1}>{l.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}
