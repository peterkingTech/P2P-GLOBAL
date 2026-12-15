import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { timeAgo } from "@/lib/timeFormat";
import { broadcastMeta, listBroadcasts, STATUS_LABEL, type Broadcast } from "@/lib/broadcastsApi";

// Announcement Centre (owner brief 2026-12-15): official P2P Global announcements and service notices sent to chosen
// audiences as a notification and/or a P2P Mail message. Readers: super_admin, admin_marketing, admin_help.
// Publishing: super_admin + admin_marketing (the server decides; this screen only hides the buttons).

type Filter = "all" | "draft" | "scheduled" | "sent" | "withdrawn";

export default function BroadcastsAdmin() {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const [items, setItems] = useState<Broadcast[] | null>(null);
  const [ready, setReady] = useState(true);
  const [canPublish, setCanPublish] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [l, m] = await Promise.all([listBroadcasts(), broadcastMeta().catch(() => null)]);
      setItems(l.broadcasts); setReady(l.ready); setCanPublish(!!m?.canPublish);
    } catch (e: any) { setError(e?.message || "Announcements couldn't load."); setItems((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const shown = (items ?? []).filter((b) => filter === "all" || b.status === filter || (filter === "sent" && b.status === "sending") || (filter === "draft" && b.status === "cancelled"));

  return (
    <ScrollView contentContainerStyle={[s.content, { gap: 14 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Announcement Centre</Text>
          <Text style={s.muted}>Official messages from P2P Global, sent as a notification, a P2P Mail message, or both.</Text>
        </View>
        {canPublish && ready ? (
          <TouchableOpacity onPress={() => router.push("/admin/broadcast/new" as any)} accessibilityRole="button" accessibilityLabel="New announcement"
            style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.accentGreen }}>
            <Ionicons name="add" size={18} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontFamily: "Inter_700Bold", fontSize: 14 }}>New</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {!ready ? <Text style={s.error}>Announcements open once the database update (migration 282) is applied.</Text> : null}
      {error ? <Text style={s.error}>{error}</Text> : null}

      <View style={s.chips}>
        {(["all", "draft", "scheduled", "sent", "withdrawn"] as Filter[]).map((f) => (
          <TouchableOpacity key={f} onPress={() => setFilter(f)} style={[s.chip, filter === f && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: filter === f }}>
            <Text style={[s.chipText, filter === f && s.chipTextOn]}>{f === "all" ? "All" : STATUS_LABEL[f]}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {items === null ? <ActivityIndicator color={colors.accentGreen} /> : shown.length === 0 ? (
        <Text style={s.muted}>{filter === "all" ? "No announcements yet." : "Nothing here."}</Text>
      ) : shown.map((b) => (
        <TouchableOpacity key={b.id} onPress={() => router.push(`/admin/broadcast/${b.id}` as any)} style={s.card} accessibilityRole="button">
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Text style={s.badge}>{STATUS_LABEL[b.status]}</Text>
            {b.kind === "service" ? <Text style={s.badge}>Service notice</Text> : null}
            {b.important ? <Text style={s.badge}>Important</Text> : null}
            {b.pinned ? <Text style={s.badge}>Pinned</Text> : null}
          </View>
          <Text style={s.strong} numberOfLines={2}>{b.title || "Untitled"}</Text>
          <Text style={s.muted}>
            {b.status === "scheduled" && b.scheduledAt ? `Sends ${new Date(b.scheduledAt).toLocaleString()}` : b.publishedAt ? `Sent ${timeAgo(b.publishedAt)}` : `Updated ${timeAgo(b.updatedAt)}`}
            {b.recipientCount != null ? ` · ${b.recipientCount} ${b.recipientCount === 1 ? "person" : "people"}` : ""}
            {` · ${b.channels.map((c) => (c === "mail" ? "P2P Mail" : "Notification")).join(" + ")}`}
          </Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}
