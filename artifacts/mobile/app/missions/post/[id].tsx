import React, { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, useWindowDimensions, Alert, Platform } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { MHeader, MField, MSection, useMissionStyles } from "@/components/missions/ui";
import MissionCard, { feedItemKey, type FeedItem } from "@/components/missions/MissionCard";
import CommentsSheet from "@/components/missions/CommentsSheet";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import {
  getPost, updatePost, removePost, inviteCollaborators, removeCollaborator, searchAccounts, getMyAccounts, getCollections, addToCollection,
  ACCOUNT_KIND_LABEL, type MissionAccount, type MissionPost, type SocialKind,
} from "@/lib/missionsNetApi";

// One mission post. Everyone who may see it: the card with like / comment / share / save. The posting account's
// owner and administrators: publish a draft, edit the caption, archive / restore, remove, add to a collection, and
// manage collaborators (invite more, see who is invited/accepted, remove). A collaborating account can leave.

function confirm(title: string, msg: string, ok: () => void) {
  if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`${title}\n\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Yes", style: "destructive", onPress: ok }]);
}

export default function MissionPostScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const { width } = useWindowDimensions();
  const cardW = Math.min(width, 720) - 32;
  const [post, setPost] = useState<MissionPost | null>(null);
  const [item, setItem] = useState<FeedItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<MissionAccount[]>([]);
  const [myIds, setMyIds] = useState<Set<string>>(new Set());
  const [collections, setCollections] = useState<{ id: string; title: string }[]>([]);
  const [comments, setComments] = useState<{ kind: SocialKind; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await getPost(String(id));
      setPost(r.post); setCaption(r.post.caption ?? "");
      setItem({ type: "post", post: r.post, likeCount: r.post.likeCount, iLike: r.post.iLike, commentCount: r.post.commentCount, saved: r.post.saved });
      const acc = await getMyAccounts().catch(() => ({ accounts: [] as MissionAccount[] }));
      setMyIds(new Set(acc.accounts.filter((a) => a.role === "owner" || a.role === "admin").map((a) => a.id)));
      if (r.post.canManage && r.post.account) setCollections((await getCollections(r.post.account.id).catch(() => ({ collections: [] as any[] }))).collections);
    } catch (e: any) { setError(e?.message || "This post isn't available."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => searchAccounts(q.trim(), true).then((r) => setFound(r.profiles.filter((p) => p.id !== post?.account?.id && !post?.collaborators.some((c) => c.id === p.id)))).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q, post]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setError(null); setNote(null);
    try { await fn(); setNote(done); await load(); } catch (e: any) { setError(e?.message || "That didn't work."); }
  };

  if (error && !post) return <View style={s.screen}><MHeader title="Post" /><Text style={[s.text, { padding: 24 }]}>{error}</Text></View>;
  if (!post || !item) return <View style={s.screen}><MHeader title="Post" /><ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /></View>;
  const myCollab = post.collaborators.find((c) => myIds.has(c.id) && c.status === "accepted");

  return (
    <View style={s.screen}>
      <MHeader title={post.status === "draft" ? "Draft" : "Post"} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <MissionCard item={item} width={cardW} onComments={(k, pid) => setComments({ kind: k, id: pid })} onShare={setSharing}
          onPlay={(it) => router.push(`/missions/reels?start=${feedItemKey(it)}` as any)} onChange={setItem} />
        {note ? <Text style={s.ok}>{note}</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}

        {post.canManage ? (
          <>
            {post.publishedBy ? <Text style={[s.muted, { marginTop: 10 }]}>Published by {post.publishedBy} for {post.account?.name}.</Text> : null}
            <MSection title="Manage">
              <View style={{ gap: 10 }}>
                {post.status === "draft" ? <AppButton label="Publish now" icon="send" onPress={() => act(() => updatePost(post.id, { action: "publish" }), "Published.")} /> : null}
                {editing ? (
                  <>
                    <MField label="Caption" value={caption} onChangeText={setCaption} multiline maxLength={2200} />
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <AppButton label="Save" onPress={() => act(async () => { await updatePost(post.id, { caption }); setEditing(false); }, "Saved.")} style={{ flex: 1 }} />
                      <AppButton label="Cancel" variant="secondary" onPress={() => { setEditing(false); setCaption(post.caption ?? ""); }} style={{ flex: 1 }} />
                    </View>
                  </>
                ) : <AppButton label="Edit caption" icon="create-outline" variant="secondary" onPress={() => setEditing(true)} />}
                {post.status === "published" ? <AppButton label="Archive (hide, keep)" icon="archive-outline" variant="secondary" onPress={() => act(() => updatePost(post.id, { action: "archive" }), "Archived — hidden from feeds and kept.")} /> : null}
                {post.status === "archived" ? <AppButton label="Restore" icon="refresh-outline" variant="secondary" onPress={() => act(() => updatePost(post.id, { action: "unarchive" }), "Restored.")} /> : null}
                <AppButton label="Remove post" icon="trash-outline" variant="secondary" onPress={() => confirm("Remove this post?", "It disappears for everyone. The account's activity history keeps a record.", () => act(async () => { await removePost(post.id); router.back(); }, "Removed."))} />
              </View>
            </MSection>

            {collections.length && post.status === "published" ? (
              <MSection title="Add to a collection">
                <View style={s.chips}>
                  {collections.map((c) => (
                    <TouchableOpacity key={c.id} style={s.chip} onPress={() => act(() => addToCollection(c.id, post.id), `Added to "${c.title}".`)} accessibilityRole="button">
                      <Text style={s.chipText}>+ {c.title}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </MSection>
            ) : null}

            <MSection title="Collaborators">
              {post.collaborators.length ? post.collaborators.map((c) => (
                <View key={c.id} style={s.row}>
                  <Ionicons name={c.status === "accepted" ? "checkmark-circle" : "time-outline"} size={20} color={c.status === "accepted" ? colors.accentGreen : colors.textMuted} />
                  <View style={{ flex: 1 }}><Text style={s.strong}>{c.name}</Text><Text style={s.muted}>{ACCOUNT_KIND_LABEL[c.kind]} · {c.status === "accepted" ? "Collaborating" : "Invitation sent"}</Text></View>
                  <TouchableOpacity onPress={() => confirm("Remove collaborator?", `${c.name} will no longer appear on this post. The post stays.`, () => act(() => removeCollaborator(post.id, c.id), "Collaborator removed."))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${c.name}`}>
                    <Ionicons name="close-circle-outline" size={22} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>
              )) : <Text style={s.muted}>No collaborators yet.</Text>}
              <MField label="Invite another account" value={q} onChangeText={setQ} placeholder="Church, ministry or missionary" />
              {found.slice(0, 6).map((a) => (
                <TouchableOpacity key={a.id} style={s.row} onPress={() => act(async () => { await inviteCollaborators(post.id, [a.id]); setQ(""); }, `Invitation sent to ${a.name}.`)} accessibilityRole="button">
                  <Ionicons name="add-circle-outline" size={20} color={colors.accentGreen} />
                  <View style={{ flex: 1 }}><Text style={s.strong}>{a.name}</Text><Text style={s.muted}>{ACCOUNT_KIND_LABEL[a.kind]}</Text></View>
                </TouchableOpacity>
              ))}
            </MSection>
          </>
        ) : myCollab ? (
          <MSection title="Your collaboration">
            <Text style={s.muted}>{myCollab.name} appears on this post as a collaborator.</Text>
            <AppButton label="Leave this collaboration" icon="exit-outline" variant="secondary" style={{ marginTop: 10 }}
              onPress={() => confirm("Leave this collaboration?", "Your account will no longer appear on this post. The post stays.", () => act(() => removeCollaborator(post.id, myCollab.id), "You left the collaboration."))} />
          </MSection>
        ) : null}
      </ScrollView>
      <CommentsSheet target={comments} onClose={() => setComments(null)} onCountChange={(_k, _id, n) => setItem((x) => (x ? { ...x, commentCount: n } : x))} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}
