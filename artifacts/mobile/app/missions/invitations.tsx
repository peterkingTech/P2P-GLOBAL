import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, ActivityIndicator } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { AppButton } from "@/components/ui";
import { MHeader, MSection, useMissionStyles } from "@/components/missions/ui";
import { timeAgo } from "@/lib/timeFormat";
import { getInvitations, respondAdminInvite, respondCollab, respondProjectInvite } from "@/lib/missionsNetApi";

// Every Missions invitation waiting for you: to help administer an account, to collaborate on a post (for accounts you
// decide for — your own, or ones you administer), and to join a project team. Nothing happens until you accept.
export default function MissionInvitations() {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const [d, setD] = useState<Awaited<ReturnType<typeof getInvitations>> | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { try { setD(await getInvitations()); } catch (e: any) { setError(e?.message || "Invitations couldn't load."); } }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setError(null); setNote(null);
    try { await fn(); setNote(done); await load(); } catch (e: any) { setError(e?.message || "That didn't work."); }
  };
  const none = d && !d.adminInvites.length && !d.collabInvites.length && !d.projectInvites.length;

  return (
    <View style={s.screen}>
      <MHeader title="Invitations" />
      <ScrollView contentContainerStyle={s.content}>
        {note ? <Text style={s.ok}>{note}</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}
        {!d ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /> : none ? <Text style={[s.text, { marginTop: 20 }]}>No invitations right now.</Text> : (
          <>
            {d.adminInvites.length ? (
              <MSection title="Help manage an account">
                {d.adminInvites.map((a) => (
                  <View key={a.profileId} style={[s.card, { marginBottom: 10 }]}>
                    <Text style={s.strong}>{a.accountName}</Text>
                    <Text style={s.muted}>Invited you to be an administrator · {timeAgo(a.at, "ago")}. You'd publish and manage its Missions content with your own login. You can stop any time.</Text>
                    <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
                      <AppButton label="Accept" size="sm" onPress={() => act(() => respondAdminInvite(a.profileId, true), `You now help manage ${a.accountName}.`)} />
                      <AppButton label="Decline" size="sm" variant="secondary" onPress={() => act(() => respondAdminInvite(a.profileId, false), "Declined.")} />
                    </View>
                  </View>
                ))}
              </MSection>
            ) : null}
            {d.collabInvites.length ? (
              <MSection title="Collaborate on a post">
                {d.collabInvites.map((c) => (
                  <View key={c.postId + c.forProfileId} style={[s.card, { marginBottom: 10 }]}>
                    <Text style={s.strong}>{c.post?.account?.name ?? "An account"} → {c.forAccountName}</Text>
                    {c.post?.caption ? <Text style={s.text} numberOfLines={3}>{c.post.caption}</Text> : null}
                    <Text style={s.muted}>If you accept, {c.forAccountName} appears on this post with them. No access to each other's accounts is shared.</Text>
                    <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
                      <AppButton label="Accept" size="sm" onPress={() => act(() => respondCollab(c.postId, c.forProfileId, true), "Accepted.")} />
                      <AppButton label="Decline" size="sm" variant="secondary" onPress={() => act(() => respondCollab(c.postId, c.forProfileId, false), "Declined.")} />
                      <AppButton label="View post" size="sm" variant="secondary" onPress={() => router.push(`/missions/post/${c.postId}` as any)} />
                    </View>
                  </View>
                ))}
              </MSection>
            ) : null}
            {d.projectInvites.length ? (
              <MSection title="Join a project team">
                {d.projectInvites.map((p) => (
                  <View key={p.projectId} style={[s.card, { marginBottom: 10 }]}>
                    <Text style={s.strong}>{p.title}</Text>
                    <Text style={s.muted}>As {p.role}{p.role === "contributor" ? (p.canPublish ? " (can publish)" : " (posts reviewed by an admin)") : ""} · {timeAgo(p.at, "ago")}</Text>
                    <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
                      <AppButton label="Join" size="sm" onPress={() => act(async () => { await respondProjectInvite(p.projectId, true); router.push(`/missions/project/${p.projectId}` as any); }, "Joined.")} />
                      <AppButton label="Decline" size="sm" variant="secondary" onPress={() => act(() => respondProjectInvite(p.projectId, false), "Declined.")} />
                    </View>
                  </View>
                ))}
              </MSection>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
