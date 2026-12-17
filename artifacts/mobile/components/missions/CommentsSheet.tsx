import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, Modal, TouchableOpacity, FlatList, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { timeAgo } from "@/lib/timeFormat";
import { getSocial, comment, removeComment, likeComment, type SocialKind, type SocialComment } from "@/lib/missionsNetApi";
import { reportMissionContent } from "@/lib/missionReports";
import { confirmAction, showAlert } from "@/lib/alerts";

// Comments, Instagram-style (owner 2026-12-12: "when you click the button it should open all comments and you can see
// all other people's comments too"). A sheet with every comment (name, photo, time, likes), a heart on each comment,
// delete for your own (and for the posting account's owner/administrators on their own posts), and the composer at the
// bottom. The server decides who may see, write and remove.

export default function CommentsSheet({ target, onClose, onCountChange }: {
  target: { kind: SocialKind; id: string } | null;
  onClose: () => void;
  onCountChange?: (kind: SocialKind, id: string, count: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  // Tap a picture or name → that person's P2P profile (owner 2026-12-12).
  const openPerson = (u?: string | null) => { if (u) { onClose(); router.push(`/profile/${u}` as any); } };
  const s = makeStyles(colors);
  const [items, setItems] = useState<SocialComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [allowed, setAllowed] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!target) return;
    setLoading(true); setError(null);
    try {
      const r = await getSocial(target.kind, target.id);
      setEnabled(r.enabled); setAllowed(r.commentsEnabled !== false); setItems(r.comments ?? []);
      onCountChange?.(target.kind, target.id, (r.comments ?? []).length);
    } catch { setError("Comments couldn't load. Please try again."); }
    finally { setLoading(false); }
  }, [target?.kind, target?.id]);
  useEffect(() => { setItems([]); setText(""); void load(); }, [load]);

  async function send() {
    if (!target || !text.trim() || sending) return;
    setSending(true); setError(null);
    try { await comment(target.kind, target.id, text.trim()); setText(""); await load(); }
    catch (e: any) { setError(e?.message || "Your comment didn't post. Please try again."); }
    finally { setSending(false); }
  }
  async function toggleLike(c: SocialComment) {
    const on = !c.iLike;
    setItems((prev) => prev.map((x) => (x.id === c.id ? { ...x, iLike: on, likeCount: x.likeCount + (on ? 1 : -1) } : x)));
    try { await likeComment(c.id, on); } catch { void load(); }
  }
  async function remove(c: SocialComment) {
    try { await removeComment(c.id); await load(); } catch { setError("Couldn't delete that comment."); }
  }

  return (
    <Modal visible={!!target} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={s.overlay} activeOpacity={1} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close comments" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.sheetWrap} pointerEvents="box-none">
        <View style={[s.sheet, { paddingBottom: insets.bottom + 8 }]}>
          <View style={s.handle} />
          <View style={s.head}>
            <Text style={s.title} accessibilityRole="header">Comments{items.length ? ` · ${items.length}` : ""}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={22} color={colors.textDark} /></TouchableOpacity>
          </View>
          {loading && !items.length ? <ActivityIndicator color={colors.accentGreen} style={{ marginVertical: 30 }} /> : (
            <FlatList
              data={items}
              keyExtractor={(c) => c.id}
              style={{ flexGrow: 0, maxHeight: 520 }}
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }}
              ListEmptyComponent={<Text style={s.empty}>{enabled ? "No comments yet. Start the conversation." : "Comments aren't available yet."}</Text>}
              renderItem={({ item: c }) => (
                <View style={s.row}>
                  <TouchableOpacity disabled={!c.authorUsername} onPress={() => openPerson(c.authorUsername)} accessibilityRole="button" accessibilityLabel={`${c.authorName} profile`}>
                    {c.authorPhoto ? <Image source={{ uri: c.authorPhoto }} style={s.avatar} /> : (
                      <View style={[s.avatar, s.avatarFallback]}><Text style={s.avatarText}>{(c.authorName || "?").charAt(0).toUpperCase()}</Text></View>
                    )}
                  </TouchableOpacity>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={s.meta}><Text style={s.name} onPress={() => openPerson(c.authorUsername)}>{c.isMine ? "You" : c.authorName}</Text>  {timeAgo(c.createdAt, "ago")}</Text>
                    <Text style={s.body}>{c.body}</Text>
                    <View style={s.rowActions}>
                      {c.likeCount ? <Text style={s.small}>{c.likeCount} {c.likeCount === 1 ? "like" : "likes"}</Text> : null}
                      {c.canRemove ? (
                        <TouchableOpacity onPress={() => remove(c)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Delete comment"><Text style={s.small}>Delete</Text></TouchableOpacity>
                      ) : null}
                      {!c.isMine ? (
                        <TouchableOpacity hitSlop={8} accessibilityRole="button" accessibilityLabel="Report comment"
                          onPress={() => confirmAction("Report this comment?", "P2P's moderators will review it.", async () => {
                            const err = await reportMissionContent("mission_comment", c.id, "inappropriate");
                            showAlert(err ? "Couldn't send report" : "Reported", err ?? "Thank you. P2P's moderators will review this comment.");
                          }, { confirmLabel: "Report", destructive: true })}><Text style={s.small}>Report</Text></TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                  <TouchableOpacity onPress={() => toggleLike(c)} hitSlop={10} style={s.heart} accessibilityRole="button" accessibilityState={{ selected: c.iLike }}
                    accessibilityLabel={c.iLike ? "Unlike comment" : "Like comment"}>
                    <Ionicons name={c.iLike ? "heart" : "heart-outline"} size={16} color={c.iLike ? colors.accentGreen : colors.textMuted} />
                  </TouchableOpacity>
                </View>
              )}
            />
          )}
          {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          {enabled && allowed ? (
            <View style={s.composer}>
              <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Add a comment…" placeholderTextColor={colors.textMuted}
                multiline maxLength={1000} accessibilityLabel="Add a comment" />
              <TouchableOpacity onPress={send} disabled={!text.trim() || sending} accessibilityRole="button" accessibilityLabel="Post comment" style={s.post}>
                {sending ? <ActivityIndicator color={colors.accentGreen} /> : <Text style={[s.postText, !text.trim() && { opacity: 0.4 }]}>Post</Text>}
              </TouchableOpacity>
            </View>
          ) : enabled ? <Text style={s.empty}>Comments are turned off for this post.</Text> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" },
    sheetWrap: { flex: 1, justifyContent: "flex-end" },
    sheet: { backgroundColor: c.lightCream, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "88%", width: "100%", maxWidth: 720, alignSelf: "center" },
    handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: c.borderBeige, marginTop: 8 },
    head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    title: { fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold" },
    empty: { fontSize: 14, color: c.textMuted, fontFamily: "Inter_400Regular", textAlign: "center", paddingVertical: 28, paddingHorizontal: 16 },
    row: { flexDirection: "row", gap: 12, paddingVertical: 12 },
    avatar: { width: 34, height: 34, borderRadius: 17 },
    avatarFallback: { backgroundColor: withAlpha(c.accentGreen, 0.15), alignItems: "center", justifyContent: "center" },
    avatarText: { fontSize: 14, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold" },
    meta: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular" },
    name: { color: c.textDark, fontFamily: "Inter_600SemiBold" },
    body: { fontSize: 14.5, lineHeight: 20, color: c.textDark, fontFamily: "Inter_400Regular" },
    rowActions: { flexDirection: "row", gap: 16 },
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_600SemiBold" },
    heart: { paddingTop: 4, width: 28, alignItems: "center" },
    error: { fontSize: 13, color: c.textDark, fontFamily: "Inter_500Medium", paddingHorizontal: 16, paddingBottom: 6 },
    composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.borderBeige },
    input: { flex: 1, minHeight: 42, maxHeight: 120, borderRadius: 21, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, paddingHorizontal: 16, paddingVertical: 10, fontSize: 15, color: c.textDark, fontFamily: "Inter_400Regular" },
    post: { minHeight: 42, justifyContent: "center", paddingHorizontal: 6 },
    postText: { fontSize: 15, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold" },
  });
}
