import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, Image } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { createOfficialTeam, getOfficialTeam, type OfficialTeamStatus } from "@/lib/missionsOfficialApi";

// Admin Centre → P2P Missions Team (owner 2026-12-16: "let the P2P Global Missions Team be operated from the admin").
// The team is an ordinary mission profile marked official. Super admins, content admins and marketing admins operate
// it — posting, editing the profile, projects — through the normal Missions screens; the server gives them that role.
const ROLE_LABEL: Record<string, string> = { super_admin: "Super admin", admin_content: "Content admin", admin_marketing: "Marketing admin" };

export default function MissionsTeamAdmin() {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const [st, setSt] = useState<OfficialTeamStatus | null>(null);
  const [name, setName] = useState("P2P Global Missions Team");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setSt(await getOfficialTeam()); } catch (e: any) { setError(e?.message || "This page couldn't load."); setSt((x) => x ?? { ready: true, profile: null, posts: 0, team: [] }); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const create = async () => {
    setBusy(true); setError(null);
    try { await createOfficialTeam({ name, description }); await load(); } catch (e: any) { setError(e?.message || "The profile couldn't be created."); } finally { setBusy(false); }
  };
  const btn = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, primary = false) => (
    <TouchableOpacity onPress={onPress} accessibilityRole="button"
      style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: colors.accentGreen, backgroundColor: primary ? colors.accentGreen : "transparent" }}>
      <Ionicons name={icon} size={18} color={primary ? "#FFFFFF" : colors.accentGreen} />
      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: primary ? "#FFFFFF" : colors.accentGreen }}>{label}</Text>
    </TouchableOpacity>
  );

  if (!st) return <View style={{ padding: 40 }}><ActivityIndicator color={colors.accentGreen} /></View>;
  const p = st.profile;
  return (
    <ScrollView contentContainerStyle={[s.content, { gap: 16 }]}>
      <View style={{ gap: 4 }}>
        <Text style={s.title}>P2P Global Missions Team</Text>
        <Text style={s.muted}>P2P's own mission profile. Its posts appear in Missions like any other account's, and tapping the team's name shows all of them.</Text>
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}

      {!st.ready ? (
        <Text style={s.error}>The official team opens once the database update (migration 283) is applied.</Text>
      ) : !p ? (
        <View style={s.card}>
          <Text style={s.strong}>Create the team's profile</Text>
          <Text style={s.muted}>One official profile, verified by P2P. You can change its picture and details afterwards.</Text>
          <Text style={s.label}>Name</Text>
          <TextInput style={s.input} value={name} onChangeText={setName} maxLength={120} />
          <Text style={s.label}>About (optional)</Text>
          <TextInput style={[s.input, { minHeight: 90, textAlignVertical: "top" }]} multiline value={description} onChangeText={setDescription} maxLength={2000}
            placeholder="What the P2P Global Missions Team shares" placeholderTextColor={colors.textMuted} />
          <View style={{ flexDirection: "row" }}>{btn("add", busy ? "Creating…" : "Create profile", create, true)}</View>
        </View>
      ) : (
        <View style={s.card}>
          <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            {p.logoUrl ? <Image source={{ uri: p.logoUrl }} style={{ width: 56, height: 56, borderRadius: 28 }} />
              : <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.lightCream, alignItems: "center", justifyContent: "center" }}><Ionicons name="globe-outline" size={26} color={colors.accentGreen} /></View>}
            <View style={{ flex: 1 }}>
              <Text style={s.strong}>{p.name}</Text>
              <Text style={s.muted}>Official · verified · {st.posts} {st.posts === 1 ? "post" : "posts"}</Text>
            </View>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {btn("add-circle-outline", "New post as the team", () => router.push({ pathname: "/missions/post/new", params: { profileId: p.id } } as any), true)}
            {btn("person-circle-outline", "Open the profile", () => router.push(`/missions/profile/${p.id}` as any))}
            {btn("settings-outline", "Edit profile", () => router.push(`/missions/manage/${p.id}` as any))}
          </View>
        </View>
      )}

      <View style={s.card}>
        <Text style={s.section}>Who operates the team</Text>
        <Text style={s.muted}>Everyone with one of these Admin Centre roles can post and manage as the team, with their own login. Change who has the roles in Team.</Text>
        {st.team.length ? st.team.map((m) => (
          <View key={m.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
            <Ionicons name="person-outline" size={18} color={colors.textMid} />
            <Text style={[s.text, { flex: 1 }]}>{m.name}</Text>
            <Text style={s.muted}>{m.roles.map((r) => ROLE_LABEL[r] ?? r).join(", ")}</Text>
          </View>
        )) : <Text style={s.muted}>Nobody yet.</Text>}
      </View>
    </ScrollView>
  );
}
