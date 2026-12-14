import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, TextInput } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { apiRequest } from "@/lib/apiClient";
import { timeAgo } from "@/lib/timeFormat";

// Missions map moderation (owner brief 2026-12-14, part 17): reported mission locations. An admin can hide a post or
// project from the MAP without touching the post itself, put it back, or dismiss the report. Every action is written
// to the admin audit log by the server. Roles: super_admin, admin_moderation, admin_content.

interface Report { id: string; post_id: string | null; project_id: string | null; reason: string; details: string | null; created_at: string }
const REASON: Record<string, string> = {
  inaccurate: "Wrong place", sensitive: "Puts people at risk", privacy: "Private address", misleading: "Misleading",
  inappropriate: "Inappropriate", fraudulent: "Fake organisation", other: "Other",
};

export default function MissionMapModeration() {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try { setReports((await apiRequest<{ reports: Report[] }>("/missions/map/admin/reports")).reports); }
    catch (e: any) { setError(e?.message || "Reports couldn't load."); setReports([]); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const act = async (path: string, body: Record<string, unknown>, done: string) => {
    setNote(null); setError(null);
    try { await apiRequest(path, { method: "POST", body: JSON.stringify(body) }); setNote(done); await load(); }
    catch (e: any) { setError(e?.message || "That didn't work."); }
  };

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title} accessibilityRole="header">Missions map reports</Text>
        <Text style={s.muted}>Hiding takes the mission off the map only. The post or project itself stays, and its team can still see it. Every action is logged.</Text>
        <TextInput value={reason} onChangeText={setReason} placeholder="Reason for your decision (recorded in the audit log)" placeholderTextColor={colors.textMuted} style={[s.input, { marginTop: 12 }]} accessibilityLabel="Reason" />
        {note ? <Text style={s.ok}>{note}</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}
        {!reports ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.accentGreen} /> : reports.length === 0 ? (
          <Text style={[s.muted, { marginTop: 24 }]}>No open location reports.</Text>
        ) : reports.map((r) => {
          const type = r.post_id ? "post" : "project";
          const id = (r.post_id ?? r.project_id)!;
          return (
            <View key={r.id} style={[s.card, { marginTop: 12, gap: 8 }]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Ionicons name="flag" size={18} color={colors.accentGreen} />
                <Text style={[s.strong, { flex: 1 }]}>{REASON[r.reason] ?? r.reason}</Text>
                <Text style={s.muted}>{timeAgo(r.created_at, "ago")}</Text>
              </View>
              {r.details ? <Text style={s.text}>{r.details}</Text> : null}
              <TouchableOpacity onPress={() => router.push((type === "post" ? `/missions/post/${id}` : `/missions/project/${id}`) as any)} accessibilityRole="link">
                <Text style={{ color: colors.accentText ?? colors.accentGreen, fontFamily: "Inter_600SemiBold" }}>Open the {type}</Text>
              </TouchableOpacity>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <TouchableOpacity style={s.chip} onPress={() => act("/missions/map/admin/visibility", { type, id, hide: true, reason: reason || REASON[r.reason], reportId: r.id }, "Hidden from the map.")} accessibilityRole="button"><Text style={s.chipText}>Hide from map</Text></TouchableOpacity>
                <TouchableOpacity style={s.chip} onPress={() => act("/missions/map/admin/visibility", { type, id, hide: false, reason: reason || "Location checked", reportId: r.id }, "Kept on the map.")} accessibilityRole="button"><Text style={s.chipText}>Keep on map</Text></TouchableOpacity>
                <TouchableOpacity style={s.chip} onPress={() => act(`/missions/map/admin/reports/${r.id}/dismiss`, {}, "Report dismissed.")} accessibilityRole="button"><Text style={s.chipText}>Dismiss</Text></TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
