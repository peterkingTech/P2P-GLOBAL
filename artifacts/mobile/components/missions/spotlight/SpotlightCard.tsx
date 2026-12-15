import React from "react";
import { View, Text, Image, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { withAlpha } from "@/lib/colorUtils";
import { spotlightKindIcon, spotlightKindLabel, type Spotlight } from "@/lib/missionSpotlightsApi";

// One Spotlight in Discover / the Mission Spotlights list: cover, picture, name, type, place, verified mark.
export default function SpotlightCard({ s: sp, width }: { s: Spotlight; width: number }) {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  return (
    <TouchableOpacity onPress={() => router.push(`/missions/profile/${sp.id}` as any)} style={[st.card, { width, borderColor: colors.borderBeige, backgroundColor: colors.card }]}
      accessibilityRole="button" accessibilityLabel={`${sp.name}, ${spotlightKindLabel(sp.kind)}${sp.verified ? ", verified" : ""}`}>
      <View style={[st.cover, { backgroundColor: withAlpha(colors.accentGreen, 0.12) }]}>
        {sp.coverUrl ? <Image source={{ uri: sp.coverUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      </View>
      <View style={{ padding: 12, paddingTop: 0, gap: 4 }}>
        {sp.logoUrl ? <Image source={{ uri: sp.logoUrl }} style={[st.avatar, { borderColor: colors.card }]} /> : (
          <View style={[st.avatar, { borderColor: colors.card, backgroundColor: colors.cardBeige, alignItems: "center", justifyContent: "center" }]}>
            <Ionicons name={spotlightKindIcon(sp.kind) as any} size={22} color={colors.accentGreen} />
          </View>
        )}
        <Text style={s.strong} numberOfLines={2}>{sp.name}{sp.verified ? " ✓" : ""}</Text>
        <Text style={s.muted} numberOfLines={1}>{[spotlightKindLabel(sp.kind), sp.region || sp.countryCode].filter(Boolean).join(" · ")}</Text>
        {sp.description ? <Text style={s.help} numberOfLines={2}>{sp.description}</Text> : null}
        {sp.curated ? <Text style={[s.help, { fontFamily: "Inter_600SemiBold" }]}>Curated by P2P</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  cover: { height: 84 },
  avatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 3, marginTop: -26 },
});
