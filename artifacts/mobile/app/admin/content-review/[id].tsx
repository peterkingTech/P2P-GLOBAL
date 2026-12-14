import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Platform, Alert } from "react-native";
import { useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { AppButton } from "@/components/ui";
import { withAlpha } from "@/lib/colorUtils";
import {
  adminGetReview, adminUpdateReview, adminInvite, adminRevoke, adminUpdateFeedback, adminSearchContent, adminSearchPeople,
  feedbackCategoryLabel, FEEDBACK_CATEGORIES, LEVEL_LABEL, REVIEW_STATUS_LABEL, type ReviewStatus,
} from "@/lib/contentReviewApi";

// Admin → Content Reviews → one review (brief 2026-12-14 §15–18). Status actions, content (add / remove), reviewers
// (invite, see progress, revoke), feedback (filter by reviewer / type / part / status, compare by part, mark
// addressed or not applied, private note) and the history. Suggestions are never applied automatically — content is
// changed only through the existing content tools.

function confirm(title: string, msg: string, ok: () => void) {
  if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`${title}\n\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Yes", onPress: ok }]);
}
const ACTIONS: { action: string; label: string; from: ReviewStatus[]; icon: any }[] = [
  { action: "send", label: "Send invitations", from: ["draft"], icon: "send" },
  { action: "changes_required", label: "Changes required", from: ["awaiting_review", "in_review", "feedback_submitted", "reviewed"], icon: "construct-outline" },
  { action: "reviewed", label: "Mark reviewed", from: ["awaiting_review", "in_review", "feedback_submitted", "changes_required"], icon: "checkmark-done" },
  { action: "reopen", label: "Reopen", from: ["reviewed", "changes_required", "closed", "expired"], icon: "refresh" },
  { action: "close", label: "Close review", from: ["draft", "awaiting_review", "in_review", "feedback_submitted", "changes_required", "reviewed", "expired"], icon: "lock-closed-outline" },
];
const RSTAT: Record<string, string> = { invited: "Invited", accepted: "Accepted", declined: "Declined", revoked: "Access revoked", completed: "Finished" };
const FSTAT: Record<string, string> = { open: "Open", addressed: "Addressed", not_applied: "Not applied", withdrawn: "Withdrawn by reviewer" };

export default function AdminContentReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [instr, setInstr] = useState("");
  const [expires, setExpires] = useState("");
  const [cq, setCq] = useState(""); const [cFound, setCFound] = useState<any[]>([]);
  const [pq, setPq] = useState(""); const [pFound, setPFound] = useState<any[]>([]);
  const [fReviewer, setFReviewer] = useState<string | null>(null);
  const [fType, setFType] = useState<string | null>(null);
  const [fStatus, setFStatus] = useState<string | null>("open");
  const [fText, setFText] = useState("");
  const [compare, setCompare] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try { const r = await adminGetReview(String(id)); setD(r); setInstr(r.review.instructions ?? ""); setExpires(r.review.expiresAt ? r.review.expiresAt.slice(0, 10) : ""); setError(null); }
    catch (e: any) { setError(e?.message || "The review couldn't load."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => { if (cq.trim().length < 2) { setCFound([]); return; } const h = setTimeout(() => adminSearchContent(cq.trim()).then((r) => setCFound(r.results)).catch(() => {}), 300); return () => clearTimeout(h); }, [cq]);
  useEffect(() => { if (pq.trim().length < 2) { setPFound([]); return; } const h = setTimeout(() => adminSearchPeople(pq.trim()).then((r) => setPFound(r.people)).catch(() => {}), 300); return () => clearTimeout(h); }, [pq]);

  const act = async (fn: () => Promise<unknown>, done: string) => { setError(null); setNote(null); try { await fn(); setNote(done); await load(); } catch (e: any) { setError(e?.message || "That didn't work."); } };

  const feedback = useMemo(() => {
    if (!d) return [];
    const t = fText.trim().toLowerCase();
    return d.feedback.filter((f: any) => (!fReviewer || f.reviewerId === fReviewer) && (!fType || f.category === fType) && (!fStatus || f.status === fStatus)
      && (!t || [f.target, f.section, f.quotedText, f.description, f.suggestion].some((x: string | null) => (x ?? "").toLowerCase().includes(t))));
  }, [d, fReviewer, fType, fStatus, fText]);
  const grouped = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const f of feedback) { const k = `${f.target ?? LEVEL_LABEL[f.level]}${f.section ? ` › ${f.section}` : ""}`; m.set(k, [...(m.get(k) ?? []), f]); }
    return [...m.entries()];
  }, [feedback]);

  if (error && !d) return <View style={[s.screen, { padding: 24 }]}><Text style={s.error}>{error}</Text></View>;
  if (!d) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} />;
  const status = d.review.status as ReviewStatus;

  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}><Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text></TouchableOpacity>
  );
  const FeedbackCard = ({ f }: { f: any }) => (
    <View style={[s.card, { marginTop: 8, gap: 5 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Text style={s.badge}>{feedbackCategoryLabel(f.category)}</Text>
        <Text style={s.muted}>{FSTAT[f.status] ?? f.status} · {f.reviewer} · {new Date(f.createdAt).toLocaleString()}</Text>
      </View>
      {!compare ? <Text style={s.strong}>{f.target ?? LEVEL_LABEL[f.level]}{f.section ? ` › ${f.section}` : ""}</Text> : null}
      {f.lessonChangedSince ? <Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen }]}>The lesson has changed since (version {f.versionThen} → {f.versionNow}).</Text> : null}
      {f.quotedText ? <Text style={[s.muted, { fontStyle: "italic" }]}>“{f.quotedText}”</Text> : null}
      {f.description ? <Text style={s.text}>{f.description}</Text> : null}
      {f.suggestion ? <Text style={s.text}><Text style={s.strong}>Suggested correction: </Text>{f.suggestion}</Text> : null}
      {f.comments ? <Text style={s.muted}>{f.comments}</Text> : null}
      {f.addressedBy ? <Text style={s.muted}>{FSTAT[f.status]} by {f.addressedBy} · {f.addressedAt ? new Date(f.addressedAt).toLocaleDateString() : ""}</Text> : null}
      {f.status !== "withdrawn" ? (
        <>
          <TextInput value={notes[f.id] ?? f.adminNote ?? ""} onChangeText={(v) => setNotes((n) => ({ ...n, [f.id]: v }))} placeholder="Private note for the content team (reviewers never see this)" placeholderTextColor={colors.textMuted} style={[s.input, { minHeight: 44 }]} multiline accessibilityLabel="Private admin note" />
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {notes[f.id] !== undefined && notes[f.id] !== (f.adminNote ?? "") ? <AppButton label="Save note" size="sm" variant="secondary" onPress={() => act(() => adminUpdateFeedback(f.id, { adminNote: notes[f.id] }), "Note saved.")} /> : null}
            {f.status !== "addressed" ? <AppButton label="Mark addressed" size="sm" icon="checkmark" onPress={() => act(() => adminUpdateFeedback(f.id, { status: "addressed" }), "Marked addressed.")} /> : null}
            {f.status !== "not_applied" ? <AppButton label="Not applied" size="sm" variant="secondary" onPress={() => act(() => adminUpdateFeedback(f.id, { status: "not_applied" }), "Marked not applied.")} /> : null}
            {f.status !== "open" ? <AppButton label="Reopen" size="sm" variant="tertiary" onPress={() => act(() => adminUpdateFeedback(f.id, { status: "open" }), "Reopened.")} /> : null}
          </View>
        </>
      ) : null}
    </View>
  );

  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.content, { maxWidth: 1040, width: "100%", alignSelf: "center" }]} keyboardShouldPersistTaps="handled">
      <Text style={s.muted}>Content Reviews</Text>
      <Text style={s.title} accessibilityRole="header">{d.review.title}</Text>
      <Text style={s.muted}>{[REVIEW_STATUS_LABEL[status], `${d.lessonCount} lessons`, d.review.expiresAt ? `ends ${new Date(d.review.expiresAt).toLocaleDateString()}` : "no end date", d.review.createdBy ? `created by ${d.review.createdBy}` : null].filter(Boolean).join(" · ")}</Text>
      {note ? <Text style={s.ok}>{note}</Text> : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        {ACTIONS.filter((a) => a.from.includes(status)).map((a) => (
          <AppButton key={a.action} label={a.label} icon={a.icon} size="sm" variant={a.action === "close" ? "secondary" : "primary"}
            onPress={() => a.action === "close" ? confirm("Close this review?", "Reviewers lose access. Their feedback is kept.", () => act(() => adminUpdateReview(d.review.id, { action: "close" }), "Closed."))
              : act(() => adminUpdateReview(d.review.id, { action: a.action, ...(a.action === "reopen" && expires ? { expiresAt: new Date(`${expires}T23:59:00`).toISOString() } : {}) }), `${a.label} — done.`)} />
        ))}
      </View>

      <Text style={[s.label, { marginTop: 22 }]}>Instructions and end date</Text>
      <TextInput value={instr} onChangeText={setInstr} multiline style={[s.input, { minHeight: 80, textAlignVertical: "top" }]} placeholder="Instructions for reviewers" placeholderTextColor={colors.textMuted} accessibilityLabel="Instructions" />
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 8 }}>
        <TextInput value={expires} onChangeText={setExpires} style={[s.input, { flex: 1 }]} placeholder="Ends on (YYYY-MM-DD)" placeholderTextColor={colors.textMuted} maxLength={10} accessibilityLabel="End date" />
        <AppButton label="Save" size="sm" variant="secondary" onPress={() => act(() => adminUpdateReview(d.review.id, { instructions: instr, expiresAt: expires ? new Date(`${expires}T23:59:00`).toISOString() : null }), "Saved.")} />
      </View>

      <Text style={[s.label, { marginTop: 22 }]}>Content ({d.items.length})</Text>
      {d.items.map((it: any) => (
        <View key={it.type + it.id} style={s.row}>
          <Ionicons name={it.type === "lesson" ? "document-text-outline" : it.type === "module" ? "folder-open-outline" : it.type === "category" ? "albums-outline" : "library-outline"} size={18} color={colors.accentGreen} />
          <Text style={[s.strong, { flex: 1 }]} numberOfLines={1}>{it.title} <Text style={s.muted}>({LEVEL_LABEL[it.type] ?? it.type})</Text></Text>
          {status !== "closed" ? <TouchableOpacity onPress={() => confirm("Remove from the review?", it.title, () => act(() => adminUpdateReview(d.review.id, { removeItems: [{ type: it.type, id: it.id }] }), "Removed."))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${it.title}`}><Ionicons name="close-circle-outline" size={20} color={colors.textMuted} /></TouchableOpacity> : null}
        </View>
      ))}
      {status !== "closed" ? (
        <>
          <TextInput value={cq} onChangeText={setCq} style={[s.input, { marginTop: 6 }]} placeholder="Add content: search categories, plans, modules, lessons" placeholderTextColor={colors.textMuted} accessibilityLabel="Add content" />
          {cFound.filter((f) => !d.items.some((i: any) => i.id === f.id)).slice(0, 8).map((f) => (
            <TouchableOpacity key={f.type + f.id} style={s.row} onPress={() => act(async () => { await adminUpdateReview(d.review.id, { addItems: [{ type: f.type, id: f.id }] }); setCq(""); }, `Added "${f.title}".`)} accessibilityRole="button">
              <Ionicons name="add-circle-outline" size={20} color={colors.accentGreen} /><Text style={[s.strong, { flex: 1 }]} numberOfLines={1}>{f.title} <Text style={s.muted}>({f.kind})</Text></Text>
            </TouchableOpacity>
          ))}
        </>
      ) : null}

      <Text style={[s.label, { marginTop: 22 }]}>Reviewers ({d.reviewers.length})</Text>
      {d.reviewers.map((r: any) => (
        <View key={r.userId} style={[s.row, { alignItems: "flex-start" }]}>
          <Ionicons name={r.status === "completed" ? "checkmark-done-circle" : r.status === "accepted" ? "checkmark-circle" : r.status === "revoked" || r.status === "declined" ? "close-circle-outline" : "time-outline"} size={20} color={r.status === "accepted" || r.status === "completed" ? colors.accentGreen : colors.textMuted} />
          <View style={{ flex: 1 }}>
            <Text style={s.strong}>{r.name}</Text>
            <Text style={s.muted}>{[RSTAT[r.status] ?? r.status, `invited ${new Date(r.invitedAt).toLocaleDateString()}`, r.firstOpenedAt ? `opened ${new Date(r.firstOpenedAt).toLocaleDateString()}` : "not opened yet", r.completedAt ? `finished ${new Date(r.completedAt).toLocaleDateString()}` : null].filter(Boolean).join(" · ")}</Text>
          </View>
          {r.status !== "revoked" && r.status !== "declined" ? <TouchableOpacity onPress={() => confirm("Revoke access?", `${r.name} will no longer be able to open this review. Their feedback is kept.`, () => act(() => adminRevoke(d.review.id, r.userId), "Access revoked."))} accessibilityRole="button"><Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen }]}>Revoke</Text></TouchableOpacity> : null}
        </View>
      ))}
      {!["closed", "expired"].includes(status) ? (
        <>
          <TextInput value={pq} onChangeText={setPq} style={[s.input, { marginTop: 6 }]} placeholder="Invite: search by name or @username" placeholderTextColor={colors.textMuted} autoCapitalize="none" accessibilityLabel="Invite reviewer" />
          {pFound.filter((p) => !d.reviewers.some((r: any) => r.userId === p.id && r.status !== "revoked" && r.status !== "declined")).slice(0, 6).map((p) => (
            <TouchableOpacity key={p.id} style={s.row} onPress={() => act(async () => { await adminInvite(d.review.id, [p.id]); setPq(""); }, `Invited ${p.name ?? p.username}.${status === "draft" ? " Invitations go out when you press Send invitations." : ""}`)} accessibilityRole="button">
              <Ionicons name="person-add-outline" size={19} color={colors.accentGreen} /><Text style={[s.strong, { flex: 1 }]}>{p.name ?? "Member"} {p.username ? <Text style={s.muted}>@{p.username}</Text> : null}</Text>
            </TouchableOpacity>
          ))}
        </>
      ) : null}

      <Text style={[s.label, { marginTop: 22 }]}>Feedback ({d.feedback.filter((f: any) => f.status !== "withdrawn").length})</Text>
      <View style={[s.chips, { marginTop: 4 }]}>
        {[["open", "Open"], ["addressed", "Addressed"], ["not_applied", "Not applied"], [null, "All"]].map(([k, l]) => <Chip key={String(k)} on={fStatus === k} label={l as string} onPress={() => setFStatus(k as string | null)} />)}
      </View>
      <View style={[s.chips, { marginTop: 6 }]}>
        <Chip on={!fReviewer} label="Every reviewer" onPress={() => setFReviewer(null)} />
        {d.reviewers.map((r: any) => <Chip key={r.userId} on={fReviewer === r.userId} label={r.name} onPress={() => setFReviewer(r.userId)} />)}
      </View>
      <View style={[s.chips, { marginTop: 6 }]}>
        <Chip on={!fType} label="Every type" onPress={() => setFType(null)} />
        {FEEDBACK_CATEGORIES.filter((c) => d.feedback.some((f: any) => f.category === c.key)).map((c) => <Chip key={c.key} on={fType === c.key} label={c.label} onPress={() => setFType(c.key)} />)}
      </View>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 6 }}>
        <TextInput value={fText} onChangeText={setFText} style={[s.input, { flex: 1 }]} placeholder="Filter by lesson, module, category or words" placeholderTextColor={colors.textMuted} accessibilityLabel="Filter feedback" />
        <Chip on={compare} label="Compare by part" onPress={() => setCompare((v) => !v)} />
      </View>
      {feedback.length === 0 ? <Text style={[s.muted, { marginTop: 10 }]}>No feedback here.</Text> : compare ? grouped.map(([k, list]) => (
        <View key={k} style={{ marginTop: 14, padding: 10, borderRadius: 14, backgroundColor: withAlpha(colors.accentGreen, 0.05) }}>
          <Text style={s.strong}>{k} — {list.length} from {new Set(list.map((f: any) => f.reviewerId)).size} {new Set(list.map((f: any) => f.reviewerId)).size === 1 ? "reviewer" : "reviewers"}</Text>
          {list.map((f: any) => <FeedbackCard key={f.id} f={f} />)}
        </View>
      )) : feedback.map((f: any) => <FeedbackCard key={f.id} f={f} />)}

      <Text style={[s.label, { marginTop: 22 }]}>History</Text>
      {d.history.map((h: any, i: number) => (
        <Text key={i} style={[s.muted, { marginTop: 4 }]}>{new Date(h.at).toLocaleString()} — {h.actor}: {h.action.replace(/_/g, " ")}{h.detail?.title ? ` (${h.detail.title})` : ""}</Text>
      ))}
    </ScrollView>
  );
}
