import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Switch, useWindowDimensions, Alert, Platform, Image } from "react-native";
import { pickSquareImage, uploadMissionLogo } from "@/lib/pictureUpload";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/contexts/AuthContext";
import { AppButton } from "@/components/ui";
import { MHeader, MField, MChoice, MSection, useMissionStyles } from "@/components/missions/ui";
import MissionCard, { feedItemKey, type FeedItem } from "@/components/missions/MissionCard";
import CommentsSheet from "@/components/missions/CommentsSheet";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import { timeAgo } from "@/lib/timeFormat";
import {
  getAccount, getDashboard, getMyPosts, getInvitations, respondCollab, getCollections, createCollection, getAdmins, inviteAdmin, removeAdmin,
  getActivity, updateAccount, requestVerification, ACCOUNT_KIND_LABEL, type MissionPost, type SocialKind,
} from "@/lib/missionsNetApi";

// Account Administration dashboard (brief "Shared Account Administration"): only the account owner and authorised
// administrators — each with their OWN login — can open it. It always shows which account is being managed. Posts made
// here appear under the account's name; the activity history records which person did it.
// Owner-only: invite / revoke administrators, request verification. Nobody here can delete or transfer the account.

const ACTION_LABEL: Record<string, string> = {
  profile_created: "created the account", profile_updated: "updated the profile", post_published: "published a post", post_edited: "edited a post",
  post_archived: "archived a post", post_restored: "restored a post", post_removed: "removed a post", draft_saved: "saved a draft",
  collab_invited: "invited a collaborator", collab_accepted: "accepted a collaboration", collab_declined: "declined a collaboration",
  collab_removed: "removed a collaborator", collab_left: "left a collaboration", admin_invited: "invited an administrator", admin_accepted: "became an administrator",
  admin_declined: "declined to be an administrator", admin_revoked: "removed an administrator", admin_left: "stopped being an administrator",
  project_created: "started a project", collection_created: "created a collection", collection_item_added: "added a post to a collection",
  collection_item_removed: "removed a post from a collection", verification_requested: "asked P2P for verification", verified_by_p2p: "— P2P verified the account",
  verification_declined: "— P2P declined verification for now",
};
type Tab = "overview" | "posts" | "drafts" | "collaborations" | "collections" | "admins" | "activity" | "settings";

function confirm(title: string, msg: string, ok: () => void) {
  if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`${title}\n\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Yes", style: "destructive", onPress: ok }]);
}

export default function ManageMissionAccount() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pid = String(id);
  const { user } = useAuth();
  const { colors, s } = useMissionStyles();
  const { width } = useWindowDimensions();
  const cardW = Math.min(width, 720) - 32;
  const [tab, setTab] = useState<Tab>("overview");
  const [acct, setAcct] = useState<any>(null);
  const [dash, setDash] = useState<any>(null);
  const [posts, setPosts] = useState<FeedItem[]>([]);
  const [drafts, setDrafts] = useState<FeedItem[]>([]);
  const [incoming, setIncoming] = useState<{ postId: string; post: MissionPost | null; at: string }[]>([]);
  const [outgoing, setOutgoing] = useState<{ post: MissionPost; name: string }[]>([]);
  const [collections, setCollections] = useState<{ id: string; title: string; count: number; visibility: string }[]>([]);
  const [admins, setAdmins] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState("");
  const [colTitle, setColTitle] = useState(""); const [colVis, setColVis] = useState<"public" | "private">("public");
  const [form, setForm] = useState<any>(null);
  const [comments, setComments] = useState<{ kind: SocialKind; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);
  const toItem = (p: MissionPost): FeedItem => ({ type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved });

  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, d] = await Promise.all([getAccount(pid), getDashboard(pid)]);
      setAcct(a.profile); setDash(d);
      setForm({ name: a.profile.name, description: a.profile.description ?? "", region: a.profile.region ?? "", countryCode: a.profile.countryCode ?? "", website: a.profile.website ?? "", allowCollabInvites: a.profile.allowCollabInvites });
      const [pub, dr, inv, cols, adm, act] = await Promise.all([
        getMyPosts("published", pid), getMyPosts("draft", pid), getInvitations(), getCollections(pid), getAdmins(pid), getActivity(pid),
      ]);
      setPosts(pub.posts.map(toItem)); setDrafts(dr.posts.map(toItem));
      setIncoming(inv.collabInvites.filter((c) => c.forProfileId === pid));
      setOutgoing(pub.posts.concat(dr.posts).flatMap((p) => p.collaborators.filter((c) => c.status === "invited").map((c) => ({ post: p, name: c.name }))));
      setCollections(cols.collections); setAdmins(adm.admins); setActivity(act.activity);
    } catch (e: any) { setError(e?.message || "You can't manage this account."); }
  }, [pid]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setError(null); setNote(null);
    try { await fn(); setNote(done); await load(); } catch (e: any) { setError(e?.message || "That didn't work."); }
  };

  if (!acct || !dash) return <View style={s.screen}><MHeader title="Manage account" />{error ? <Text style={[s.text, { padding: 24 }]}>{error}</Text> : <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} />}</View>;
  const owner = dash.myRole === "owner";
  const cards = (list: FeedItem[], setList: (f: (l: FeedItem[]) => FeedItem[]) => void) => (
    <View style={{ gap: 16 }}>{list.map((i) => (
      <MissionCard key={feedItemKey(i)} item={i} width={cardW} onComments={(k, x) => setComments({ kind: k, id: x })} onShare={setSharing}
        onPlay={(it) => router.push(`/missions/reels?start=${feedItemKey(it)}` as any)} onChange={(n) => setList((l) => l.map((x) => (feedItemKey(x) === feedItemKey(n) ? n : x)))} />
    ))}</View>
  );
  const tabs: [Tab, string][] = [["overview", "Overview"], ["posts", "Posts"], ["drafts", `Drafts${dash.drafts ? ` (${dash.drafts})` : ""}`], ["collaborations", `Collaborations${incoming.length ? ` (${incoming.length})` : ""}`],
    ["collections", "Collections"], ["admins", "Administrators"], ["activity", "Activity"], ["settings", "Settings"]];

  return (
    <View style={s.screen}>
      <MHeader title="Manage account" />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={[s.card, { borderColor: colors.accentGreen }]}>
          <TouchableOpacity style={{ flexDirection: "row", alignItems: "center", gap: 12 }} onPress={() => router.push(`/missions/profile/${pid}` as any)} accessibilityRole="button" accessibilityLabel={`${acct.name} profile`}>
            {acct.logoUrl ? <Image source={{ uri: acct.logoUrl }} style={{ width: 48, height: 48, borderRadius: 24 }} /> : (
              <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.cardBeige }}>
                <Ionicons name={acct.kind === "church" ? "home" : acct.kind === "organisation" ? "business" : "person"} size={22} color={colors.accentGreen} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.muted}>You are managing</Text>
              <Text style={s.strong}>{acct.name}{acct.verified ? " ✓" : ""}</Text>
            </View>
          </TouchableOpacity>
          <Text style={s.muted}>{ACCOUNT_KIND_LABEL[acct.kind as keyof typeof ACCOUNT_KIND_LABEL]} · you are {owner ? "the owner" : "an administrator"}</Text>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
            <AppButton label="New post" icon="add" size="sm" onPress={() => router.push(`/missions/post/new?kind=photo&profileId=${pid}` as any)} />
            <AppButton label="New project" icon="flag-outline" size="sm" variant="secondary" onPress={() => router.push(`/missions/project/new?profileId=${pid}` as any)} />
            <AppButton label="View profile" size="sm" variant="secondary" onPress={() => router.push(`/missions/profile/${pid}` as any)} />
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 12 }}>
          {tabs.map(([k, label]) => (
            <TouchableOpacity key={k} onPress={() => setTab(k)} style={[s.chip, tab === k && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
              <Text style={[s.chipText, tab === k && s.chipTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        {note ? <Text style={s.ok}>{note}</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}

        {tab === "overview" ? (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              {[["Published", dash.published], ["Drafts", dash.drafts], ["Archived", dash.archived], ["Followers", dash.followers], ["Invitations to you", dash.incomingCollabInvites], ["Invitations sent", dash.outgoingCollabInvites]].map(([k, v]) => (
                <View key={k as string} style={[s.card, { minWidth: 140, flexGrow: 1 }]}><Text style={s.title}>{v as number}</Text><Text style={s.muted}>{k}</Text></View>
              ))}
            </View>
            <MSection title="Recent activity">
              {activity.slice(0, 6).map((a) => <Text key={a.id} style={[s.text, { marginBottom: 6 }]}><Text style={s.strong}>{a.actor ?? "Someone"}</Text> {ACTION_LABEL[a.action] ?? a.action}{a.subject ? ` (${a.subject})` : ""} · {timeAgo(a.at, "ago")}</Text>)}
            </MSection>
          </>
        ) : tab === "posts" ? (
          posts.length ? cards(posts, setPosts) : <Text style={s.muted}>No published posts yet.</Text>
        ) : tab === "drafts" ? (
          drafts.length ? cards(drafts, setDrafts) : <Text style={s.muted}>No drafts. Drafts are visible only to this account's owner and administrators.</Text>
        ) : tab === "collaborations" ? (
          <>
            <MSection title="Invitations to this account">
              {incoming.length ? incoming.map((c) => (
                <View key={c.postId} style={[s.card, { marginBottom: 10 }]}>
                  <Text style={s.strong}>{c.post?.account?.name ?? "An account"} invited {acct.name} to a post</Text>
                  {c.post?.caption ? <Text style={s.text} numberOfLines={3}>{c.post.caption}</Text> : null}
                  <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
                    <AppButton label="Accept" size="sm" onPress={() => act(() => respondCollab(c.postId, pid, true), "Accepted — the post now shows both accounts.")} />
                    <AppButton label="Decline" size="sm" variant="secondary" onPress={() => act(() => respondCollab(c.postId, pid, false), "Declined.")} />
                    <AppButton label="View" size="sm" variant="secondary" onPress={() => router.push(`/missions/post/${c.postId}` as any)} />
                  </View>
                </View>
              )) : <Text style={s.muted}>No invitations waiting.</Text>}
            </MSection>
            <MSection title="Invitations sent">
              {outgoing.length ? outgoing.map((o, i) => (
                <TouchableOpacity key={o.post.id + i} style={s.row} onPress={() => router.push(`/missions/post/${o.post.id}` as any)} accessibilityRole="button">
                  <Ionicons name="time-outline" size={20} color={colors.textMuted} />
                  <View style={{ flex: 1 }}><Text style={s.strong}>{o.name}</Text><Text style={s.muted} numberOfLines={1}>{o.post.caption ?? "Post"}</Text></View>
                </TouchableOpacity>
              )) : <Text style={s.muted}>No invitations waiting for an answer.</Text>}
            </MSection>
          </>
        ) : tab === "collections" ? (
          <>
            {collections.map((c) => (
              <TouchableOpacity key={c.id} style={s.row} onPress={() => router.push(`/missions/collection/${c.id}` as any)} accessibilityRole="button">
                <Ionicons name="albums-outline" size={20} color={colors.accentGreen} />
                <View style={{ flex: 1 }}><Text style={s.strong}>{c.title}</Text><Text style={s.muted}>{c.count} posts · {c.visibility}</Text></View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ))}
            <View style={[s.card, { marginTop: 12 }]}>
              <Text style={s.strong}>New collection</Text>
              <MField label="Title" value={colTitle} onChangeText={setColTitle} maxLength={140} placeholder="e.g. Gospel Outreach in Lagos" />
              <MChoice value={colVis} onChange={setColVis} options={[{ value: "public", label: "Public" }, { value: "private", label: "Only this account's managers" }]} />
              <AppButton label="Create collection" disabled={colTitle.trim().length < 2} style={{ marginTop: 10 }} onPress={() => act(async () => { await createCollection({ profileId: pid, title: colTitle.trim(), visibility: colVis }); setColTitle(""); }, "Collection created. Add posts from a post's page.")} />
            </View>
          </>
        ) : tab === "admins" ? (
          <>
            <Text style={s.muted}>Administrators use their own P2P login to publish and manage content for {acct.name}. They can't delete or transfer the account, change its owner, or remove the owner.</Text>
            {admins.map((a) => (
              <View key={a.userId} style={s.row}>
                <Ionicons name={a.role === "owner" ? "shield-checkmark" : a.status === "invited" ? "time-outline" : "person-circle-outline"} size={22} color={a.role === "owner" ? colors.accentGreen : colors.textMid} />
                <View style={{ flex: 1 }}><Text style={s.strong}>{a.name}{a.username ? ` @${a.username}` : ""}</Text><Text style={s.muted}>{a.role === "owner" ? "Account owner" : a.status === "invited" ? "Invited — not yet accepted" : "Administrator"}</Text></View>
                {a.role !== "owner" && (owner || a.userId === user?.id) ? (
                  <TouchableOpacity onPress={() => confirm(a.userId === user?.id ? "Stop managing this account?" : "Remove administrator?", "Their access ends straight away. Everything they did stays in the activity history.",
                    () => act(async () => { await removeAdmin(pid, a.userId); if (a.userId === user?.id) router.back(); }, "Access removed."))} accessibilityRole="button" accessibilityLabel={`Remove ${a.name}`}>
                    <Ionicons name="close-circle-outline" size={22} color={colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
            {owner ? (
              <View style={[s.card, { marginTop: 12 }]}>
                <Text style={s.strong}>Invite an administrator</Text>
                <MField label="Their P2P username" value={adminUser} onChangeText={setAdminUser} autoCapitalize="none" placeholder="@username" help="They accept the invitation in their own P2P account." />
                <AppButton label="Send invitation" disabled={!adminUser.trim()} style={{ marginTop: 10 }} onPress={() => act(async () => { await inviteAdmin(pid, adminUser.trim()); setAdminUser(""); }, "Invitation sent.")} />
              </View>
            ) : null}
          </>
        ) : tab === "activity" ? (
          activity.length ? activity.map((a) => (
            <View key={a.id} style={s.row}>
              <Ionicons name="time-outline" size={18} color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={s.text}><Text style={s.strong}>{a.actor ?? "Someone"}</Text> {ACTION_LABEL[a.action] ?? a.action}{a.subject ? ` (${a.subject})` : ""}</Text>
                <Text style={s.muted}>{new Date(a.at).toLocaleString()}</Text>
              </View>
              {a.postId ? <TouchableOpacity onPress={() => router.push(`/missions/post/${a.postId}` as any)} accessibilityRole="button" accessibilityLabel="Open post"><Ionicons name="open-outline" size={18} color={colors.textMid} /></TouchableOpacity> : null}
            </View>
          )) : <Text style={s.muted}>No activity yet.</Text>
        ) : form ? (
          <>
            <View style={{ alignItems: "center", gap: 8, marginTop: 8 }}>
              <TouchableOpacity onPress={() => router.push(`/missions/profile/${pid}` as any)} accessibilityRole="button" accessibilityLabel={`${acct.name} profile`}>
                {acct.logoUrl ? <Image source={{ uri: acct.logoUrl }} style={{ width: 96, height: 96, borderRadius: 48 }} /> : (
                  <View style={{ width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center", backgroundColor: colors.cardBeige }}>
                    <Ionicons name={acct.kind === "church" ? "home" : acct.kind === "organisation" ? "business" : "person"} size={38} color={colors.accentGreen} />
                  </View>
                )}
              </TouchableOpacity>
              <AppButton label={acct.logoUrl ? "Change profile picture" : "Add a profile picture"} icon="image-outline" size="sm" variant="secondary"
                onPress={() => act(async () => {
                  const asset = await pickSquareImage(); if (!asset || !user) return;
                  const path = await uploadMissionLogo(user.id, pid, asset);
                  await updateAccount(pid, { logoPath: path });
                }, "Profile picture updated.")} />
            </View>
            <MField label="Name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} maxLength={120} />
            <MField label="About" value={form.description} onChangeText={(v) => setForm({ ...form, description: v })} multiline maxLength={2000} />
            <MField label="Region" value={form.region} onChangeText={(v) => setForm({ ...form, region: v })} maxLength={80} />
            <MField label="Country code" value={form.countryCode} onChangeText={(v) => setForm({ ...form, countryCode: v.toUpperCase().slice(0, 2) })} maxLength={2} autoCapitalize="characters" />
            <MField label="Website" value={form.website} onChangeText={(v) => setForm({ ...form, website: v })} autoCapitalize="none" maxLength={200} />
            <View style={[s.option, { marginTop: 16 }]}>
              <View style={{ flex: 1 }}><Text style={s.optionLabel}>Accept collaboration invitations</Text><Text style={s.help}>When off, nobody can invite this account to their posts.</Text></View>
              <Switch value={form.allowCollabInvites} onValueChange={(v) => setForm({ ...form, allowCollabInvites: v })} accessibilityLabel="Accept collaboration invitations" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
            </View>
            <AppButton label="Save settings" style={{ marginTop: 16 }} onPress={() => act(() => updateAccount(pid, form), "Saved.")} />
            {owner && acct.kind !== "individual" && !acct.verified ? (
              <MSection title="Verification">
                <Text style={s.muted}>{acct.verification === "pending" ? "Your request is with the P2P team." : "Ask P2P to verify this church or organisation. Until then the profile is shown as not verified."}</Text>
                {acct.verification !== "pending" ? <AppButton label="Request verification" variant="secondary" style={{ marginTop: 10 }} onPress={() => act(() => requestVerification(pid), "Request sent to P2P.")} /> : null}
              </MSection>
            ) : null}
            <Text style={[s.muted, { marginTop: 20 }]}>Deleting or transferring this account is not available here. Contact P2P for ownership changes.</Text>
          </>
        ) : null}
      </ScrollView>
      <CommentsSheet target={comments} onClose={() => setComments(null)} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}
