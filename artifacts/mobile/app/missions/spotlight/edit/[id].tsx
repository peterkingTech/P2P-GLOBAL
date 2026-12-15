import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { AppButton } from "@/components/ui";
import { MHeader, useMissionStyles } from "@/components/missions/ui";
import { useAuth } from "@/contexts/AuthContext";
import { uploadMissionCover, uploadMissionLogo } from "@/lib/pictureUpload";
import SpotlightForm, { draftMissing, draftToInput, spotlightToDraft, type SpotlightDraft } from "@/components/missions/spotlight/SpotlightForm";
import SpotlightHeader from "@/components/missions/spotlight/SpotlightHeader";
import { adminUpdateSpotlight, getSpotlight, updateSpotlight, type SpotlightDetail } from "@/lib/missionSpotlightsApi";

// Edit a Spotlight. Its owner and administrators edit with their own login; a P2P-curated Spotlight is edited by P2P
// administrators (and P2P curators who accepted an administrator invitation). The server decides — this screen only
// offers editing to people the server says may edit.

export default function EditSpotlight() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { colors, s } = useMissionStyles();
  const [detail, setDetail] = useState<SpotlightDetail | null>(null);
  const [draft, setDraft] = useState<SpotlightDraft | null>(null);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    getSpotlight(String(id)).then((d) => { setDetail(d); setDraft((cur) => cur ?? spotlightToDraft(d.spotlight)); }).catch((e) => setError(e?.message || "This Spotlight isn't available."));
  }, [id]));

  const asP2P = !!detail && !detail.canManage && detail.canEditAsP2P;
  const curated = !!detail?.spotlight.curated;

  async function save() {
    if (!draft || !detail || !user) return;
    setSaving(true); setError(null);
    try {
      const input = { ...draftToInput(draft, curated) } as Record<string, unknown>;
      if (draft.logo) input.logoPath = await uploadMissionLogo(user.id, detail.spotlight.id, draft.logo);
      if (draft.cover) input.coverPath = await uploadMissionCover(user.id, detail.spotlight.id, draft.cover);
      await (asP2P ? adminUpdateSpotlight(detail.spotlight.id, { ...input, kind: draft.kind }) : updateSpotlight(detail.spotlight.id, input));
      router.back();
    } catch (e: any) { setError(e?.message || "The changes weren't saved."); } finally { setSaving(false); }
  }

  if (error && !detail) return <View style={s.screen}><MHeader title="Edit Spotlight" /><Text style={[s.text, { padding: 24 }]}>{error}</Text></View>;
  if (!detail || !draft) return <View style={s.screen}><MHeader title="Edit Spotlight" /><ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /></View>;
  if (!detail.canManage && !detail.canEditAsP2P) return <View style={s.screen}><MHeader title="Edit Spotlight" /><Text style={[s.text, { padding: 24 }]}>Only the people who manage this Spotlight can edit it.</Text></View>;
  const missing = draftMissing(draft);

  return (
    <View style={s.screen}>
      <MHeader title={preview ? "Preview" : "Edit Spotlight"} />
      <ScrollView contentContainerStyle={[s.content, { maxWidth: preview ? 1100 : 760 }]} keyboardShouldPersistTaps="handled">
        {asP2P ? <Text style={s.muted}>Editing as P2P — this Spotlight is P2P-curated.</Text> : null}
        {preview ? (
          <SpotlightHeader s={{ ...detail.spotlight, ...draftToInput(draft, curated), name: draft.name, kind: draft.kind, description: draft.description || null,
            countryCode: draft.countryCode || null, region: draft.region || null, website: draft.website || null, biography: draft.biography || null, vision: draft.vision || null,
            yearEstablished: Number(draft.yearEstablished) || null, areas: draft.areas.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), attribution: draft.attribution || null,
            logoUrl: draft.logo?.uri ?? draft.logoUrl, coverUrl: draft.cover?.uri ?? draft.coverUrl,
            contact: draft.contactEmail || draft.contactPhone ? { email: draft.contactEmail || null, phone: draft.contactPhone || null, public: draft.contactPublic } : null }} />
        ) : (
          <SpotlightForm value={draft} onChange={setDraft} curated={curated} kindLocked={!asP2P} />
        )}
        {detail.spotlight.status === "published" && missing.length ? <Text style={s.error}>It's published — keep the {missing.join(", ")}.</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}
        <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
          <AppButton label={preview ? "Back to editing" : "Preview"} variant="secondary" icon={preview ? "create-outline" : "eye-outline"} onPress={() => setPreview(!preview)} style={{ flex: 1 }} />
          <AppButton label="Save changes" loading={saving} disabled={saving || (detail.spotlight.status === "published" && missing.length > 0)} onPress={save} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </View>
  );
}
