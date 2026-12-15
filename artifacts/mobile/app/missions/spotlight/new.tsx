import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { MHeader, MSection, useMissionStyles } from "@/components/missions/ui";
import { useAuth } from "@/contexts/AuthContext";
import { uploadMissionCover, uploadMissionLogo } from "@/lib/pictureUpload";
import SpotlightForm, { draftMissing, draftToInput, emptyDraft, spotlightToDraft, type SpotlightDraft } from "@/components/missions/spotlight/SpotlightForm";
import SpotlightHeader from "@/components/missions/spotlight/SpotlightHeader";
import {
  adminCreateSpotlight, adminSetVisibility, adminUpdateSpotlight, createSpotlight, getSpotlight, getSpotlightOptions, publishSpotlight, spotlightKindLabel, updateSpotlight,
  type SpotlightError, type SpotlightOptions, type SpotlightKind,
} from "@/lib/missionSpotlightsApi";

// Create a Mission Spotlight (owner brief 2026-12-14, parts 1–4). Step 1 shows ONLY the routes this person may use:
//   • Myself — reuses their own P2P account and individual mission profile (no second account, no duplicate);
//   • A P2P church they pastor — reuses the church account;
//   • One of their mission accounts (church / ministry / organisation they own or administer);
//   • A new church / ministry / organisation / movement they represent;
//   • Someone not on P2P yet — P2P administrators only (P2P-curated, nobody owns it until a claim is approved).
// Step 2: details (adapts to the type). Step 3: preview, then save as a draft or publish.

type Route = { mode: "self" } | { mode: "church"; churchId: string; name: string } | { mode: "account"; accountId: string; name: string; kind: string }
  | { mode: "new" } | { mode: "external" };

export default function NewSpotlight() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { user } = useAuth();
  const { colors, s } = useMissionStyles();
  const [opts, setOpts] = useState<SpotlightOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [step, setStep] = useState<"route" | "details" | "preview">("route");
  const [draft, setDraft] = useState<SpotlightDraft>(emptyDraft());
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dups, setDups] = useState<SpotlightError["duplicates"] | null>(null);

  useEffect(() => {
    getSpotlightOptions().then((o) => {
      setOpts(o);
      if (params.mode === "external" && o.isSpotlightAdmin) choose({ mode: "external" });
    }).catch((e) => setLoadError(e?.message || "Mission Spotlights couldn't load."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(r: Route) {
    setRoute(r); setError(null); setDups(null);
    const kind: SpotlightKind = r.mode === "self" ? "individual" : r.mode === "church" ? "church" : r.mode === "account" ? ((["church", "ministry", "organisation", "movement"].includes(r.kind) ? r.kind : "organisation") as SpotlightKind) : r.mode === "external" ? "individual" : "ministry";
    setDraft({ ...emptyDraft(kind), name: r.mode === "church" || r.mode === "account" ? r.name : "" });
    setStep("details");
    // Turning an EXISTING mission profile into a Spotlight: start from what it already says, never blank it.
    const existingId = r.mode === "account" ? r.accountId : r.mode === "self" ? opts?.self.profileId : r.mode === "church" ? opts?.churches.find((c) => c.id === r.churchId)?.profileId : null;
    if (existingId) {
      getSpotlight(existingId).then(({ spotlight: p }) => setDraft((d) => ({ ...spotlightToDraft(p), kind: d.kind }))).catch(() => { /* start blank */ });
    }
  }

  const curated = route?.mode === "external";
  const kindLocked = route?.mode === "self" || route?.mode === "church" || route?.mode === "account";
  const missing = draftMissing({ ...draft, name: route?.mode === "self" && !draft.name ? "x".repeat(2) : draft.name });

  async function save(publish: boolean, confirmNotDuplicate = false) {
    if (!route || !user) return;
    setSaving(publish ? "publish" : "draft"); setError(null);
    let id: string | null = null;
    try {
      const input = draftToInput(draft, curated);
      if (route.mode === "external") {
        if (!input.name) throw new Error("Give the Spotlight a name.");
        id = (await adminCreateSpotlight({ ...input, name: input.name, kind: draft.kind, confirmNotDuplicate })).id;
      } else {
        id = (await createSpotlight({ ...input, mode: route.mode, kind: route.mode === "new" ? draft.kind : undefined,
          churchId: route.mode === "church" ? route.churchId : undefined, accountId: route.mode === "account" ? route.accountId : undefined, confirmNotDuplicate })).id;
      }
      // Pictures go into the uploader's own folder now that the profile exists.
      const pics: { logoPath?: string; coverPath?: string } = {};
      if (draft.logo) pics.logoPath = await uploadMissionLogo(user.id, id, draft.logo);
      if (draft.cover) pics.coverPath = await uploadMissionCover(user.id, id, draft.cover);
      if (pics.logoPath || pics.coverPath) await (curated ? adminUpdateSpotlight(id, pics) : updateSpotlight(id, pics));
      if (publish) await (curated ? adminSetVisibility(id, "published") : publishSpotlight(id, true));
      router.replace(`/missions/profile/${id}` as any);
    } catch (e: any) {
      const err = e as SpotlightError;
      if (err.duplicates?.length) { setDups(err.duplicates); setError(err.message); }
      else if (err.status === 409 && err.id) { setError(err.message); setDups([{ id: err.id, name: "The existing profile", kind: draft.kind, countryCode: null, isSpotlight: false, curated: false }]); }
      else setError(id ? `The Spotlight was saved, but: ${err.message}. Open it to finish.` : err.message || "The Spotlight couldn't be saved.");
      if (id) router.replace(`/missions/profile/${id}` as any);
    } finally { setSaving(null); }
  }

  const header = step === "route" ? "New Mission Spotlight" : step === "details" ? "Spotlight details" : "Preview";
  return (
    <View style={s.screen}>
      <MHeader title={header} />
      <ScrollView contentContainerStyle={[s.content, { maxWidth: step === "preview" ? 1100 : 760 }]} keyboardShouldPersistTaps="handled">
        {loadError ? <Text style={s.error}>{loadError}</Text> : !opts ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /> : step === "route" ? (
          <>
            <Text style={s.text}>Mission Spotlights showcase the people and organisations advancing the Gospel. A Spotlight is a profile — it doesn't create a new login, and its posts, projects and team stay in Missions.</Text>
            <MSection title="Who is this Spotlight for?">
              <RouteRow icon="person-outline" title={opts.self.isSpotlight ? "Myself — open my Spotlight" : "Myself"}
                text={opts.self.profileId ? "Uses your existing mission profile and P2P account." : "Uses your own P2P account. No new login."}
                onPress={() => (opts.self.isSpotlight && opts.self.profileId ? router.replace(`/missions/profile/${opts.self.profileId}` as any) : choose({ mode: "self" }))} />
              {opts.churches.map((c) => (
                <RouteRow key={c.id} icon="home-outline" title={`${c.name} — my church`} disabled={!!c.profileId && !c.canManageProfile}
                  text={c.profileId && !c.canManageProfile ? "Already has a mission profile managed by someone else. Ask them to add you." : `P2P church account${c.place ? ` · ${c.place}` : ""}. You lead it, so you can create its Spotlight.`}
                  onPress={() => choose({ mode: "church", churchId: c.id, name: c.name })} />
              ))}
              {opts.accounts.map((a) => (
                <RouteRow key={a.id} icon="business-outline" title={a.isSpotlight ? `${a.name} — open Spotlight` : a.name}
                  text={`${spotlightKindLabel(a.kind)} mission account · you are ${a.role === "owner" ? "the owner" : "an administrator"}`}
                  onPress={() => (a.isSpotlight ? router.replace(`/missions/profile/${a.id}` as any) : choose({ mode: "account", accountId: a.id, name: a.name, kind: a.kind }))} />
              ))}
              <RouteRow icon="add-circle-outline" title="A church, ministry, organisation or movement I represent"
                text="Creates its mission profile with you as the owner. It shows as not verified until P2P verifies it." onPress={() => choose({ mode: "new" })} />
              {opts.isSpotlightAdmin ? (
                <RouteRow icon="ribbon-outline" title="Someone who isn't on P2P (P2P-curated)"
                  text="P2P administrators only. P2P maintains it until the person or organisation claims it and P2P approves the claim." onPress={() => choose({ mode: "external" })} />
              ) : null}
            </MSection>
          </>
        ) : step === "details" ? (
          <>
            <Text style={s.muted}>{route?.mode === "external" ? "P2P-curated · nobody owns it until a claim is approved" : route?.mode === "self" ? "For yourself" : route?.mode === "church" || route?.mode === "account" ? `For ${route.name}` : "You will be the owner"}</Text>
            <SpotlightForm value={draft} onChange={setDraft} curated={curated} kindLocked={kindLocked} nameOptional={route?.mode === "self"} />
            {error ? <Text style={s.error}>{error}</Text> : null}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
              <AppButton label="Back" variant="secondary" onPress={() => setStep("route")} style={{ flex: 1 }} />
              <AppButton label="Preview" icon="eye-outline" onPress={() => { setError(null); setStep("preview"); }} style={{ flex: 2 }} />
            </View>
          </>
        ) : (
          <>
            <SpotlightHeader s={{
              name: draft.name || (route?.mode === "self" ? "Your name" : ""), kind: draft.kind, description: draft.description || null, focus: draft.focus,
              countryCode: draft.countryCode || null, region: draft.region || null, website: draft.website || null, verified: false, verification: "unverified",
              logoUrl: draft.logo?.uri ?? draft.logoUrl, coverUrl: draft.cover?.uri ?? draft.coverUrl, biography: draft.biography || null, vision: draft.vision || null,
              yearEstablished: Number(draft.yearEstablished) || null, socialLinks: Object.fromEntries(Object.entries(draft.socialLinks).filter(([, v]) => v.trim())),
              areas: draft.areas.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), attribution: draft.attribution || null, curated,
              contact: draft.contactEmail || draft.contactPhone ? { email: draft.contactEmail || null, phone: draft.contactPhone || null, public: draft.contactPublic } : null,
            }} />
            <View style={[s.card, { marginTop: 18 }]}>
              <Text style={s.strong}>{missing.length ? "Save it as a draft for now" : "Ready to publish"}</Text>
              <Text style={s.muted}>{missing.length ? `To publish in Mission Spotlights, add the ${missing.join(", ")}.` : "Publishing shows it in Mission Spotlights. It stays marked “Not verified” until P2P verifies it."}</Text>
            </View>
            {dups?.length ? (
              <View style={[s.card, { marginTop: 12 }]}>
                <Text style={s.strong}>Is it one of these?</Text>
                {dups.map((d) => (
                  <TouchableOpacity key={d.id} style={s.row} onPress={() => router.push(`/missions/profile/${d.id}` as any)} accessibilityRole="link">
                    <Ionicons name="open-outline" size={18} color={colors.accentGreen} />
                    <Text style={[s.text, { flex: 1 }]}>{d.name}{d.countryCode ? ` · ${d.countryCode}` : ""}{d.curated ? " · curated by P2P" : ""}</Text>
                  </TouchableOpacity>
                ))}
                <Text style={[s.help, { marginTop: 6 }]}>If it's yours, open it and ask to manage it instead of creating a second profile.</Text>
                <AppButton label="It's a different one — create anyway" variant="secondary" size="sm" onPress={() => save(false, true)} style={{ marginTop: 8 }} />
              </View>
            ) : error ? <Text style={s.error}>{error}</Text> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 20 }}>
              <AppButton label="Edit" variant="secondary" icon="create-outline" onPress={() => setStep("details")} style={{ flexGrow: 1 }} />
              <AppButton label="Save as draft" variant="secondary" loading={saving === "draft"} disabled={!!saving} onPress={() => save(false)} style={{ flexGrow: 1 }} />
              <AppButton label="Publish" icon="megaphone-outline" loading={saving === "publish"} disabled={!!saving || missing.length > 0} onPress={() => save(true)} style={{ flexGrow: 2 }} />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );

  function RouteRow({ icon, title, text, onPress, disabled }: { icon: string; title: string; text: string; onPress: () => void; disabled?: boolean }) {
    return (
      <TouchableOpacity disabled={disabled} onPress={onPress} style={[s.option, { marginTop: 8 }, disabled && { opacity: 0.5 }]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} accessibilityLabel={`${title}. ${text}`}>
        <Ionicons name={icon as any} size={22} color={colors.accentGreen} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.optionLabel}>{title}</Text>
          <Text style={s.help}>{text}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    );
  }
}
