import React, { useCallback, useEffect, useState } from "react";
import { View, Text, TouchableOpacity, TextInput, Image, ActivityIndicator, Platform, Alert } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles, MSection } from "@/components/missions/ui";
import { AppButton } from "@/components/ui";
import { useAuth } from "@/contexts/AuthContext";
import { withAlpha } from "@/lib/colorUtils";
import { pickWideImage } from "@/lib/pictureUpload";
import { uploadPostMedia } from "@/lib/missionsNetApi";
import { getJourney, addJourney, editJourney, type JourneyEntry } from "@/lib/missionSpotlightsApi";

// Spotlight Mission Journey (owner 2026-12-15): dated milestones — beginnings, new places, outreaches, events. Managers
// (and P2P for curated Spotlights) add and edit; everyone sees it on a published Spotlight. Places are approximate
// ("Lagos, Nigeria"), never addresses. A milestone can point to one of the Spotlight's existing posts.

function confirm(title: string, msg: string, ok: () => void) {
  if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`${title}\n\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Yes", style: "destructive", onPress: ok }]);
}
const when = (e: Pick<JourneyEntry, "happenedOn" | "happenedUntil">) => {
  const f = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "short" });
  return e.happenedOn ? (e.happenedUntil ? `${f(e.happenedOn)} – ${f(e.happenedUntil)}` : f(e.happenedOn)) : "Date not given";
};
const empty = { title: "", body: "", happenedOn: "", happenedUntil: "", placeLabel: "", source: "" };

export default function SpotlightJourney({ profileId, posts }: { profileId: string; posts: { id: string; caption: string | null }[] }) {
  const router = useRouter();
  const { user } = useAuth();
  const { colors, s } = useMissionStyles();
  const [data, setData] = useState<{ canEdit: boolean; entries: JourneyEntry[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState(empty);
  const [postId, setPostId] = useState<string | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { getJourney(profileId).then(setData).catch((e) => setError(e?.message || "The Mission Journey couldn't load.")); }, [profileId]);
  useEffect(() => { load(); }, [load]);

  const open = (e?: JourneyEntry) => {
    setError(null);
    setEditing(e ? e.id : "new");
    setForm(e ? { title: e.title, body: e.body ?? "", happenedOn: e.happenedOn ?? "", happenedUntil: e.happenedUntil ?? "", placeLabel: e.placeLabel ?? "", source: e.source ?? "" } : empty);
    setPostId(e?.postId ?? null); setPhotoPath(undefined);
  };
  const save = async () => {
    if (form.title.trim().length < 2) { setError("Give the milestone a title."); return; }
    for (const d of [form.happenedOn, form.happenedUntil]) if (d && !/^\d{4}-\d{2}(-\d{2})?$/.test(d.trim())) { setError("Write dates as YYYY-MM or YYYY-MM-DD."); return; }
    setBusy(true); setError(null);
    try {
      const b = { ...form, postId, ...(photoPath !== undefined ? { photoPath } : {}) };
      if (editing === "new") await addJourney(profileId, b); else if (editing) await editJourney(editing, b);
      setEditing(null); load();
    } catch (e: any) { setError(e?.message || "The milestone couldn't be saved."); }
    finally { setBusy(false); }
  };
  const addPhoto = async () => {
    if (!user) return;
    try { const a = await pickWideImage(); if (!a) return; setBusy(true); const u = await uploadPostMedia(user.id, a); setPhotoPath(u.path); }
    catch (e: any) { setError(e?.message || "The photo didn't upload."); } finally { setBusy(false); }
  };

  if (!data) return error ? <Text style={s.error}>{error}</Text> : <ActivityIndicator style={{ marginTop: 20 }} color={colors.accentGreen} />;
  const F = (k: keyof typeof empty, label: string, ph: string, multiline = false) => (
    <View style={{ gap: 6, marginTop: 10 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput value={form[k]} onChangeText={(v) => setForm((f) => ({ ...f, [k]: v }))} placeholder={ph} placeholderTextColor={colors.textMuted} multiline={multiline}
        style={[s.input, multiline && { minHeight: 90, textAlignVertical: "top" }]} accessibilityLabel={label} />
    </View>
  );

  return (
    <MSection title="Mission Journey">
      <Text style={[s.muted, { marginBottom: 8 }]}>Milestones of this mission over time.</Text>
      {data.canEdit && editing === null ? <AppButton label="Add a milestone" icon="add" size="sm" onPress={() => open()} style={{ alignSelf: "flex-start", marginBottom: 10 }} /> : null}
      {editing !== null ? (
        <View style={[s.card, { gap: 2, marginBottom: 12 }]}>
          <Text style={s.strong}>{editing === "new" ? "New milestone" : "Edit milestone"}</Text>
          {F("title", "Title", "e.g. First outreach in Kano")}
          {F("body", "What happened (optional)", "Tell the story of this step", true)}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>{F("happenedOn", "From (optional)", "YYYY-MM-DD")}</View>
            <View style={{ flex: 1 }}>{F("happenedUntil", "Until (optional)", "YYYY-MM-DD")}</View>
          </View>
          {F("placeLabel", "Place (optional, approximate)", "Add a place, city or nation")}
          {F("source", "Source (optional)", "Where this information comes from")}
          {posts.length ? (
            <View style={{ gap: 6, marginTop: 10 }}>
              <Text style={s.label}>Link one of this Spotlight's posts (optional)</Text>
              <View style={s.chips}>
                <TouchableOpacity onPress={() => setPostId(null)} style={[s.chip, !postId && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: !postId }}><Text style={[s.chipText, !postId && s.chipTextOn]}>None</Text></TouchableOpacity>
                {posts.slice(0, 12).map((p) => (
                  <TouchableOpacity key={p.id} onPress={() => setPostId(p.id)} style={[s.chip, postId === p.id && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: postId === p.id }}>
                    <Text style={[s.chipText, postId === p.id && s.chipTextOn]} numberOfLines={1}>{(p.caption ?? "Post").slice(0, 30) || "Post"}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10, alignItems: "center", marginTop: 10 }}>
            <AppButton label={photoPath ? "Photo added" : "Add a photo"} icon="image-outline" size="sm" variant="secondary" onPress={addPhoto} disabled={busy} />
            {photoPath ? <TouchableOpacity onPress={() => setPhotoPath(null)} accessibilityRole="button"><Text style={s.muted}>Remove photo</Text></TouchableOpacity> : null}
          </View>
          {error ? <Text style={s.error}>{error}</Text> : null}
          <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
            <AppButton label={busy ? "Saving…" : "Save"} icon="checkmark" onPress={save} disabled={busy} style={{ flex: 1 }} />
            <AppButton label="Cancel" variant="secondary" onPress={() => setEditing(null)} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}
      {data.entries.length === 0 ? <Text style={s.muted}>No milestones yet.</Text> : data.entries.map((e, i) => (
        <View key={e.id} style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ alignItems: "center", width: 18 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colors.accentGreen, marginTop: 4 }} />
            {i < data.entries.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: withAlpha(colors.accentGreen, 0.3), marginTop: 2 }} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: 18, gap: 4 }}>
            <Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen }]}>{when(e)}{e.placeLabel ? ` · ${e.placeLabel}` : ""}</Text>
            <Text style={s.strong}>{e.title}</Text>
            {e.body ? <Text style={[s.text, { lineHeight: 21 }]}>{e.body}</Text> : null}
            {e.photoUrl ? <Image source={{ uri: e.photoUrl }} style={{ width: "100%", maxWidth: 520, aspectRatio: 16 / 9, borderRadius: 12 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
            {e.postId ? <Text style={[s.muted, { textDecorationLine: "underline" }]} onPress={() => router.push(`/missions/post/${e.postId}` as any)} accessibilityRole="link">Open the related post</Text> : null}
            {e.source ? <Text style={s.muted}>Source: {e.source}</Text> : null}
            {data.canEdit ? (
              <View style={{ flexDirection: "row", gap: 16, marginTop: 2 }}>
                <TouchableOpacity onPress={() => open(e)} accessibilityRole="button"><Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen }]}>Edit</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => confirm("Remove this milestone?", "It will no longer be shown. P2P keeps a record.", async () => { try { await editJourney(e.id, { remove: true }); load(); } catch (err: any) { setError(err?.message); } })} accessibilityRole="button"><Text style={s.muted}>Remove</Text></TouchableOpacity>
              </View>
            ) : null}
          </View>
        </View>
      ))}
    </MSection>
  );
}
