import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { MHeader, useMissionStyles } from "@/components/missions/ui";
import { getMyReviews, REVIEW_STATUS_LABEL, type ReviewStatus } from "@/lib/contentReviewApi";

// P2P Content Review Portal — the reviews this person has been invited to (brief 2026-12-14 §10–11). Opens from
// review notifications and from Profile. Only reviews they were personally invited to are listed.

export default function MyReviewsScreen() {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const [data, setData] = useState<Awaited<ReturnType<typeof getMyReviews>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => { getMyReviews().then(setData).catch((e) => setError(e?.message || "Reviews couldn't load.")); }, []));
  const mine = (st: string) => (st === "invited" ? "Invitation — open to accept or decline" : st === "accepted" ? "You're reviewing" : st === "completed" ? "You've finished" : st === "declined" ? "You declined" : st === "invite_expired" ? "Invitation expired" : st);

  return (
    <View style={s.screen}>
      <MHeader title="Content reviews" />
      <ScrollView contentContainerStyle={[s.content, { maxWidth: 860, width: "100%", alignSelf: "center" }]}>
        <Text style={s.muted}>Learning content P2P has asked you to review. You can read every lesson in a review and send corrections; you can't change any content.</Text>
        {error ? <Text style={s.error}>{error}</Text> : !data ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.accentGreen} /> : !data.ready ? (
          <Text style={[s.muted, { marginTop: 20 }]}>The Content Review Portal opens with the next update.</Text>
        ) : data.reviews.length === 0 ? (
          <View style={{ alignItems: "center", gap: 8, marginTop: 40 }}>
            <Ionicons name="clipboard-outline" size={30} color={colors.textMuted} />
            <Text style={s.muted}>No reviews yet.</Text>
          </View>
        ) : data.reviews.map((r) => (
          <TouchableOpacity key={r.id} style={[s.card, { marginTop: 12, gap: 4 }]} onPress={() => router.push(`/review/${r.id}` as any)} accessibilityRole="button"
            disabled={r.myStatus === "declined" || r.myStatus === "invite_expired"}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name={r.myStatus === "invited" ? "mail-unread-outline" : "clipboard-outline"} size={18} color={colors.accentGreen} />
              <Text style={[s.strong, { flex: 1 }]} numberOfLines={2}>{r.title}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </View>
            <Text style={s.muted}>{[mine(r.myStatus), REVIEW_STATUS_LABEL[r.status as ReviewStatus], r.expiresAt ? `until ${new Date(r.expiresAt).toLocaleDateString()}` : null].filter(Boolean).join(" · ")}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}
