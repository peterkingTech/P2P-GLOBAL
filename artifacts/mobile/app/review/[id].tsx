import React, { useCallback, useMemo, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Platform, Alert } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { MHeader, MSection, useMissionStyles } from "@/components/missions/ui";
import { AppButton } from "@/components/ui";
import { useAuth } from "@/contexts/AuthContext";
import FeedbackSheet, { type FeedbackTarget } from "@/components/review/FeedbackSheet";
import { withAlpha } from "@/lib/colorUtils";
import {
  getReview, respondToReview, finishReview, editFeedback, feedbackCategoryLabel, LEVEL_LABEL, REVIEW_STATUS_LABEL,
  type ReviewNode, type MyFeedback, type ReviewStatus,
} from "@/lib/contentReviewApi";

// P2P Content Review Portal — one review package, for the invited reviewer (brief 2026-12-14 §11–13). Shows the
// package, scope, instructions, status and expiry; the content to navigate (category → plan → module → lesson, no
// learning locks — lessons open read-only); feedback at every level; their own feedback (withdraw while open); and
// "I've finished". Reviewers can never edit content: the server only accepts their own feedback.

function confirm(title: string, msg: string, ok: () => void) {
  if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`${title}\n\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Yes", onPress: ok }]);
}

const ICON: Record<ReviewNode["type"], keyof typeof Ionicons.glyphMap> = { category: "albums-outline", curriculum: "library-outline", module: "folder-open-outline", lesson: "document-text-outline" };
const levelOf = (t: ReviewNode["type"]): FeedbackTarget["level"] => (t === "curriculum" ? "curriculum" : t);

export default function ReviewPackageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const { colors, s } = useMissionStyles();
  const [data, setData] = useState<Awaited<ReturnType<typeof getReview>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<FeedbackTarget | null>(null);

  const load = useCallback(async () => {
    try { const r = await getReview(String(id)); setData(r); setError(null); if (r.tree.length === 1) setOpen(new Set([r.tree[0].id])); }
    catch (e: any) { setError(e?.message || "This review isn't available."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const titles = useMemo(() => {
    const m = new Map<string, string>();
    const walk = (ns: ReviewNode[]) => ns.forEach((n) => { m.set(n.id, n.title); if (n.children) walk(n.children); });
    walk(data?.tree ?? []);
    return m;
  }, [data]);

  if (error) return <View style={s.screen}><MHeader title="Content Review" /><Text style={[s.text, { padding: 24 }]}>{error}</Text></View>;
  if (!data) return <View style={s.screen}><MHeader title="Content Review" /><ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /></View>;
  const { review, myStatus } = data;
  const canWork = (myStatus === "accepted" || myStatus === "completed") && !["closed", "expired", "draft"].includes(review.status);
  const toggle = (nid: string) => setOpen((o) => { const n = new Set(o); if (n.has(nid)) n.delete(nid); else n.add(nid); return n; });

  const NodeRow = ({ node, depth }: { node: ReviewNode; depth: number }) => {
    const isOpen = open.has(node.id);
    const isLesson = node.type === "lesson";
    const count = node.children?.length ?? 0;
    const mine = data.feedback.filter((f) => f.targetId === node.id || f.lessonId === node.id).length;
    return (
      <View>
        <View style={[s.row, { paddingLeft: 8 + depth * 16, minHeight: 48 }]}>
          <TouchableOpacity style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }} accessibilityRole="button"
            onPress={() => (isLesson ? router.push(`/lesson/${node.id}?mode=review&review=${review.id}` as any) : toggle(node.id))}
            accessibilityLabel={isLesson ? `Open lesson ${node.title}` : `${isOpen ? "Collapse" : "Expand"} ${node.title}`}>
            {!isLesson ? <Ionicons name={isOpen ? "chevron-down" : "chevron-forward"} size={16} color={colors.textMuted} /> : null}
            <Ionicons name={ICON[node.type]} size={18} color={colors.accentGreen} />
            <View style={{ flex: 1 }}>
              <Text style={s.strong} numberOfLines={2}>{node.title}</Text>
              <Text style={s.muted}>{[LEVEL_LABEL[node.type === "curriculum" ? "curriculum" : node.type], !isLesson && count ? `${count} ${node.type === "module" ? (count === 1 ? "lesson" : "lessons") : "inside"}` : null, node.status && node.status !== "published" ? node.status : null, mine ? `${mine} feedback` : null].filter(Boolean).join(" · ")}</Text>
            </View>
          </TouchableOpacity>
          {canWork ? (
            <TouchableOpacity onPress={() => setTarget({ level: levelOf(node.type), id: node.id, title: node.title, lessonId: isLesson ? node.id : null })} hitSlop={8}
              accessibilityRole="button" accessibilityLabel={`Give feedback on ${node.title}`} style={{ padding: 6 }}>
              <Ionicons name="chatbox-ellipses-outline" size={20} color={colors.accentText ?? colors.accentGreen} />
            </TouchableOpacity>
          ) : null}
          {isLesson ? <Ionicons name="open-outline" size={16} color={colors.textMuted} /> : null}
        </View>
        {!isLesson && isOpen ? node.children?.map((c) => <NodeRow key={c.type + c.id} node={c} depth={depth + 1} />) : null}
      </View>
    );
  };

  return (
    <View style={s.screen}>
      <MHeader title="P2P Content Review Portal" />
      <ScrollView contentContainerStyle={[s.content, { maxWidth: 860, width: "100%", alignSelf: "center" }]}>
        <View style={[s.card, { gap: 6 }]}>
          <Text style={[s.badge, { alignSelf: "flex-start" }]}>{REVIEW_STATUS_LABEL[review.status as ReviewStatus] ?? review.status}</Text>
          <Text style={s.title}>{review.title}</Text>
          <Text style={s.muted}>
            {[`${data.lessonCount} ${data.lessonCount === 1 ? "lesson" : "lessons"}`, review.expiresAt ? `Open until ${new Date(review.expiresAt).toLocaleDateString()}` : null, `Reviewer: ${profile?.displayName || profile?.username || "you"}`].filter(Boolean).join(" · ")}
          </Text>
          {data.scope?.length ? <Text style={s.muted}>Covers: {data.scope.map((x) => x.title).join(", ")}</Text> : null}
        </View>
        {review.instructions ? (
          <MSection title="Instructions"><Text style={[s.text, { lineHeight: 22 }]}>{review.instructions}</Text></MSection>
        ) : null}
        {note ? <Text style={s.ok}>{note}</Text> : null}

        {myStatus === "invited" ? (
          <View style={[s.card, { marginTop: 16, gap: 10, borderColor: withAlpha(colors.accentGreen, 0.4) }]}>
            <Text style={s.strong}>You're invited to review this content.</Text>
            <Text style={s.muted}>You'll be able to read every lesson in it — even ones that are normally locked — and send corrections. You can't change any content, and nothing affects your own learning progress.</Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <AppButton label="Accept" icon="checkmark" onPress={async () => { try { await respondToReview(review.id, true); await load(); } catch (e: any) { setError(e?.message); } }} style={{ flex: 1 }} />
              <AppButton label="Decline" variant="secondary" onPress={() => confirm("Decline this review?", "You won't be able to open it.", async () => { try { await respondToReview(review.id, false); router.back(); } catch (e: any) { setError(e?.message); } })} style={{ flex: 1 }} />
            </View>
          </View>
        ) : null}

        {data.tree.length ? (
          <MSection title="Content to review">
            <Text style={[s.muted, { marginBottom: 6 }]}>Open any lesson to read it as learners see it — no locks. Tap the speech bubble to give feedback on a category, plan, module or lesson.</Text>
            <View style={[s.card, { padding: 4 }]}>
              {data.tree.map((n) => <NodeRow key={n.type + n.id} node={n} depth={0} />)}
            </View>
          </MSection>
        ) : null}

        {data.feedback.length ? (
          <MSection title={`Your feedback (${data.feedback.length})`}>
            {data.feedback.map((f: MyFeedback) => (
              <View key={f.id} style={[s.card, { marginTop: 8, gap: 4 }]}>
                <Text style={s.badge}>{feedbackCategoryLabel(f.category)} · {f.status === "open" ? "Sent" : f.status === "addressed" ? "Addressed" : f.status === "not_applied" ? "Not applied" : f.status}</Text>
                <Text style={s.strong}>{titles.get(f.targetId ?? f.lessonId ?? "") ?? LEVEL_LABEL[f.level] ?? "Feedback"}</Text>
                {f.quotedText ? <Text style={[s.muted, { fontStyle: "italic" }]}>“{f.quotedText}”</Text> : null}
                {f.description ? <Text style={s.text}>{f.description}</Text> : null}
                {f.suggestion ? <Text style={s.text}><Text style={s.strong}>Suggested: </Text>{f.suggestion}</Text> : null}
                {f.comments ? <Text style={s.muted}>{f.comments}</Text> : null}
                {f.status === "open" && canWork ? (
                  <TouchableOpacity onPress={() => confirm("Withdraw this feedback?", "It will no longer be shown to the content team.", async () => { try { await editFeedback(review.id, f.id, { withdraw: true }); await load(); } catch (e: any) { setError(e?.message); } })} accessibilityRole="button">
                    <Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen, marginTop: 4 }]}>Withdraw</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </MSection>
        ) : null}

        {myStatus === "accepted" && canWork ? (
          <AppButton label="I've finished my review" icon="checkmark-done" style={{ marginTop: 20 }}
            onPress={() => confirm("Finish your review?", "P2P's content team will be told you're done. You can still add feedback while the review is open.", async () => { try { await finishReview(review.id); setNote("Thank you — the content team has been told."); await load(); } catch (e: any) { setError(e?.message); } })} />
        ) : myStatus === "completed" ? <Text style={[s.ok, { marginTop: 16 }]}>You've finished this review. Thank you!</Text> : null}
      </ScrollView>
      <FeedbackSheet visible={!!target} reviewId={review.id} target={target} onClose={() => setTarget(null)} onSaved={() => { setNote("Feedback sent."); void load(); }} />
    </View>
  );
}
