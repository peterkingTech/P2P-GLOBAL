import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, ActivityIndicator } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { MHeader, useMissionStyles } from "@/components/missions/ui";
import AnnouncementBody from "@/components/broadcast/AnnouncementBody";
import { getAnnouncement, type Broadcast } from "@/lib/broadcastsApi";

// An official P2P announcement, opened from the Notifications Centre or a push (brief 2026-12-15 §3). Only people who
// were in the announcement's audience can open it (checked by the server).

export default function AnnouncementScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const [a, setA] = useState<(Broadcast & { status: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getAnnouncement(String(id)).then((r) => setA(r.announcement)).catch((e) => setError(e?.message || "This announcement isn't available.")); }, [id]);
  return (
    <View style={s.screen}>
      <MHeader title="Announcement" />
      <ScrollView contentContainerStyle={[s.content, { maxWidth: 760, width: "100%", alignSelf: "center" }]}>
        {error ? <Text style={s.text}>{error}</Text> : !a ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /> : a.status === "withdrawn" ? (
          <View style={{ gap: 8 }}>
            <Text style={s.title}>{a.title}</Text>
            <Text style={s.muted}>P2P Global withdrew this announcement{a.withdrawReason ? `: ${a.withdrawReason}` : "."}</Text>
          </View>
        ) : <AnnouncementBody b={{ ...a, media: a.media ?? [], links: a.links ?? [] }} />}
      </ScrollView>
    </View>
  );
}
