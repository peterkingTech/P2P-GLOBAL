import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { AppButton } from "@/components/ui";
import { MChoice, MField, MHeader, MSection, useMissionStyles } from "@/components/missions/ui";
import { claimSpotlight, getSpotlight, getSpotlightOptions, spotlightKindLabel, type SpotlightDetail } from "@/lib/missionSpotlightsApi";

// Claim a P2P-curated Spotlight (owner brief part 7): "this is me" or "I represent them". P2P reviews every claim —
// nothing is granted because a name, email or social account matches. Approval gives management of the SAME
// Spotlight to the claimant's existing P2P login (no new profile, no new account).

export default function ClaimSpotlight() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const [detail, setDetail] = useState<SpotlightDetail | null>(null);
  const [churches, setChurches] = useState<{ id: string; name: string }[]>([]);
  const [onBehalf, setOnBehalf] = useState<"self" | "church" | "organisation" | null>(null);
  const [churchId, setChurchId] = useState<string | null>(null);
  const [relationship, setRelationship] = useState("");
  const [evidence, setEvidence] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    getSpotlight(String(id)).then((d) => { setDetail(d); setOnBehalf(d.spotlight.kind === "individual" ? "self" : d.spotlight.kind === "church" ? "church" : "organisation"); }).catch((e) => setError(e?.message || "This Spotlight isn't available."));
    getSpotlightOptions().then((o) => setChurches(o.churches.map((c) => ({ id: c.id, name: c.name })))).catch(() => {});
  }, [id]);

  async function send() {
    if (!onBehalf) return;
    setBusy(true); setError(null);
    try {
      await claimSpotlight(String(id), { onBehalf, churchId: onBehalf === "church" ? churchId ?? undefined : undefined, relationship: relationship.trim(), evidence: evidence.trim() || undefined, contactEmail: email.trim() || undefined, contactPhone: phone.trim() || undefined });
      setDone(true);
    } catch (e: any) { setError(e?.message || "The claim wasn't sent."); } finally { setBusy(false); }
  }

  if (!detail) return <View style={s.screen}><MHeader title="Ask to manage" />{error ? <Text style={[s.text, { padding: 24 }]}>{error}</Text> : <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} />}</View>;
  const sp = detail.spotlight;
  const person = sp.kind === "individual";

  return (
    <View style={s.screen}>
      <MHeader title="Ask to manage" />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>{sp.name}</Text>
        <Text style={s.muted}>{spotlightKindLabel(sp.kind)} · curated by P2P Global</Text>
        {done ? (
          <>
            <Text style={s.ok}>Your claim was sent. A P2P administrator will review it and may contact you to confirm. You'll get a notification with the outcome.</Text>
            <AppButton label="Back to the Spotlight" onPress={() => router.back()} style={{ marginTop: 16 }} />
          </>
        ) : !detail.canClaim ? (
          <Text style={[s.text, { marginTop: 16 }]}>{detail.myClaim?.status === "pending" ? "Your claim is waiting for P2P to review it." : "This Spotlight can't be claimed — it already has an owner."}</Text>
        ) : (
          <>
            <Text style={[s.text, { marginTop: 12 }]}>
              If this is you, or you are authorised to represent {person ? "this person" : "this church or organisation"}, ask to manage this Spotlight with your own P2P login. P2P checks every claim before anything changes.
            </Text>
            <MChoice label="I am claiming for" value={onBehalf} onChange={setOnBehalf} options={[
              ...(person ? [{ value: "self" as const, label: "Myself — this is me", icon: "person-outline" }] : []),
              ...(!person ? [{ value: "church" as const, label: "A church I lead on P2P", help: churches.length ? undefined : "You don't lead a P2P church account.", icon: "home-outline" }] : []),
              ...(!person ? [{ value: "organisation" as const, label: "The ministry or organisation I represent", icon: "business-outline" }] : []),
              ...(person ? [{ value: "organisation" as const, label: "Their ministry office — I'm authorised to act for them", icon: "briefcase-outline" }] : []),
            ]} />
            {onBehalf === "church" ? (
              <MChoice label="Which church?" value={churchId} onChange={setChurchId} options={churches.map((c) => ({ value: c.id, label: c.name }))} />
            ) : null}
            <MField label="Your role or relationship" value={relationship} onChangeText={setRelationship} maxLength={200} placeholder={person ? "e.g. This is me / I'm their personal assistant" : "e.g. Senior pastor / Communications director"} />
            <MSection title="Help P2P verify it (recommended)">
              <MField label="How can P2P confirm this?" value={evidence} onChangeText={setEvidence} multiline maxLength={3000}
                placeholder="e.g. The ministry website lists me as director; you can call the office number on the website; my official email is on our letterhead." />
              <MField label="Official email (optional)" value={email} onChangeText={setEmail} maxLength={200} autoCapitalize="none" keyboardType="email-address" />
              <MField label="Phone (optional)" value={phone} onChangeText={setPhone} maxLength={40} keyboardType="phone-pad" />
              <Text style={[s.help, { marginTop: 6 }]}>Only P2P administrators reviewing your claim see these details.</Text>
            </MSection>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <AppButton label="Send claim for review" loading={busy} disabled={busy || !onBehalf || relationship.trim().length < 2 || (onBehalf === "church" && !churchId)} onPress={send} style={{ marginTop: 20 }} fullWidth />
          </>
        )}
      </ScrollView>
    </View>
  );
}
