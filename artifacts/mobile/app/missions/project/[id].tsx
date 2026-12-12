import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, useWindowDimensions, Switch } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { MHeader, MField, MChoice, MSection, useMissionStyles } from "@/components/missions/ui";
import MissionCard, { feedItemKey, type FeedItem } from "@/components/missions/MissionCard";
import CommentsSheet from "@/components/missions/CommentsSheet";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import { timeAgo } from "@/lib/timeFormat";
import { useAuth } from "@/contexts/AuthContext";
import { MISSION_CATEGORIES } from "@/lib/missionCategories";
import {
  getProject, updateProject, inviteProjectMember, updateProjectMember, removeProjectMember, addJourneyEntry,
  ACCOUNT_KIND_LABEL, type SocialKind,
} from "@/lib/missionsNetApi";

// A mission project: details, the team (owner / project admin / contributor / viewer, "can publish" for contributors),
// the Mission Journey (chronological, append-only — survives people joining and leaving) and the project's posts.
// Owner and project admins invite, change roles and remove; the team adds journey entries; anyone can leave.

const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Project admin", contributor: "Contributor", viewer: "Viewer" };
const KIND_ICON: Record<string, string> = { created: "flag", preparation: "construct", outreach: "megaphone", milestone: "trophy", update: "newspaper", post: "images",
  member_invited: "mail", member_joined: "person-add", member_removed: "person-remove", role_changed: "swap-horizontal", info_changed: "create", status_changed: "checkmark-done" };

export default function MissionProjectScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const cardW = Math.min(width, 720) - 32;
  const [d, setD] = useState<any>(null);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [tab, setTab] = useState<"journey" | "team" | "posts" | "about">("journey");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [invite, setInvite] = useState(""); const [inviteRole, setInviteRole] = useState<"admin" | "contributor" | "viewer">("contributor"); const [invitePublish, setInvitePublish] = useState(true);
  const [entryKind, setEntryKind] = useState<"preparation" | "outreach" | "milestone" | "update">("update"); const [entryTitle, setEntryTitle] = useState(""); const [entryBody, setEntryBody] = useState("");
  const [comments, setComments] = useState<{ kind: SocialKind; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await getProject(String(id));
      setD(r);
      setItems(r.posts.map((p: any) => ({ type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved })));
    } catch (e: any) { setError(e?.message || "This project isn't available."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setError(null); setNote(null);
    try { await fn(); setNote(done); await load(); } catch (e: any) { setError(e?.message || "That didn't work."); }
  };

  if (!d) return <View style={s.screen}><MHeader title="Project" />{error ? <Text style={[s.text, { padding: 24 }]}>{error}</Text> : <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} />}</View>;
  const p = d.project;
  const role: string | null = d.myRole;
  const leads = role === "owner" || role === "admin";

  return (
    <View style={s.screen}>
      <MHeader title={p.title} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>{p.title}</Text>
        {d.account ? <Text style={s.muted} onPress={() => router.push(`/missions/profile/${d.account.id}` as any)}>by <Text style={s.strong}>{d.account.name}</Text> · {ACCOUNT_KIND_LABEL[d.account.kind as keyof typeof ACCOUNT_KIND_LABEL]}</Text> : null}
        <Text style={[s.muted, { marginTop: 4 }]}>{[MISSION_CATEGORIES.find((c) => c.key === p.category)?.label, p.region, p.countryCode, p.status !== "active" ? p.status : null].filter(Boolean).join(" · ")}</Text>
        {role ? <Text style={[s.badge, { marginTop: 8 }]}>You: {ROLE_LABEL[role] ?? role}</Text> : null}
        {note ? <Text style={s.ok}>{note}</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}
        {d.canPublish ? (
          <AppButton label="Post to this project" icon="add" style={{ marginTop: 14 }} onPress={() => router.push(`/missions/post/new?kind=photo&projectId=${p.id}` as any)} />
        ) : null}

        <View style={s.tabRow}>
          {(["journey", "team", "posts", "about"] as const).map((k) => (
            <TouchableOpacity key={k} onPress={() => setTab(k)} style={[s.chip, tab === k && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
              <Text style={[s.chipText, tab === k && s.chipTextOn]}>{k === "journey" ? "Mission Journey" : k === "team" ? `Team (${d.team.filter((m: any) => m.status === "active").length})` : k === "posts" ? "Posts" : "About"}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === "journey" ? (
          <MSection title="Mission Journey">
            {d.journey.length ? d.journey.map((e: any, i: number) => (
              <View key={e.id} style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ alignItems: "center", width: 28 }}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.cardBeige }}>
                    <Ionicons name={(KIND_ICON[e.kind] ?? "ellipse") as any} size={14} color={colors.accentGreen} />
                  </View>
                  {i < d.journey.length - 1 ? <View style={{ width: 2, flex: 1, backgroundColor: colors.borderBeige }} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: 18 }}>
                  <Text style={s.strong}>{e.title ?? e.kind}</Text>
                  {e.body ? <Text style={s.text}>{e.body}</Text> : null}
                  <Text style={s.muted}>{[e.actor, new Date(e.at).toLocaleDateString(), timeAgo(e.at, "ago")].filter(Boolean).join(" · ")}</Text>
                  {e.postId ? <Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen }]} onPress={() => router.push(`/missions/post/${e.postId}` as any)}>Open the post</Text> : null}
                </View>
              </View>
            )) : <Text style={s.muted}>The journey starts when the project is created.</Text>}
            {role && role !== "viewer" ? (
              <View style={[s.card, { marginTop: 8 }]}>
                <Text style={s.strong}>Add to the journey</Text>
                <MChoice value={entryKind} onChange={setEntryKind} options={[
                  { value: "preparation", label: "Preparation" }, { value: "outreach", label: "Outreach" }, { value: "milestone", label: "Milestone" }, { value: "update", label: "Update" },
                ]} />
                <MField label="Title" value={entryTitle} onChangeText={setEntryTitle} maxLength={140} placeholder="e.g. 300 food parcels packed" />
                <MField label="Details (optional)" value={entryBody} onChangeText={setEntryBody} multiline maxLength={2000} />
                <Text style={s.muted}>Journey entries are permanent — they keep the project's history.</Text>
                <AppButton label="Add entry" disabled={!entryTitle.trim()} style={{ marginTop: 10 }}
                  onPress={() => act(async () => { await addJourneyEntry(p.id, { kind: entryKind, title: entryTitle.trim(), body: entryBody.trim() }); setEntryTitle(""); setEntryBody(""); }, "Added to the Mission Journey.")} />
              </View>
            ) : null}
          </MSection>
        ) : tab === "team" ? (
          <MSection title="Team">
            {d.team.map((m: any) => (
              <View key={m.userId} style={s.row}>
                <Ionicons name={m.status === "invited" ? "time-outline" : "person-circle-outline"} size={24} color={m.status === "invited" ? colors.textMuted : colors.accentGreen} />
                <View style={{ flex: 1 }}>
                  <Text style={s.strong}>{m.name}{m.username ? ` @${m.username}` : ""}</Text>
                  <Text style={s.muted}>{ROLE_LABEL[m.role] ?? m.role}{m.status === "invited" ? " · invited" : ""}{m.role === "contributor" ? (m.canPublish ? " · can publish" : " · posts need an admin") : ""}</Text>
                </View>
                {leads && m.role !== "owner" ? (
                  <View style={{ flexDirection: "row", gap: 12 }}>
                    {m.role === "contributor" ? (
                      <TouchableOpacity onPress={() => act(() => updateProjectMember(p.id, m.userId, { canPublish: !m.canPublish }), "Updated.")} accessibilityRole="button" accessibilityLabel={m.canPublish ? "Stop direct publishing" : "Allow publishing"}>
                        <Ionicons name={m.canPublish ? "send" : "send-outline"} size={19} color={colors.textMid} />
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity onPress={() => act(() => updateProjectMember(p.id, m.userId, { role: m.role === "admin" ? "contributor" : m.role === "contributor" ? "viewer" : "admin" }), "Role changed.")} accessibilityRole="button" accessibilityLabel="Change role">
                      <Ionicons name="swap-horizontal" size={19} color={colors.textMid} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => act(() => removeProjectMember(p.id, m.userId), "Removed from the team.")} accessibilityRole="button" accessibilityLabel={`Remove ${m.name}`}>
                      <Ionicons name="close-circle-outline" size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ))}
            {leads ? (
              <View style={[s.card, { marginTop: 12 }]}>
                <Text style={s.strong}>Invite someone</Text>
                <MField label="Their P2P username" value={invite} onChangeText={setInvite} autoCapitalize="none" placeholder="@username" />
                <MChoice value={inviteRole} onChange={setInviteRole} options={[
                  { value: "admin", label: "Project admin", help: "Edit the project and manage the team." },
                  { value: "contributor", label: "Contributor", help: "Add posts and journey entries." },
                  { value: "viewer", label: "Viewer", help: "See the project and its journey." },
                ]} />
                {inviteRole === "contributor" ? (
                  <View style={[s.option, { marginTop: 10 }]}>
                    <Text style={[s.optionLabel, { flex: 1 }]}>Can publish straight away</Text>
                    <Switch value={invitePublish} onValueChange={setInvitePublish} accessibilityLabel="Can publish straight away" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
                  </View>
                ) : null}
                <AppButton label="Send invitation" disabled={!invite.trim()} style={{ marginTop: 10 }} onPress={() => act(async () => { await inviteProjectMember(p.id, invite.trim(), inviteRole, invitePublish); setInvite(""); }, "Invitation sent.")} />
              </View>
            ) : null}
            {role && role !== "owner" ? <AppButton label="Leave this project" variant="secondary" icon="exit-outline" style={{ marginTop: 14 }} onPress={() => act(async () => { if (user) { await removeProjectMember(p.id, user.id); router.back(); } }, "You left the project.")} /> : null}
          </MSection>
        ) : tab === "posts" ? (
          <MSection title="Posts">
            {items.length ? <View style={{ gap: 16 }}>{items.map((i) => (
              <MissionCard key={feedItemKey(i)} item={i} width={cardW} onComments={(k, pid) => setComments({ kind: k, id: pid })} onShare={setSharing}
                onPlay={(it) => router.push(`/missions/reels?start=${feedItemKey(it)}` as any)} onChange={(n) => setItems((l) => l.map((x) => (feedItemKey(x) === feedItemKey(n) ? n : x)))} />
            ))}</View> : <Text style={s.muted}>No posts in this project yet.</Text>}
          </MSection>
        ) : (
          <MSection title="About">
            {p.description ? <Text style={s.text}>{p.description}</Text> : <Text style={s.muted}>No description.</Text>}
            <Text style={[s.muted, { marginTop: 8 }]}>Visible to: {p.visibility === "public" ? "everyone on P2P" : p.visibility === "members" ? "signed-in members" : "the team only"} · {p.showOnMap ? "on the map (region only)" : "not on the map"}</Text>
            {leads ? (
              <View style={{ gap: 10, marginTop: 14 }}>
                {p.status === "active" ? <AppButton label="Mark as completed" icon="checkmark-done-outline" variant="secondary" onPress={() => act(() => updateProject(p.id, { status: "completed" }), "Marked completed.")} /> : null}
                {p.status !== "active" ? <AppButton label="Make active again" icon="refresh-outline" variant="secondary" onPress={() => act(() => updateProject(p.id, { status: "active" }), "Active again.")} /> : null}
                <AppButton label={p.showOnMap ? "Hide from the map" : "Show on the map"} icon="map-outline" variant="secondary" onPress={() => act(() => updateProject(p.id, { showOnMap: !p.showOnMap }), "Updated.")} />
                {p.status !== "archived" ? <AppButton label="Archive project" icon="archive-outline" variant="secondary" onPress={() => act(() => updateProject(p.id, { status: "archived" }), "Archived.")} /> : null}
              </View>
            ) : null}
          </MSection>
        )}
      </ScrollView>
      <CommentsSheet target={comments} onClose={() => setComments(null)} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}
