import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform, Alert } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import * as Haptics from "expo-haptics";
import { useAuth, supabase } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
import { timeAgo } from "@/lib/timeFormat";
import { prayerPalette, PRAYER_READING_WIDTH, type PrayerPalette } from "@/components/prayer/prayerPalette";
import { VIS_ICON, visibilityLabel } from "@/components/prayer/RequestCard";
import {
  getPrayerRequest, setPraying, listRequestComments, addRequestComment, deleteRequestComment, deletePrayerRequest,
  setRequestProgress, savePrayerRequest, requestsV2, visibilitySummary, type PrayerRequestItem, type PrayerRequestComment,
} from "@/lib/prayerRequestsApi";

// One prayer request (owner brief 2026-12-12 parts 2–3). Read fresh from the server every time it is shown, so a
// request that was narrowed, withdrawn or deleted is gone at once — also from old links and notifications.
//   • Everyone who can see it: "I'm praying" (one per person, can be undone), encouragement, report.
//   • The person who asked: who can see it, edit, stop sharing (make private), delete, and an optional update or
//     testimony — never an "answered" label, never required.
// No chat here: a longer conversation belongs in Messages.

export default function PrayerRequestScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { profile } = useAuth();
  const { reportContent } = useData();
  const { colors } = useTheme();
  const p = prayerPalette(colors);
  const s = makeStyles(p);
  const { id } = useLocalSearchParams<{ id: string }>();
  const postId = String(id ?? "");

  const [item, setItem] = useState<PrayerRequestItem | null>(null);
  const [comments, setComments] = useState<PrayerRequestComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [v2, setV2] = useState(false);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [update, setUpdate] = useState("");
  const [editingUpdate, setEditingUpdate] = useState(false);
  const [savingUpdate, setSavingUpdate] = useState(false);

  const load = useCallback(async () => {
    if (!profile?.id || !/^[0-9a-f-]{36}$/i.test(postId)) { setLoading(false); return; }
    setFailed(false);
    try {
      const [r, ok] = await Promise.all([getPrayerRequest(postId, profile.id), requestsV2()]);
      setV2(ok);
      setItem(r);
      setUpdate(r?.progressNote ?? "");
      setComments(r ? await listRequestComments(postId, profile.id) : []);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [postId, profile?.id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function togglePraying() {
    if (!item || !profile?.id) return;
    const on = !item.iAmPraying;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setItem({ ...item, iAmPraying: on });
    try {
      await setPraying(item.id, profile.id, on);
      if (on) void supabase.from("p2p_user_activity_events").insert({ user_id: profile.id, event_type: "prayer_offered", metadata: { prayer_id: item.id, recipient_id: item.authorId } });
    } catch {
      setItem((cur) => (cur ? { ...cur, iAmPraying: !on } : cur));
    }
  }

  async function sendComment() {
    if (!item || !profile?.id || !comment.trim()) return;
    setSending(true);
    try {
      await addRequestComment(item.id, profile.id, comment);
      setComment("");
      setComments(await listRequestComments(item.id, profile.id));
    } catch {
      showAlert(t("prayer.v2.couldNotSend"), t("prayer.v2.tryAgainLater"));
    } finally {
      setSending(false);
    }
  }

  function confirm(title: string, message: string, label: string, action: () => Promise<void>) {
    if (Platform.OS === "web") {
      // eslint-disable-next-line no-alert
      if (typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`)) void action();
      return;
    }
    Alert.alert(title, message, [{ text: t("prayer.v2.cancel"), style: "cancel" }, { text: label, style: "destructive", onPress: () => void action() }]);
  }

  const report = (kind: "prayer_post" | "prayer_comment", contentId: string) =>
    confirm(t("prayer.reportTitle"), t("prayer.reportMessage"), t("prayer.report"), async () => {
      const err = await reportContent(kind, contentId, kind === "prayer_post" ? "Reported from a prayer request" : "Reported from encouragement on a prayer request");
      showAlert(err ? t("prayer.couldntSendReport") : t("prayer.reported"), err || t("prayer.reportedMessage"));
    });

  const removeRequest = () => confirm(t("prayer.v2.deleteTitle"), t("prayer.v2.deleteMessage"), t("prayer.v2.delete"), async () => {
    try { await deletePrayerRequest(postId); router.back(); } catch { showAlert(t("prayer.v2.couldNotDelete"), t("prayer.v2.tryAgainLater")); }
  });

  const stopSharing = () => confirm(t("prayer.v2.stopSharingTitle"), t("prayer.v2.stopSharingMessage"), t("prayer.v2.stopSharing"), async () => {
    if (!item || !profile?.id) return;
    try {
      await savePrayerRequest({ id: item.id, title: item.title, body: item.body, visibility: "private", isAnonymous: false, memberIds: [], groupIds: [],
        notifyPraying: item.notifyPraying ?? true, notifyComments: item.notifyComments ?? true }, profile.id);
      await load();
    } catch { showAlert(t("prayer.v2.saveFailed"), t("prayer.v2.tryAgainLater")); }
  });

  async function saveUpdate(text: string) {
    if (!item) return;
    setSavingUpdate(true);
    try { await setRequestProgress(item.id, text); setEditingUpdate(false); await load(); }
    catch { showAlert(t("prayer.v2.saveFailed"), t("prayer.v2.tryAgainLater")); }
    finally { setSavingUpdate(false); }
  }

  const topBar = (
    <View style={[s.topBar, { paddingTop: insets.top + 8 }]}>
      <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.back")} style={s.iconBtn}>
        <Ionicons name="arrow-back" size={22} color={p.text} />
      </TouchableOpacity>
      <Text style={s.topTitle}>{t("prayer.v2.prayerRequest")}</Text>
      {item && !item.isMine ? (
        <TouchableOpacity onPress={() => report("prayer_post", item.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.reportRequest")} style={s.iconBtn}>
          <Ionicons name="flag-outline" size={19} color={p.muted} />
        </TouchableOpacity>
      ) : <View style={{ width: 40 }} />}
    </View>
  );

  if (loading) return <View style={s.screen}>{topBar}<ActivityIndicator color={p.accent} style={{ marginTop: 40 }} /></View>;
  if (failed || !item) {
    return (
      <View style={s.screen}>
        {topBar}
        <View style={s.center}>
          <Ionicons name={failed ? "cloud-offline-outline" : "lock-closed-outline"} size={28} color={p.muted} />
          <Text style={s.centerText}>{failed ? t("prayer.v2.loadFailed") : t("prayer.v2.notAvailable")}</Text>
          <AppButton label={failed ? t("prayer.v2.tryAgain") : t("prayer.v2.back")} variant="secondary" onPress={() => (failed ? (setLoading(true), void load()) : router.back())} />
        </View>
      </View>
    );
  }

  const who = item.isMine ? t("prayer.v2.you") : item.authorName;
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {topBar}
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        <View style={s.reading}>
          <Text style={s.meta}><Text style={s.who}>{who}</Text> · {timeAgo(item.createdAt, "ago")}</Text>
          {!item.isMine && item.sharedGroups?.length ? <Text style={s.context}>{t("prayer.v2.sharedWithGroup", { name: item.sharedGroups.join(", ") })}</Text>
            : !item.isMine && item.visibility === "selected" ? <Text style={s.context}>{t("prayer.v2.sharedWithYou")}</Text> : null}
          {item.title ? <Text style={s.title} accessibilityRole="header">{item.title}</Text> : null}
          <Text style={s.body} selectable>{item.body}</Text>

          {item.progressNote && !editingUpdate ? (
            <View style={s.update}>
              <Text style={s.updateLabel}>{t("prayer.v2.updateLabel")}{item.progressUpdatedAt ? ` · ${timeAgo(item.progressUpdatedAt, "ago")}` : ""}</Text>
              <Text style={s.updateText} selectable>{item.progressNote}</Text>
            </View>
          ) : null}

          {item.isMine ? (
            <View style={s.ownerBox}>
              <View style={s.ownerRow}>
                <Ionicons name={VIS_ICON[item.visibility] ?? "earth-outline"} size={18} color={p.accent} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.ownerTitle}>{visibilityLabel(t, item.visibility)}</Text>
                  <Text style={s.ownerHelp}>{visibilitySummary(t, item)}</Text>
                </View>
              </View>
              <Text style={s.ownerHelp}>
                {item.visibility === "private" ? t("prayer.v2.privateCountNote") : item.prayingCount ? t("prayer.v2.peoplePraying", { count: item.prayingCount }) : t("prayer.v2.noOnePrayingYet")}
              </Text>
              <View style={s.ownerActions}>
                {v2 ? <AppButton label={t("prayer.v2.edit")} icon="create-outline" variant="secondary" size="sm" onPress={() => router.push(`/prayer/request/new?id=${item.id}` as any)} /> : null}
                {v2 && item.visibility !== "private" ? <AppButton label={t("prayer.v2.stopSharing")} icon="lock-closed-outline" variant="secondary" size="sm" onPress={stopSharing} /> : null}
                <AppButton label={t("prayer.v2.delete")} icon="trash-outline" variant="secondary" size="sm" onPress={removeRequest} />
              </View>
              {v2 ? (
                editingUpdate ? (
                  <View style={{ gap: 8 }}>
                    <TextInput style={[s.input, { minHeight: 90 }]} value={update} onChangeText={setUpdate} multiline textAlignVertical="top" maxLength={2000}
                      placeholder={t("prayer.v2.updatePlaceholder")} placeholderTextColor={p.muted} accessibilityLabel={t("prayer.v2.shareUpdate")} />
                    <View style={s.ownerActions}>
                      <AppButton label={t("prayer.v2.saveUpdate")} size="sm" loading={savingUpdate} disabled={!update.trim()} onPress={() => saveUpdate(update)} />
                      {item.progressNote ? <AppButton label={t("prayer.v2.removeUpdate")} size="sm" variant="secondary" onPress={() => saveUpdate("")} /> : null}
                      <AppButton label={t("prayer.v2.cancel")} size="sm" variant="secondary" onPress={() => { setUpdate(item.progressNote ?? ""); setEditingUpdate(false); }} />
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity style={s.linkRow} onPress={() => setEditingUpdate(true)} accessibilityRole="button">
                    <Ionicons name="sparkles-outline" size={16} color={p.accent} />
                    <Text style={s.linkText}>{item.progressNote ? t("prayer.v2.editUpdate") : t("prayer.v2.shareUpdate")}</Text>
                  </TouchableOpacity>
                )
              ) : null}
            </View>
          ) : (
            <TouchableOpacity onPress={togglePraying} style={[s.prayBtn, item.iAmPraying && s.prayBtnOn]} accessibilityRole="button"
              accessibilityState={{ selected: item.iAmPraying }} accessibilityLabel={item.iAmPraying ? t("prayer.v2.prayingUndoA11y") : t("prayer.v2.imPraying")}>
              <Ionicons name={item.iAmPraying ? "checkmark" : "hand-left-outline"} size={18} color={item.iAmPraying ? p.onAccent : p.accent} />
              <Text style={[s.prayText, item.iAmPraying && { color: p.onAccent }]}>{item.iAmPraying ? t("prayer.v2.prayingTapToUndo") : t("prayer.v2.imPraying")}</Text>
            </TouchableOpacity>
          )}

          {item.visibility !== "private" ? (
            <View style={s.comments}>
              <Text style={s.section} accessibilityRole="header">{t("prayer.v2.encouragementTitle")}</Text>
              {comments.length === 0 ? <Text style={s.ownerHelp}>{t("prayer.v2.noEncouragementYet")}</Text> : comments.map((c) => (
                <View key={c.id} style={s.comment}>
                  <View style={s.commentHead}>
                    <Text style={s.commentWho}>{c.isMine ? t("prayer.v2.you") : c.authorName}<Text style={s.commentTime}> · {timeAgo(c.createdAt, "ago")}</Text></Text>
                    {c.isMine ? (
                      <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.deleteComment")}
                        onPress={() => confirm(t("prayer.v2.deleteComment"), t("prayer.v2.deleteCommentMessage"), t("prayer.v2.delete"), async () => { await deleteRequestComment(c.id).catch(() => {}); await load(); })}>
                        <Ionicons name="trash-outline" size={15} color={p.muted} />
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.reportComment")} onPress={() => report("prayer_comment", c.id)}>
                        <Ionicons name="flag-outline" size={15} color={p.muted} />
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={s.commentBody} selectable>{c.body}</Text>
                </View>
              ))}
              <View style={s.composer}>
                <TextInput style={[s.input, { flex: 1 }]} value={comment} onChangeText={setComment} maxLength={1000} multiline
                  placeholder={t("prayer.v2.encouragePlaceholder")} placeholderTextColor={p.muted} accessibilityLabel={t("prayer.v2.encouragePlaceholder")} />
                <TouchableOpacity onPress={sendComment} disabled={sending || !comment.trim()} style={[s.send, (!comment.trim() || sending) && { opacity: 0.5 }]}
                  accessibilityRole="button" accessibilityLabel={t("prayer.v2.send")}>
                  {sending ? <ActivityIndicator size="small" color={p.onAccent} /> : <Ionicons name="send" size={17} color={p.onAccent} />}
                </TouchableOpacity>
              </View>
              <Text style={s.note}>{t("prayer.v2.messagesNote")}</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(p: PrayerPalette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: p.bg },
    topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: p.border },
    iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    topTitle: { flex: 1, textAlign: "center", fontSize: 16, color: p.text, fontFamily: "Inter_700Bold" },
    center: { alignItems: "center", gap: 14, padding: 32 },
    centerText: { fontSize: 15, lineHeight: 22, color: p.text, fontFamily: "Inter_400Regular", textAlign: "center" },
    content: { paddingHorizontal: 20, paddingTop: 18 },
    reading: { width: "100%", maxWidth: PRAYER_READING_WIDTH, alignSelf: "center" },
    meta: { fontSize: 13, color: p.muted, fontFamily: "Inter_400Regular" },
    who: { color: p.text, fontFamily: "Inter_600SemiBold" },
    context: { fontSize: 13, color: p.muted, fontFamily: "Inter_500Medium", marginTop: 4 },
    title: { fontSize: 22, lineHeight: 28, color: p.text, fontFamily: "Inter_700Bold", marginTop: 12 },
    body: { fontSize: 16, lineHeight: 25, color: p.text, fontFamily: "Inter_400Regular", marginTop: 10 },
    update: { marginTop: 16, borderLeftWidth: 3, borderLeftColor: p.accentLine, paddingLeft: 12, gap: 4 },
    updateLabel: { fontSize: 12, color: p.accent, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },
    updateText: { fontSize: 15, lineHeight: 22, color: p.text, fontFamily: "Inter_400Regular" },
    ownerBox: { marginTop: 22, padding: 16, borderRadius: 16, backgroundColor: p.card, borderWidth: 1, borderColor: p.border, gap: 12 },
    ownerRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
    ownerTitle: { fontSize: 15, color: p.text, fontFamily: "Inter_600SemiBold" },
    ownerHelp: { fontSize: 13.5, lineHeight: 19, color: p.muted, fontFamily: "Inter_400Regular" },
    ownerActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    linkRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 },
    linkText: { fontSize: 14, color: p.accent, fontFamily: "Inter_600SemiBold" },
    prayBtn: { marginTop: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: p.accentLine, backgroundColor: p.accentSoft },
    prayBtnOn: { backgroundColor: p.accent, borderColor: p.accent },
    prayText: { fontSize: 15, color: p.accent, fontFamily: "Inter_600SemiBold" },
    comments: { marginTop: 28, gap: 10 },
    section: { fontSize: 13, color: p.muted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7 },
    comment: { padding: 14, borderRadius: 14, backgroundColor: p.card, borderWidth: 1, borderColor: p.border, gap: 6 },
    commentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    commentWho: { flexShrink: 1, fontSize: 13.5, color: p.text, fontFamily: "Inter_600SemiBold" },
    commentTime: { color: p.muted, fontFamily: "Inter_400Regular" },
    commentBody: { fontSize: 14.5, lineHeight: 21, color: p.text, fontFamily: "Inter_400Regular" },
    composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 4 },
    input: { borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.input, color: p.text, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, fontFamily: "Inter_400Regular" },
    send: { width: 44, height: 44, borderRadius: 22, backgroundColor: p.accent, alignItems: "center", justifyContent: "center" },
    note: { fontSize: 12.5, lineHeight: 18, color: p.muted, fontFamily: "Inter_400Regular" },
  });
}
