import React, { useEffect, useMemo, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Switch, Image, ActivityIndicator, Platform } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useAuth } from "@/contexts/AuthContext";
import { AppButton } from "@/components/ui";
import { MHeader, MField, MChoice, MChips, MSection, useMissionStyles } from "@/components/missions/ui";
import { CategoryDropdown } from "@/components/missions/CategoryDropdown";
import { MusicSection } from "@/components/missions/MusicPicker";
import { LocationField } from "@/components/missions/LocationPicker";
import type { ChosenLocation } from "@/lib/missionsMapApi";
import { MUSIC_UI_ENABLED, type MusicChoice } from "@/lib/musicApi";
import {
  getMyAccounts, getPostableProjects, searchAccounts, createPost, uploadPostMedia, ACCOUNT_KIND_LABEL, type MissionAccount,
} from "@/lib/missionsNetApi";

// Create a mission post (briefs 2026-12-12): post AS yourself or an account you administer · Reel / Photos / Update
// (no audio posts) · pick or record media · caption, category, project, approximate place, who can see it, comments
// on/off · invite collaborator accounts (they appear only after they accept) · save as a private draft or publish.
// Gospel music (owner 2026-12-14): pick any song from P2P's Gospel collections, like Instagram; the server adds it to
// the video on publish. The original sound is kept at the volume the member chooses.

type Kind = "reel" | "photo" | "update";
type Picked = { uri: string; mimeType?: string | null; type?: string | null; width?: number; height?: number; duration?: number | null };

export default function NewMissionPost() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; projectId?: string; profileId?: string }>();
  const { user } = useAuth();
  const { colors, s } = useMissionStyles();
  const [accounts, setAccounts] = useState<MissionAccount[]>([]);
  const [asId, setAsId] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>(["reel", "photo", "update"].includes(String(params.kind)) ? (params.kind as Kind) : "photo");
  const [media, setMedia] = useState<Picked[]>([]);
  const [trimStart, setTrimStart] = useState("");
  const [trimEnd, setTrimEnd] = useState("");
  const [caption, setCaption] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [projectId, setProjectId] = useState<string | null>(typeof params.projectId === "string" ? params.projectId : null);
  const [country, setCountry] = useState("");
  const [place, setPlace] = useState("");
  const [music, setMusic] = useState<MusicChoice | null>(null);
  const [location, setLocation] = useState<ChosenLocation | null>(null);
  const [visibility, setVisibility] = useState<"public" | "followers" | "project" | "private">("public");
  const [commentsOn, setCommentsOn] = useState(true);
  const [collabQuery, setCollabQuery] = useState("");
  const [collabResults, setCollabResults] = useState<MissionAccount[]>([]);
  const [collabs, setCollabs] = useState<MissionAccount[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMyAccounts().then((r) => {
      setAccounts(r.accounts);
      const pre = r.accounts.find((a) => a.id === params.profileId) ?? r.accounts.find((a) => a.kind === "individual") ?? r.accounts[0];
      setAsId(pre?.id ?? null);
      if (!r.accounts.length) router.replace(`/missions/profile/new?then=${encodeURIComponent("/missions/post/new?kind=" + kind)}` as any);
    }).catch(() => setError("Your mission accounts couldn't load."));
  }, []);
  useEffect(() => { if (asId) getPostableProjects(asId).then((r) => setProjects(r.projects)).catch(() => setProjects([])); }, [asId]);
  useEffect(() => {
    const q = collabQuery.trim();
    if (q.length < 2) { setCollabResults([]); return; }
    const t = setTimeout(() => searchAccounts(q, true).then((r) => setCollabResults(r.profiles.filter((p) => p.id !== asId && !collabs.some((c) => c.id === p.id)))).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [collabQuery, asId, collabs]);

  async function pick(fromCamera: boolean) {
    setError(null);
    const perm = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { setError(fromCamera ? "P2P needs camera access to record." : "P2P needs access to your photos to add them."); return; }
    const opts: ImagePicker.ImagePickerOptions = kind === "reel"
      ? { mediaTypes: ["videos"], videoMaxDuration: 180, quality: 0.8 }
      : { mediaTypes: ["images"], allowsMultipleSelection: !fromCamera, selectionLimit: 10, quality: 0.85 };
    const r = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled) return;
    const picked = r.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType, type: a.type, width: a.width, height: a.height, duration: a.duration ?? null }));
    setMedia((prev) => (kind === "reel" ? picked.slice(0, 1) : [...prev, ...picked].slice(0, 10)));
  }

  const asAccount = accounts.find((a) => a.id === asId);
  const ready = useMemo(() => {
    if (!asId) return false;
    if (kind === "reel") return media.length === 1;
    if (kind === "photo") return media.length > 0;
    return !!caption.trim() || media.length > 0;
  }, [asId, kind, media, caption]);

  async function submit(publish: boolean) {
    if (!user || !asId || !ready || busy) return;
    if (visibility === "project" && !projectId) { setError("Choose a project for a project-only post."); return; }
    setError(null);
    try {
      const uploaded = [];
      for (let i = 0; i < media.length; i++) {
        setBusy(`Uploading ${i + 1} of ${media.length}…`);
        const u = await uploadPostMedia(user.id, media[i]);
        uploaded.push(kind === "reel" ? { ...u, trimStartSeconds: Number(trimStart) || undefined, trimEndSeconds: Number(trimEnd) || undefined } : u);
      }
      setBusy(publish ? "Publishing…" : "Saving draft…");
      const r = await createPost({ profileId: asId, kind, caption: caption.trim(), category, projectId, countryCode: country || null, placeLabel: place.trim(),
        visibility, commentsEnabled: commentsOn, media: uploaded, publish, collaboratorIds: collabs.map((c) => c.id), location,
        music: MUSIC_UI_ENABLED && kind !== "update" && music ? { trackId: music.track.id, startSeconds: music.startSeconds, musicVolume: music.musicVolume, originalVolume: music.originalVolume } : null });
      router.replace(`/missions/post/${r.id}` as any);
    } catch (e: any) {
      setError(e?.message || "That didn't save. Your post is still here — please try again.");
    } finally { setBusy(null); }
  }

  const images = media.filter((m) => m.type !== "video");
  return (
    <View style={s.screen}>
      <MHeader title="New mission post" />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {accounts.length > 1 ? (
          <MChoice label="Post as" value={asId} onChange={(v) => { setAsId(v); setProjectId(null); }} options={accounts.map((a) => ({ value: a.id, label: a.name, help: `${ACCOUNT_KIND_LABEL[a.kind]} · you are ${a.role === "owner" ? "the owner" : "an administrator"}` }))} />
        ) : asAccount ? <Text style={s.muted}>Posting as <Text style={s.strong}>{asAccount.name}</Text></Text> : null}

        <MSection title="Type">
          <View style={s.chips}>
            {([["reel", "Reel", "videocam-outline"], ["photo", "Photos", "images-outline"], ["update", "Update", "newspaper-outline"]] as const).map(([k, label, icon]) => (
              <TouchableOpacity key={k} onPress={() => { setKind(k); setMedia([]); }} style={[s.chip, kind === k && s.chipOn, { flexDirection: "row", alignItems: "center", gap: 6 }]} accessibilityRole="tab" accessibilityState={{ selected: kind === k }}>
                <Ionicons name={icon} size={15} color={kind === k ? colors.accentGreen : colors.textMuted} />
                <Text style={[s.chipText, kind === k && s.chipTextOn]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </MSection>

        <MSection title={kind === "reel" ? "Video" : kind === "photo" ? "Photos (up to 10)" : "Photos (optional)"}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <AppButton label={kind === "reel" ? "Choose video" : "Choose photos"} icon="folder-open-outline" variant="secondary" onPress={() => pick(false)} style={{ flex: 1 }} />
            {Platform.OS !== "web" ? <AppButton label={kind === "reel" ? "Record" : "Camera"} icon="camera-outline" variant="secondary" onPress={() => pick(true)} style={{ flex: 1 }} /> : null}
          </View>
          {images.length ? (
            <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingVertical: 10 }}>
              {images.map((m, i) => (
                <View key={m.uri + i}>
                  <Image source={{ uri: m.uri }} style={{ width: 92, height: 92, borderRadius: 10 }} accessibilityIgnoresInvertColors />
                  <TouchableOpacity onPress={() => setMedia((list) => list.filter((x) => x !== m))} style={{ position: "absolute", top: 4, right: 4 }} accessibilityRole="button" accessibilityLabel="Remove photo">
                    <Ionicons name="close-circle" size={22} color={colors.card} />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          ) : null}
          {kind === "reel" && media[0] ? (
            <View style={[s.card, { marginTop: 10 }]}>
              <Text style={s.strong}><Ionicons name="videocam" size={14} color={colors.accentGreen} /> Video selected{media[0].duration ? ` · ${Math.round((media[0].duration > 1000 ? media[0].duration / 1000 : media[0].duration))} s` : ""}</Text>
              <Text style={s.muted}>Trim (optional): play only part of the video.</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}><MField label="Start at (seconds)" value={trimStart} onChangeText={setTrimStart} keyboardType="numeric" placeholder="0" /></View>
                <View style={{ flex: 1 }}><MField label="End at (seconds)" value={trimEnd} onChangeText={setTrimEnd} keyboardType="numeric" placeholder="end" /></View>
              </View>
            </View>
          ) : null}
        </MSection>

        {MUSIC_UI_ENABLED && kind !== "update" ? <MusicSection value={music} onChange={setMusic} forPhotos={kind === "photo"} /> : null}

        <MField label="Caption" value={caption} onChangeText={setCaption} multiline maxLength={2200} placeholder="What happened? What is God doing?" />
        <CategoryDropdown value={category} onChange={setCategory} />
        <MSection title="Project (optional)">
          {projects.length ? <MChips value={projectId} onChange={setProjectId} options={projects.map((p) => ({ value: p.id, label: p.title }))} /> : <Text style={s.muted}>No projects you can post into as this account.</Text>}
        </MSection>
        <MField label="Place (optional, approximate)" value={place} onChangeText={setPlace} maxLength={80} placeholder="Add a place, city or nation" help="Never an exact address or where vulnerable people live." />
        <LocationField value={location} onChange={(v) => { setLocation(v); if (v?.countryCode && !country) setCountry(v.countryCode); if (v?.label && !place) setPlace(v.label.split(",").slice(0, 2).join(",").slice(0, 80)); }} category={category} />
        <MField label="Country code (optional)" value={country} onChangeText={(v) => setCountry(v.toUpperCase().slice(0, 2))} autoCapitalize="characters" maxLength={2} placeholder="NG" />
        <MChoice label="Who can see it" value={visibility} onChange={setVisibility} options={[
          { value: "public", label: "Everyone on P2P", icon: "earth-outline" },
          { value: "followers", label: "Followers of this account", icon: "people-outline" },
          { value: "project", label: "Project team only", icon: "flag-outline", help: "Needs a project above." },
          { value: "private", label: "Only this account's managers", icon: "lock-closed-outline" },
        ]} />
        <View style={[s.option, { marginTop: 16 }]}>
          <Text style={[s.optionLabel, { flex: 1 }]}>Allow comments</Text>
          <Switch value={commentsOn} onValueChange={setCommentsOn} accessibilityLabel="Allow comments" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
        </View>

        <MSection title="Invite collaborators (optional)">
          <Text style={s.muted}>Other missionaries, churches or ministries who worked with you. They appear on the post only after they accept — one post, no duplicates.</Text>
          {collabs.length ? (
            <View style={[s.chips, { marginTop: 8 }]}>
              {collabs.map((c) => (
                <TouchableOpacity key={c.id} onPress={() => setCollabs((l) => l.filter((x) => x.id !== c.id))} style={[s.chip, s.chipOn, { flexDirection: "row", alignItems: "center", gap: 6 }]} accessibilityRole="button" accessibilityLabel={`Remove ${c.name}`}>
                  <Text style={s.chipTextOn}>{c.name}</Text><Ionicons name="close" size={14} color={colors.accentGreen} />
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <MField label="Search accounts" value={collabQuery} onChangeText={setCollabQuery} placeholder="Church, ministry or missionary name" />
          {collabResults.slice(0, 6).map((a) => (
            <TouchableOpacity key={a.id} style={s.row} onPress={() => { setCollabs((l) => [...l, a].slice(0, 10)); setCollabQuery(""); }} accessibilityRole="button">
              <Ionicons name="add-circle-outline" size={20} color={colors.accentGreen} />
              <View style={{ flex: 1 }}><Text style={s.strong}>{a.name}{a.verified ? " ✓" : ""}</Text><Text style={s.muted}>{ACCOUNT_KIND_LABEL[a.kind]}</Text></View>
            </TouchableOpacity>
          ))}
        </MSection>

        {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
        {busy ? <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 14 }}><ActivityIndicator color={colors.accentGreen} /><Text style={s.muted}>{busy}</Text></View> : null}
        <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
          <AppButton label="Save draft" variant="secondary" icon="document-outline" disabled={!ready || !!busy} onPress={() => submit(false)} style={{ flex: 1 }} />
          <AppButton label="Publish" icon="send" disabled={!ready || !!busy} onPress={() => submit(true)} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </View>
  );
}
