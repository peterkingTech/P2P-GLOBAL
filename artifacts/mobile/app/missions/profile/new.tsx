import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Switch, ActivityIndicator, Image } from "react-native";
import type { ImagePickerAsset } from "expo-image-picker";
import { useAuth } from "@/contexts/AuthContext";
import { pickSquareImage, uploadMissionLogo } from "@/lib/pictureUpload";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { MHeader, MField, MChoice, MSection, useMissionStyles } from "@/components/missions/ui";
import { MISSION_CATEGORIES } from "@/lib/missionCategories";
import { createAccount, updateAccount, getMyChurches, getMyAccounts, type AccountKind } from "@/lib/missionsNetApi";

// Create a mission profile (brief "Mission profile creation and account linking"): choose the identity the mission
// runs under — yourself, a church (link an existing P2P church you lead, or a new church mission profile), a
// ministry / organisation, or another mission entity. Only churches you are authorised to manage are listed; new
// church / organisation profiles start UNVERIFIED and can ask P2P to verify them later. One profile, many projects.

export default function NewMissionProfile() {
  const router = useRouter();
  const { then } = useLocalSearchParams<{ then?: string }>();
  const { colors, s } = useMissionStyles();
  const { user } = useAuth();
  const [logo, setLogo] = useState<ImagePickerAsset | null>(null);
  const [kind, setKind] = useState<AccountKind | null>(null);
  const [churchMode, setChurchMode] = useState<"link" | "new">("link");
  const [churches, setChurches] = useState<{ id: string; name: string; place: string; verified: boolean; alreadyLinked: boolean }[]>([]);
  const [churchId, setChurchId] = useState<string | null>(null);
  const [hasIndividual, setHasIndividual] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [focus, setFocus] = useState<string[]>([]);
  const [country, setCountry] = useState("");
  const [region, setRegion] = useState("");
  const [website, setWebsite] = useState("");
  const [allowInvites, setAllowInvites] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMyChurches().then((r) => { setChurches(r.churches); if (!r.churches.some((c) => !c.alreadyLinked)) setChurchMode("new"); }).catch(() => setChurchMode("new"));
    getMyAccounts().then((r) => setHasIndividual(r.accounts.some((a) => a.kind === "individual" && a.role === "owner"))).catch(() => {});
  }, []);

  const linking = kind === "church" && churchMode === "link";
  const canSave = !!kind && !saving && (linking ? !!churchId : kind === "individual" || name.trim().length >= 2);

  async function save() {
    if (!kind || !canSave) return;
    setSaving(true); setError(null);
    try {
      const r = await createAccount({ kind, name: name.trim() || undefined, description: description.trim() || undefined, focus,
        countryCode: country.trim() || undefined, region: region.trim() || undefined, website: website.trim() || undefined,
        churchId: linking ? churchId! : undefined, allowCollabInvites: allowInvites });
      // Profile picture chosen on this screen → uploaded now that the profile exists (a failed upload doesn't lose the profile).
      if (logo && user) {
        try { await updateAccount(r.id, { logoPath: await uploadMissionLogo(user.id, r.id, logo) }); } catch { /* can be added later in Settings */ }
      }
      router.replace((typeof then === "string" && then.startsWith("/missions/") ? then : `/missions/manage/${r.id}`) as any);
    } catch (e: any) {
      setError(e?.message || "The profile couldn't be created.");
    } finally { setSaving(false); }
  }

  return (
    <View style={s.screen}>
      <MHeader title="New mission profile" />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.text}>A mission profile is who is behind the mission work. One profile can run many projects, and several trusted people can help manage it with their own logins.</Text>
        <MChoice label="Who will this mission run under?" value={kind} onChange={setKind} options={[
          { value: "individual", label: "Myself — Individual Missionary", help: hasIndividual ? "You already have one." : "Linked to your own P2P account.", icon: "person-outline" },
          { value: "church", label: "A church", help: "Link a P2P church you lead, or create a church mission profile.", icon: "home-outline" },
          { value: "organisation", label: "A ministry or organisation", help: "Starts unverified until P2P verifies it.", icon: "business-outline" },
          { value: "other", label: "Another mission entity", help: "A missionary network or mission partnership.", icon: "git-network-outline" },
        ]} />

        {kind === "church" ? (
          <MSection title="Church">
            <MChoice value={churchMode} onChange={setChurchMode} options={[
              { value: "link", label: "Use an existing P2P church account", help: churches.length ? "Only churches where you are senior or discipleship pastor are listed." : "You don't lead a P2P church account yet." },
              { value: "new", label: "Create a new church mission profile", help: "Shown as unverified. It can be linked to a P2P church later." },
            ]} />
            {churchMode === "link" ? (
              churches.length ? churches.map((c) => (
                <TouchableOpacity key={c.id} disabled={c.alreadyLinked} onPress={() => setChurchId(c.id)} style={[s.option, { marginTop: 8 }, churchId === c.id && s.optionOn, c.alreadyLinked && { opacity: 0.5 }]} accessibilityRole="radio" accessibilityState={{ checked: churchId === c.id, disabled: c.alreadyLinked }}>
                  <Ionicons name="home" size={18} color={colors.accentGreen} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.optionLabel}>{c.name}{c.verified ? " ✓" : ""}</Text>
                    <Text style={s.help}>{c.alreadyLinked ? "Already has a mission profile" : c.place || "P2P church"}</Text>
                  </View>
                </TouchableOpacity>
              )) : <Text style={[s.muted, { marginTop: 8 }]}>No church accounts to link.</Text>
            ) : null}
          </MSection>
        ) : null}

        {kind && !linking ? (
          <>
            <MField label={kind === "individual" ? "Profile name (optional — your P2P name is used)" : "Name"} value={name} onChangeText={setName} maxLength={120} placeholder={kind === "church" ? "e.g. Grace Chapel Missions" : kind === "individual" ? "" : "e.g. Hope Missions International"} />
            <MField label="About" value={description} onChangeText={setDescription} multiline maxLength={2000} placeholder="What God has called you to, and where." />
            <MSection title="Mission focus">
              <View style={s.chips}>
                {MISSION_CATEGORIES.map((c) => {
                  const on = focus.includes(c.key);
                  return (
                    <TouchableOpacity key={c.key} onPress={() => setFocus((f) => (on ? f.filter((x) => x !== c.key) : [...f, c.key]))} style={[s.chip, on && s.chipOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                      <Text style={[s.chipText, on && s.chipTextOn]}>{c.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </MSection>
            <MField label="Country code (optional)" value={country} onChangeText={(v) => setCountry(v.toUpperCase().slice(0, 2))} autoCapitalize="characters" maxLength={2} placeholder="NG" help="Two letters. Only the country and region are ever shown — never an address." />
            <MField label="Region (optional)" value={region} onChangeText={setRegion} maxLength={80} placeholder="e.g. Lagos State" />
            {kind !== "individual" ? <MField label="Website (optional)" value={website} onChangeText={setWebsite} maxLength={200} autoCapitalize="none" keyboardType="url" placeholder="https://" /> : null}
          </>
        ) : null}

        {kind ? (
          <MSection title="Profile picture">
            <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
              {logo ? <Image source={{ uri: logo.uri }} style={{ width: 72, height: 72, borderRadius: 36 }} /> : (
                <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.cardBeige }}>
                  <Ionicons name={kind === "church" ? "home" : kind === "organisation" ? "business" : "person"} size={28} color={colors.accentGreen} />
                </View>
              )}
              <AppButton label={logo ? "Choose another" : "Choose a picture"} icon="image-outline" size="sm" variant="secondary"
                onPress={async () => { try { const a = await pickSquareImage(); if (a) setLogo(a); } catch (e: any) { setError(e?.message ?? "Couldn't open your photos."); } }} />
            </View>
            <Text style={[s.help, { marginTop: 6 }]}>{linking ? "Optional — a logo or photo for this mission profile." : "A logo for a church or ministry, or your photo."}</Text>
          </MSection>
        ) : null}

        {kind ? (
          <View style={[s.option, { marginTop: 16 }]}>
            <View style={{ flex: 1 }}>
              <Text style={s.optionLabel}>Accept collaboration invitations</Text>
              <Text style={s.help}>Other accounts can invite this profile to appear on their posts. You always decide before your name appears.</Text>
            </View>
            <Switch value={allowInvites} onValueChange={setAllowInvites} accessibilityLabel="Accept collaboration invitations" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
          </View>
        ) : null}

        {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
        {kind ? <AppButton label={saving ? "Creating…" : "Create mission profile"} fullWidth loading={saving} disabled={!canSave} onPress={save} style={{ marginTop: 20 }} /> : null}
        {saving ? <ActivityIndicator style={{ marginTop: 10 }} color={colors.accentGreen} /> : null}
      </ScrollView>
    </View>
  );
}
