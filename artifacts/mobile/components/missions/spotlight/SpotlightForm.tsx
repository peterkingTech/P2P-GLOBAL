import React from "react";
import { View, Text, TouchableOpacity, Image, Switch } from "react-native";
import type { ImagePickerAsset } from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { MField, MSection, useMissionStyles } from "@/components/missions/ui";
import { MISSION_CATEGORIES } from "@/lib/missionCategories";
import { pickSquareImage, pickWideImage } from "@/lib/pictureUpload";
import { SOCIAL_NETWORKS, SPOTLIGHT_KINDS, type Spotlight, type SpotlightInput, type SpotlightKind } from "@/lib/missionSpotlightsApi";

// The Spotlight details form (create + edit). Adapts to the profile type: a person gets a Biography, a church /
// ministry / organisation / movement gets its Background, year established and areas of operation. Only the brief's
// required fields are required (name, type, short description, country, picture) — and only to PUBLISH; a draft can
// be saved at any point.

export interface SpotlightDraft {
  kind: SpotlightKind; name: string; description: string; countryCode: string; region: string; biography: string; vision: string;
  focus: string[]; areas: string; yearEstablished: string; website: string; socialLinks: Record<string, string>;
  contactEmail: string; contactPhone: string; contactPublic: boolean; attribution: string;
  logo: ImagePickerAsset | null; logoUrl: string | null; cover: ImagePickerAsset | null; coverUrl: string | null;
}
export const emptyDraft = (kind: SpotlightKind = "individual"): SpotlightDraft => ({
  kind, name: "", description: "", countryCode: "", region: "", biography: "", vision: "", focus: [], areas: "", yearEstablished: "", website: "",
  socialLinks: {}, contactEmail: "", contactPhone: "", contactPublic: false, attribution: "", logo: null, logoUrl: null, cover: null, coverUrl: null,
});
/** An existing Spotlight / mission profile → the form (pictures stay as their current links until replaced). */
export const spotlightToDraft = (p: Spotlight): SpotlightDraft => ({
  kind: (["individual", "church", "ministry", "organisation", "movement"].includes(p.kind) ? p.kind : "organisation") as SpotlightKind,
  name: p.name ?? "", description: p.description ?? "", countryCode: p.countryCode ?? "", region: p.region ?? "", biography: p.biography ?? "",
  vision: p.vision ?? "", focus: p.focus ?? [], areas: (p.areas ?? []).join(", "), yearEstablished: p.yearEstablished ? String(p.yearEstablished) : "",
  website: p.website ?? "", socialLinks: { ...(p.socialLinks ?? {}) }, contactEmail: p.contact?.email ?? "", contactPhone: p.contact?.phone ?? "",
  contactPublic: !!p.contact?.public, attribution: p.attribution ?? "", logo: null, logoUrl: p.logoUrl, cover: null, coverUrl: p.coverUrl,
});
/** What is still needed before publishing (mirrors the server's check). */
export const draftMissing = (d: SpotlightDraft) => [
  d.name.trim().length < 2 ? "name" : null, !d.description.trim() ? "short description" : null,
  !/^[A-Za-z]{2}$/.test(d.countryCode.trim()) ? "country" : null, !d.logo && !d.logoUrl ? "profile image or logo" : null,
].filter((x): x is string => !!x);
/** Form → API fields (images are uploaded separately). */
export function draftToInput(d: SpotlightDraft, curated: boolean): SpotlightInput {
  const year = Number(d.yearEstablished);
  return {
    name: d.name.trim() || undefined, description: d.description.trim(), biography: d.biography.trim(), vision: d.vision.trim(), focus: d.focus,
    areas: d.areas.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), countryCode: d.countryCode.trim().toUpperCase(), region: d.region.trim(),
    website: d.website.trim(), socialLinks: d.socialLinks, yearEstablished: d.kind !== "individual" && Number.isInteger(year) && year > 0 ? year : null,
    contactEmail: d.contactEmail.trim(), contactPhone: d.contactPhone.trim(), contactPublic: d.contactPublic,
    ...(curated ? { attribution: d.attribution.trim() } : {}),
  };
}

export default function SpotlightForm({ value: d, onChange, curated, kindLocked, nameOptional }: {
  value: SpotlightDraft; onChange: (d: SpotlightDraft) => void; curated: boolean; kindLocked: boolean; nameOptional?: boolean;
}) {
  const { colors, s } = useMissionStyles();
  const set = <K extends keyof SpotlightDraft>(k: K, v: SpotlightDraft[K]) => onChange({ ...d, [k]: v });
  const person = d.kind === "individual";
  const pick = async (which: "logo" | "cover") => { try { const a = which === "cover" ? await pickWideImage() : await pickSquareImage(); if (a) set(which, a); } catch { /* picker closed */ } };

  return (
    <View>
      {!kindLocked ? (
        <MSection title="Profile type">
          <View style={s.chips}>
            {SPOTLIGHT_KINDS.map((k) => {
              const on = d.kind === k.value;
              return (
                <TouchableOpacity key={k.value} onPress={() => set("kind", k.value)} style={[s.chip, on && s.chipOn, { flexDirection: "row", alignItems: "center", gap: 6 }]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${k.label}. ${k.help}`}>
                  <Ionicons name={k.icon as any} size={15} color={on ? colors.accentGreen : colors.textMuted} />
                  <Text style={[s.chipText, on && s.chipTextOn]}>{k.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[s.help, { marginTop: 6 }]}>{SPOTLIGHT_KINDS.find((k) => k.value === d.kind)?.help}</Text>
        </MSection>
      ) : null}

      <MSection title="Required to publish">
        <MField label={nameOptional ? "Spotlight name (optional — your P2P name is used)" : "Spotlight name"} value={d.name} onChangeText={(v) => set("name", v)} maxLength={120}
          placeholder={person ? "e.g. Evangelist Grace Adeyemi" : d.kind === "church" ? "e.g. Grace Chapel" : "e.g. Hope Missions International"} />
        <MField label="Short description" value={d.description} onChangeText={(v) => set("description", v)} multiline maxLength={2000}
          placeholder={person ? "Who they are and the mission God has given them." : "Who they are and what they do for the Gospel."} />
        <View style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ width: 130 }}>
            <MField label="Country code" value={d.countryCode} onChangeText={(v) => set("countryCode", v.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2))} autoCapitalize="characters" maxLength={2} placeholder="NG" />
          </View>
          <View style={{ flex: 1 }}>
            <MField label="Region (optional)" value={d.region} onChangeText={(v) => set("region", v)} maxLength={80} placeholder="e.g. Lagos State" />
          </View>
        </View>
        <Text style={[s.help, { marginTop: 6 }]}>Two letters. Only the country and region are shown — never an address.</Text>
        <ImageRow label={person ? "Profile photo" : "Logo or photo"} asset={d.logo} url={d.logoUrl} round onPick={() => pick("logo")} />
      </MSection>

      <MSection title="More about them (optional)">
        <ImageRow label="Cover image" asset={d.cover} url={d.coverUrl} onPick={() => pick("cover")} />
        <MField label={person ? "Biography" : d.kind === "church" ? "Church background" : "Background"} value={d.biography} onChangeText={(v) => set("biography", v)} multiline maxLength={6000}
          placeholder={person ? "Their calling, ministry journey and the fruit of their work." : "How it began, what it does and who it serves."} />
        <MField label="Mission vision" value={d.vision} onChangeText={(v) => set("vision", v)} multiline maxLength={2000} placeholder="The vision they are working towards." />
        {!person ? <MField label="Year established" value={d.yearEstablished} onChangeText={(v) => set("yearEstablished", v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" maxLength={4} placeholder="e.g. 1998" /> : null}
        <MField label={person ? "Where they serve" : "Main areas of operation"} value={d.areas} onChangeText={(v) => set("areas", v)} maxLength={600} placeholder="e.g. Northern Ghana, Togo, Benin" help="Separate places with commas." />
        <MSection title="Mission focus">
          <View style={s.chips}>
            {MISSION_CATEGORIES.map((c) => {
              const on = d.focus.includes(c.key);
              return (
                <TouchableOpacity key={c.key} onPress={() => set("focus", on ? d.focus.filter((x) => x !== c.key) : [...d.focus, c.key].slice(0, 10))} style={[s.chip, on && s.chipOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <Text style={[s.chipText, on && s.chipTextOn]}>{c.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </MSection>
      </MSection>

      <MSection title="Website and official social media (optional)">
        <MField label="Website" value={d.website} onChangeText={(v) => set("website", v)} maxLength={200} autoCapitalize="none" keyboardType="url" placeholder="https://" />
        {SOCIAL_NETWORKS.map((n) => (
          <MField key={n.key} label={n.label} value={d.socialLinks[n.key] ?? ""} onChangeText={(v) => set("socialLinks", { ...d.socialLinks, [n.key]: v })} maxLength={200} autoCapitalize="none" keyboardType="url" placeholder="https://" />
        ))}
        <Text style={[s.help, { marginTop: 6 }]}>Only official links. Links to someone else's sermons or videos are not a licence to republish them here.</Text>
      </MSection>

      <MSection title="Contact (optional)">
        <MField label="Email" value={d.contactEmail} onChangeText={(v) => set("contactEmail", v)} maxLength={200} autoCapitalize="none" keyboardType="email-address" />
        <MField label="Phone" value={d.contactPhone} onChangeText={(v) => set("contactPhone", v)} maxLength={40} keyboardType="phone-pad" />
        <View style={[s.option, { marginTop: 12 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.optionLabel}>Show contact details publicly</Text>
            <Text style={s.help}>Off: only the people who manage this Spotlight (and P2P) see them. Turn on only with the person's or organisation's permission.</Text>
          </View>
          <Switch value={d.contactPublic} onValueChange={(v) => set("contactPublic", v)} accessibilityLabel="Show contact details publicly" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
        </View>
      </MSection>

      {curated ? (
        <MSection title="Source (P2P-curated)">
          <MField label="Where this information comes from" value={d.attribution} onChangeText={(v) => set("attribution", v)} multiline maxLength={500}
            placeholder="e.g. The ministry's official website and public annual report, checked December 2026." help="Shown on the profile with a note that P2P compiled it and that it isn't an endorsement." />
        </MSection>
      ) : null}
    </View>
  );

  function ImageRow({ label, asset, url, round, onPick }: { label: string; asset: ImagePickerAsset | null; url: string | null; round?: boolean; onPick: () => void }) {
    const uri = asset?.uri ?? url;
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 16 }}>
        {uri ? <Image source={{ uri }} style={{ width: round ? 64 : 112, height: 64, borderRadius: round ? 32 : 12 }} /> : (
          <View style={{ width: round ? 64 : 112, height: 64, borderRadius: round ? 32 : 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.cardBeige }}>
            <Ionicons name="image-outline" size={24} color={colors.accentGreen} />
          </View>
        )}
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={s.label}>{label}</Text>
          <AppButton label={uri ? "Choose another" : "Choose a picture"} icon="image-outline" size="sm" variant="secondary" onPress={onPick} />
        </View>
      </View>
    );
  }
}
