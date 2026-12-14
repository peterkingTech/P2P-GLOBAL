import React, { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, TextInput, ActivityIndicator } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { AppButton } from "@/components/ui";
import {
  adminListReviews, adminSearchContent, adminSearchPeople, adminCreateReview, adminInvite, adminUpdateReview, REVIEW_STATUS_LABEL, type ReviewStatus,
} from "@/lib/contentReviewApi";

// Admin → Content Reviews (brief 2026-12-14 §15): the list of review packages and "New review". A package is built
// from existing content (categories, plans / courses, modules, lessons — mixed, as many as needed), with a title,
// instructions, an optional end date and reviewers chosen from existing P2P accounts. Nothing is copied.
// Roles: super_admin, admin_content (checked by the server).

type Picked = { type: string; id: string; title: string; kind: string };
type Person = { id: string; name: string | null; username: string | null };

export default function ContentReviewsAdmin() {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const [list, setList] = useState<Awaited<ReturnType<typeof adminListReviews>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // form
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [expires, setExpires] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Picked[]>([]);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [pq, setPq] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [reviewers, setReviewers] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { adminListReviews().then(setList).catch((e) => setError(e?.message || "Reviews couldn't load.")); }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const h = setTimeout(() => adminSearchContent(q.trim()).then((r) => setFound(r.results)).catch(() => setFound([])), 300);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => {
    if (pq.trim().length < 2) { setPeople([]); return; }
    const h = setTimeout(() => adminSearchPeople(pq.trim()).then((r) => setPeople(r.people)).catch(() => setPeople([])), 300);
    return () => clearTimeout(h);
  }, [pq]);

  const create = async (sendNow: boolean) => {
    setError(null);
    if (title.trim().length < 3) { setError("Give the review a title."); return; }
    if (!picked.length) { setError("Add the content to be reviewed."); return; }
    let expiresAt: string | null = null;
    if (expires.trim()) { const d = new Date(`${expires.trim()}T23:59:00`); if (Number.isNaN(d.getTime())) { setError("Write the end date as YYYY-MM-DD."); return; } expiresAt = d.toISOString(); }
    setBusy(true);
    try {
      const r = await adminCreateReview({ title: title.trim(), instructions: instructions.trim() || undefined, expiresAt, items: picked.map((p) => ({ type: p.type, id: p.id })) });
      if (reviewers.length) await adminInvite(r.id, reviewers.map((p) => p.id));
      if (sendNow && reviewers.length) await adminUpdateReview(r.id, { action: "send" });
      setCreating(false); setTitle(""); setInstructions(""); setExpires(""); setPicked([]); setReviewers([]); setQ(""); setPq("");
      router.push(`/admin/content-review/${r.id}` as any);
    } catch (e: any) { setError(e?.message || "The review couldn't be created."); }
    finally { setBusy(false); }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.content, { maxWidth: 980, width: "100%", alignSelf: "center" }]} keyboardShouldPersistTaps="handled">
      <Text style={s.title} accessibilityRole="header">Content Reviews</Text>
      <Text style={s.muted}>Send lessons, modules, plans or whole categories to trusted reviewers. They read everything in the package (no learning locks) and send corrections — they can never edit content.</Text>
      {error ? <Text style={s.error}>{error}</Text> : null}

      {!creating ? <AppButton label="New review" icon="add" onPress={() => setCreating(true)} style={{ marginTop: 14, alignSelf: "flex-start" }} /> : (
        <View style={[s.card, { marginTop: 14, gap: 10 }]}>
          <Text style={s.strong}>New review</Text>
          <TextInput value={title} onChangeText={setTitle} placeholder="Title, e.g. Foundations — Module 3 check" placeholderTextColor={colors.textMuted} style={s.input} maxLength={160} accessibilityLabel="Title" />
          <TextInput value={instructions} onChangeText={setInstructions} placeholder="Instructions for reviewers (what to look for)" placeholderTextColor={colors.textMuted} style={[s.input, { minHeight: 90, textAlignVertical: "top" }]} multiline maxLength={6000} accessibilityLabel="Instructions" />
          <TextInput value={expires} onChangeText={setExpires} placeholder="Ends on (optional, YYYY-MM-DD)" placeholderTextColor={colors.textMuted} style={s.input} maxLength={10} accessibilityLabel="End date" />

          <Text style={s.label}>Content to review</Text>
          <TextInput value={q} onChangeText={setQ} placeholder="Search categories, plans, courses, modules or lessons" placeholderTextColor={colors.textMuted} style={s.input} accessibilityLabel="Search content" />
          {found.filter((f) => !picked.some((p) => p.id === f.id)).slice(0, 12).map((f) => (
            <TouchableOpacity key={f.type + f.id} style={s.row} onPress={() => setPicked((l) => [...l, f])} accessibilityRole="button">
              <Ionicons name="add-circle-outline" size={20} color={colors.accentGreen} />
              <View style={{ flex: 1 }}><Text style={s.strong} numberOfLines={1}>{f.title}</Text><Text style={s.muted}>{f.kind}{f.type === "category" ? " — every plan, module and lesson in it" : f.type === "curriculum" ? " — every module and lesson" : f.type === "module" ? " — every lesson in it" : ""}</Text></View>
            </TouchableOpacity>
          ))}
          {picked.map((p) => (
            <View key={p.type + p.id} style={[s.row, { backgroundColor: colors.lightCream, borderRadius: 10, paddingHorizontal: 10 }]}>
              <Ionicons name="checkmark-circle" size={20} color={colors.accentGreen} />
              <Text style={[s.strong, { flex: 1 }]} numberOfLines={1}>{p.title} <Text style={s.muted}>({p.kind})</Text></Text>
              <TouchableOpacity onPress={() => setPicked((l) => l.filter((x) => x !== p))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${p.title}`}><Ionicons name="close-circle-outline" size={20} color={colors.textMuted} /></TouchableOpacity>
            </View>
          ))}

          <Text style={s.label}>Reviewers (existing P2P accounts)</Text>
          <TextInput value={pq} onChangeText={setPq} placeholder="Search by name or @username" placeholderTextColor={colors.textMuted} style={s.input} autoCapitalize="none" accessibilityLabel="Search people" />
          {people.filter((p) => !reviewers.some((r) => r.id === p.id)).slice(0, 8).map((p) => (
            <TouchableOpacity key={p.id} style={s.row} onPress={() => setReviewers((l) => [...l, p])} accessibilityRole="button">
              <Ionicons name="person-add-outline" size={19} color={colors.accentGreen} />
              <Text style={[s.strong, { flex: 1 }]}>{p.name ?? "Member"} {p.username ? <Text style={s.muted}>@{p.username}</Text> : null}</Text>
            </TouchableOpacity>
          ))}
          {reviewers.length ? <Text style={s.muted}>Invited: {reviewers.map((r) => r.name ?? `@${r.username}`).join(", ")}</Text> : null}

          <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
            <AppButton label={busy ? "Saving…" : reviewers.length ? "Create and send invitations" : "Create"} icon="send" onPress={() => create(true)} disabled={busy} />
            <AppButton label="Save as draft" variant="secondary" onPress={() => create(false)} disabled={busy} />
            <AppButton label="Cancel" variant="tertiary" onPress={() => setCreating(false)} disabled={busy} />
          </View>
        </View>
      )}

      <Text style={[s.label, { marginTop: 22 }]}>Reviews</Text>
      {!list ? <ActivityIndicator style={{ marginTop: 20 }} color={colors.accentGreen} /> : !list.ready ? (
        <Text style={s.muted}>The Content Review Portal opens after migration 280 is applied.</Text>
      ) : list.reviews.length === 0 ? <Text style={s.muted}>No reviews yet.</Text> : list.reviews.map((r) => (
        <TouchableOpacity key={r.id} style={[s.card, { marginTop: 10, gap: 4 }]} onPress={() => router.push(`/admin/content-review/${r.id}` as any)} accessibilityRole="button">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[s.strong, { flex: 1 }]} numberOfLines={2}>{r.title}</Text>
            <Text style={s.badge}>{REVIEW_STATUS_LABEL[r.status as ReviewStatus] ?? r.status}</Text>
          </View>
          <Text style={s.muted}>{[`${r.reviewers} ${r.reviewers === 1 ? "reviewer" : "reviewers"}`, `${r.feedbackTotal} feedback (${r.feedbackOpen} open)`, r.expiresAt ? `ends ${new Date(r.expiresAt).toLocaleDateString()}` : null, `created ${new Date(r.createdAt).toLocaleDateString()}`].filter(Boolean).join(" · ")}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}
