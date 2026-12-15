import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { MHeader, useMissionStyles } from "@/components/missions/ui";
import { timeAgo } from "@/lib/timeFormat";
import { getMyAnnouncements, markAnnouncementsSeen, type Broadcast } from "@/lib/broadcastsApi";

// The Messages-tab bell (owner 2026-12-15): official P2P Global announcements ONLY. Ordinary messages and the app's
// normal notifications are not here and are not affected — they keep working exactly as before (push, the
// Notifications screen, message badges). Opening this list marks the announcements as seen for the bell's count.
export default function AnnouncementsScreen() {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const [items, setItems] = useState<Broadcast[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    getMyAnnouncements()
      .then((r) => { setItems(r.announcements); void markAnnouncementsSeen(); })
      .catch((e) => { setError(e?.message || "Announcements couldn't load."); setItems((x) => x ?? []); });
  }, []));

  return (
    <View style={s.screen}>
      <MHeader title="Announcements" />
      <ScrollView contentContainerStyle={[s.content, { maxWidth: 760, width: "100%", alignSelf: "center", gap: 12 }]}>
        {error ? <Text style={s.error}>{error}</Text> : null}
        {items === null ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /> : items.length === 0 ? (
          <View style={{ alignItems: "center", gap: 10, marginTop: 48 }}>
            <Ionicons name="notifications-outline" size={36} color={colors.textMuted} />
            <Text style={s.muted}>No announcements from P2P Global yet.</Text>
          </View>
        ) : items.map((a) => (
          <TouchableOpacity key={a.id} onPress={() => router.push(`/announcement/${a.id}` as any)} style={s.card} accessibilityRole="button">
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Text style={s.badge}>P2P Global</Text>
              {a.pinned && a.status !== "withdrawn" ? <Text style={s.badge}>Pinned</Text> : null}
              {a.important && a.status !== "withdrawn" ? <Text style={s.badge}>Important</Text> : null}
            </View>
            <Text style={s.strong} numberOfLines={2}>{a.title}</Text>
            {a.status === "withdrawn" ? <Text style={s.muted}>Withdrawn by P2P Global.</Text>
              : a.summary || a.body ? <Text style={s.muted} numberOfLines={2}>{a.summary || a.body.replace(/[#*]/g, "")}</Text> : null}
            {a.publishedAt ? <Text style={[s.muted, { fontSize: 12 }]}>{timeAgo(a.publishedAt)}</Text> : null}
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}
