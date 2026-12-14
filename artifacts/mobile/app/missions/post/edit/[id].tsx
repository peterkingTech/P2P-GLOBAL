import React, { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Switch, ActivityIndicator, Alert, Platform } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { MHeader, MField, MChoice, MSection, useMissionStyles } from "@/components/missions/ui";
import { CategoryDropdown } from "@/components/missions/CategoryDropdown";
import { LocationField } from "@/components/missions/LocationPicker";
import type { ChosenLocation } from "@/lib/missionsMapApi";
import {
  getPost, updatePost, inviteCollaborators, removeCollaborator, searchAccounts, getCollections, addToCollection,
  ACCOUNT_KIND_LABEL, type MissionAccount, type MissionPost,
} from "@/lib/missionsNetApi";

// Edit a mission post, like Instagram (owner 2026-12-14): caption, category, place, country, who can see it,
// comments on/off, collaborators and collections. The photos / video and the song stay as published (Instagram doesn't
// swap media after posting either). Only the posting account's owner and administrators reach this screen; the
// server checks again and records every edit in the account's activity history.

type Vis = "public" | "followers" | "project" | "private";

function confirm(title: string, msg: string, ok: () => void) {
  if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`${title}\n\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Yes", style: "destructive", onPress: ok }]);
}

export default function EditMissionPostScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const [post, setPost] = useState<MissionPost | null>(null);
  const [caption, setCaption] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [place, setPlace] = useState("");
  const [country, setCountry] = useState("");
  const [visibility, setVisibility] = useState<Vis>("public");
  const [commentsOn, setCommentsOn] = useState(true);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<MissionAccount[]>([]);
  const [collections, setCollections] = useState<{ id: string; title: string }[]>([]);
  const [saving, setSaving] = useState(false);
  // Location: undefined = unchanged, null = remove, a value = new place / new visibility.
  const [location, setLocation] = useState<ChosenLocation | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async (resetForm: boolean) => {
    try {
      const r = await getPost(String(id));
      if (!r.post.canManage) { setError("Only the account that posted this can edit it."); return; }
      setPost(r.post);
      if (resetForm) {
        setCaption(r.post.caption ?? ""); setCategory(r.post.category); setPlace(r.post.placeLabel ?? ""); setCountry(r.post.countryCode ?? "");
        setVisibility(r.post.visibility as Vis); setCommentsOn(r.post.commentsEnabled);
      }
      if (r.post.account) setCollections((await getCollections(r.post.account.id).catch(() => ({ collections: [] as any[] }))).collections);
    } catch (e: any) { setError(e?.message || "This post isn't available."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(true); }, [load]));
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => searchAccounts(q.trim(), true).then((r) => setFound(r.profiles.filter((p) => p.id !== post?.account?.id && !post?.collaborators.some((c) => c.id === p.id)))).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q, post]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setError(null); setNote(null);
    try { await fn(); setNote(done); await load(false); } catch (e: any) { setError(e?.message || "That didn't work."); }
  };
  async function save() {
    if (!post || saving) return;
    if (visibility === "project" && !post.project) { setError("This post isn't in a project, so it can't be project-only."); return; }
    if (post.kind === "update" && !caption.trim()) { setError("An update needs some words."); return; }
    setSaving(true); setError(null); setNote(null);
    try {
      await updatePost(post.id, { caption, category: category ?? "", placeLabel: place.trim(), countryCode: country, visibility, commentsEnabled: commentsOn, ...(location !== undefined ? { location } : {}) });
      router.back();
    } catch (e: any) { setError(e?.message || "That didn't save. Your changes are still here — please try again."); }
    finally { setSaving(false); }
  }

  if (!post) {
    return <View style={s.screen}><MHeader title="Edit post" />{error ? <Text style={[s.text, { padding: 24 }]}>{error}</Text> : <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} />}</View>;
  }

  return (
    <View style={s.screen}>
      <MHeader title="Edit post" right={
        <TouchableOpacity onPress={save} disabled={saving} hitSlop={10} accessibilityRole="button" accessibilityLabel="Save changes">
          {saving ? <ActivityIndicator color={colors.accentGreen} /> : <Text style={{ color: colors.accentText ?? colors.accentGreen, fontFamily: "Inter_700Bold", fontSize: 15 }}>Done</Text>}
        </TouchableOpacity>
      } />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.muted}>Posting as <Text style={s.strong}>{post.account?.name}</Text>. Photos, video and music stay as published.</Text>
        <MField label="Caption" value={caption} onChangeText={setCaption} multiline maxLength={2200} placeholder="What happened? What is God doing?" />
        <CategoryDropdown value={category} onChange={setCategory} />
        <MField label="Place (optional, approximate)" value={place} onChangeText={setPlace} maxLength={80} placeholder="Add a place, city or nation" help="Never an exact address or where vulnerable people live." />
        <LocationField value={location ?? null} onChange={(v) => setLocation(v)} category={category}
          existingLabel={location === undefined ? post.locationLabel ?? null : null} existingVisibility={location === undefined ? post.locationVisibility ?? null : null}
          onRemoveExisting={() => setLocation(null)} />
        <MField label="Country code (optional)" value={country} onChangeText={(v) => setCountry(v.toUpperCase().slice(0, 2))} autoCapitalize="characters" maxLength={2} placeholder="NG" />
        <MChoice label="Who can see it" value={visibility} onChange={setVisibility} options={[
          { value: "public", label: "Everyone on P2P", icon: "earth-outline" },
          { value: "followers", label: "Followers of this account", icon: "people-outline" },
          ...(post.project ? [{ value: "project" as Vis, label: "Project team only", icon: "flag-outline" }] : []),
          { value: "private", label: "Only this account's managers", icon: "lock-closed-outline" },
        ]} />
        <View style={[s.option, { marginTop: 16 }]}>
          <Text style={[s.optionLabel, { flex: 1 }]}>Allow comments</Text>
          <Switch value={commentsOn} onValueChange={setCommentsOn} accessibilityLabel="Allow comments" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
        </View>
        {error ? <Text style={s.error}>{error}</Text> : null}
        {note ? <Text style={s.ok}>{note}</Text> : null}
        <AppButton label={saving ? "Saving…" : "Save changes"} icon="checkmark" onPress={save} disabled={saving} style={{ marginTop: 18 }} />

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
      </ScrollView>
    </View>
  );
}
