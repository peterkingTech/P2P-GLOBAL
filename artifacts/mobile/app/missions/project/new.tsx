import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, Switch } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { AppButton } from "@/components/ui";
import { MHeader, MField, MChoice, MChips, MSection, useMissionStyles } from "@/components/missions/ui";
import { CategoryDropdown } from "@/components/missions/CategoryDropdown";
import { LocationField } from "@/components/missions/LocationPicker";
import type { ChosenLocation } from "@/lib/missionsMapApi";
import { getMyAccounts, createProject, ACCOUNT_KIND_LABEL, type MissionAccount } from "@/lib/missionsNetApi";

// Start a mission project under one of your accounts (owner or administrator). The project gets its own team and a
// Mission Journey that starts with "Project created". Location is a region only; the map is off unless chosen.
export default function NewMissionProject() {
  const router = useRouter();
  const params = useLocalSearchParams<{ profileId?: string }>();
  const { colors, s } = useMissionStyles();
  const [accounts, setAccounts] = useState<MissionAccount[]>([]);
  const [asId, setAsId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [country, setCountry] = useState("");
  const [region, setRegion] = useState("");
  const [location, setLocation] = useState<ChosenLocation | null>(null);
  const [visibility, setVisibility] = useState<"public" | "members" | "private">("public");
  const [onMap, setOnMap] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMyAccounts().then((r) => {
      const usable = r.accounts.filter((a) => a.role === "owner" || a.role === "admin");
      setAccounts(usable);
      setAsId((usable.find((a) => a.id === params.profileId) ?? usable[0])?.id ?? null);
      if (!usable.length) router.replace(`/missions/profile/new?then=${encodeURIComponent("/missions/project/new")}` as any);
    }).catch(() => setError("Your mission accounts couldn't load."));
  }, []);

  async function save() {
    if (!asId || title.trim().length < 2) return;
    setSaving(true); setError(null);
    try {
      const r = await createProject({ profileId: asId, title: title.trim(), description: description.trim(), category, countryCode: country || null, region: region.trim(), visibility, showOnMap: onMap, location });
      router.replace(`/missions/project/${r.id}` as any);
    } catch (e: any) { setError(e?.message || "The project couldn't be created."); }
    finally { setSaving(false); }
  }

  return (
    <View style={s.screen}>
      <MHeader title="New mission project" />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {accounts.length > 1 ? <MChoice label="Project of" value={asId} onChange={setAsId} options={accounts.map((a) => ({ value: a.id, label: a.name, help: ACCOUNT_KIND_LABEL[a.kind] }))} /> : null}
        <MField label="Title" value={title} onChangeText={setTitle} maxLength={140} placeholder="e.g. Easter Outreach in Lagos" />
        <MField label="About the project" value={description} onChangeText={setDescription} multiline maxLength={4000} placeholder="What is the mission, who is it for, and what are you trusting God for?" />
        <CategoryDropdown value={category} onChange={setCategory} />
        <MField label="Country code (optional)" value={country} onChangeText={(v) => setCountry(v.toUpperCase().slice(0, 2))} autoCapitalize="characters" maxLength={2} placeholder="NG" />
        <LocationField value={location} onChange={(v) => { setLocation(v); if (v) setOnMap(true); if (v?.countryCode && !country) setCountry(v.countryCode); }} category={category} />
        <MField label="Region (optional)" value={region} onChangeText={setRegion} maxLength={80} placeholder="e.g. Northern Nigeria" help="A region only — never an address or the exact place of vulnerable people." />
        <MChoice label="Who can see the project" value={visibility} onChange={setVisibility} options={[
          { value: "public", label: "Everyone on P2P", icon: "earth-outline" },
          { value: "members", label: "Signed-in P2P members", icon: "people-outline" },
          { value: "private", label: "Project team only", icon: "lock-closed-outline" },
        ]} />
        <View style={[s.option, { marginTop: 16 }]}>
          <View style={{ flex: 1 }}><Text style={s.optionLabel}>Show on the Missions Map</Text><Text style={s.help}>By region and country only. Off by default.</Text></View>
          <Switch value={onMap} onValueChange={setOnMap} accessibilityLabel="Show on the Missions Map" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
        </View>
        {error ? <Text style={s.error}>{error}</Text> : null}
        <AppButton label="Create project" fullWidth loading={saving} disabled={!asId || title.trim().length < 2 || saving} onPress={save} style={{ marginTop: 20 }} />
      </ScrollView>
    </View>
  );
}
