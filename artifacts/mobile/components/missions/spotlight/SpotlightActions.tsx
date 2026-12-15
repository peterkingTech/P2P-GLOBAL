import React, { useState } from "react";
import { View, Text, TouchableOpacity, TextInput } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { useMissionStyles } from "@/components/missions/ui";
import { publishSpotlight, reportSpotlight, withdrawClaim, REPORT_REASONS, type SpotlightDetail, adminSetFeatured } from "@/lib/missionSpotlightsApi";

// What this person can do with a Spotlight — exactly what the server said they may do (SpotlightDetail):
//   managers: status (draft / published / hidden by P2P + reason), Edit, Publish / back to draft;
//   P2P administrators: Edit as P2P (curated only), open it in the Admin Centre;
//   everyone else: "Is this you? Ask to manage it" (curated only), their claim's status, Report.

export default function SpotlightActions({ detail: d, onChanged }: { detail: SpotlightDetail; onChanged: () => void }) {
  const router = useRouter();
  const { colors, s } = useMissionStyles();
  const sp = d.spotlight;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); setMsg(done); onChanged(); } catch (e: any) { setErr(e?.message || "That didn't work."); } finally { setBusy(false); }
  };

  const statusText = sp.status === "published" ? "Published in Mission Spotlights" : sp.status === "hidden" ? "Hidden by P2P" : "Draft — only the people who manage it can see it in Spotlights";

  return (
    <View style={{ marginTop: 14, gap: 10 }}>
      {d.canManage || d.isSpotlightAdmin ? (
        <View style={[s.card, { flexDirection: "row", alignItems: "center", gap: 10 }]}>
          <Ionicons name={sp.status === "published" ? "megaphone-outline" : sp.status === "hidden" ? "eye-off-outline" : "document-outline"} size={20} color={colors.accentGreen} />
          <View style={{ flex: 1 }}>
            <Text style={s.strong}>{statusText}</Text>
            {sp.status === "hidden" && sp.hiddenReason ? <Text style={s.muted}>Reason: {sp.hiddenReason}. Contact P2P to review it.</Text> : null}
            {sp.status !== "published" && !d.readyToPublish ? <Text style={s.muted}>To publish, add the {d.missing.join(", ")}.</Text> : null}
          </View>
        </View>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {d.canManage ? (
          <>
            <AppButton label="Edit Spotlight" icon="create-outline" variant="secondary" onPress={() => router.push(`/missions/spotlight/edit/${sp.id}` as any)} style={{ flexGrow: 1 }} />
            {sp.status === "draft" ? <AppButton label="Publish" icon="megaphone-outline" loading={busy} disabled={busy || !d.readyToPublish} onPress={() => run(() => publishSpotlight(sp.id, true), "Published in Mission Spotlights.")} style={{ flexGrow: 1 }} /> : null}
            {sp.status === "published" ? <AppButton label="Back to draft" icon="arrow-undo-outline" variant="secondary" loading={busy} disabled={busy} onPress={() => run(() => publishSpotlight(sp.id, false), "Taken out of Mission Spotlights. It's a draft again.")} style={{ flexGrow: 1 }} /> : null}
          </>
        ) : null}
        {!d.canManage && d.canEditAsP2P ? <AppButton label="Edit as P2P" icon="create-outline" variant="secondary" onPress={() => router.push(`/missions/spotlight/edit/${sp.id}` as any)} style={{ flexGrow: 1 }} /> : null}
        {d.isSpotlightAdmin && sp.status === "published" ? (
          <AppButton label={sp.featured ? "Remove from Featured" : "Feature in Spotlights"} icon={sp.featured ? "star" : "star-outline"} variant="secondary" loading={busy} disabled={busy}
            onPress={() => run(() => adminSetFeatured(sp.id, !sp.featured), sp.featured ? "Removed from Featured." : "Featured in Mission Spotlights.")} style={{ flexGrow: 1 }} />
        ) : null}
        {d.isSpotlightAdmin ? <AppButton label="Manage in Admin Centre" icon="shield-outline" variant="secondary" onPress={() => router.push(`/admin/mission-spotlights?focus=${sp.id}` as any)} style={{ flexGrow: 1 }} /> : null}
      </View>

      {d.canClaim ? (
        <TouchableOpacity onPress={() => router.push(`/missions/spotlight/claim/${sp.id}` as any)} style={[s.option]} accessibilityRole="button">
          <Ionicons name="hand-right-outline" size={20} color={colors.accentGreen} />
          <View style={{ flex: 1 }}>
            <Text style={s.optionLabel}>{sp.kind === "individual" ? "Is this you?" : "Do you represent them?"} Ask to manage this Spotlight</Text>
            <Text style={s.help}>P2P reviews every request before anything changes.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
      {d.myClaim && !d.canManage ? (
        <View style={[s.card, { flexDirection: "row", alignItems: "center", gap: 10 }]}>
          <Ionicons name="hourglass-outline" size={18} color={colors.accentGreen} />
          <Text style={[s.text, { flex: 1 }]}>
            {d.myClaim.status === "pending" ? "Your request to manage this Spotlight is waiting for P2P." : d.myClaim.status === "rejected" ? `P2P didn't approve your request.${d.myClaim.note ? ` ${d.myClaim.note}` : ""}` : d.myClaim.status === "withdrawn" ? "You withdrew your request." : "Your request was approved."}
          </Text>
          {d.myClaim.status === "pending" ? <AppButton label="Withdraw" size="sm" variant="secondary" disabled={busy} onPress={() => run(() => withdrawClaim(sp.id, d.myClaim!.id), "Request withdrawn.")} /> : null}
        </View>
      ) : null}

      {!d.canManage ? (
        reporting ? (
          <View style={[s.card, { gap: 8 }]}>
            <Text style={s.strong}>Report this Spotlight</Text>
            <Text style={s.help}>Tell P2P what's wrong. Reports are private — the Spotlight's managers don't see who sent them.</Text>
            <View style={s.chips}>
              {REPORT_REASONS.map((r) => (
                <TouchableOpacity key={r.value} onPress={() => setReason(r.value)} style={[s.chip, reason === r.value && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: reason === r.value }}>
                  <Text style={[s.chipText, reason === r.value && s.chipTextOn]}>{r.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput value={details} onChangeText={setDetails} multiline maxLength={2000} placeholder="Details (optional) — e.g. which photo or video, and who owns it" placeholderTextColor={colors.textMuted} style={[s.input, { minHeight: 80, textAlignVertical: "top" }]} accessibilityLabel="Report details" />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <AppButton label="Cancel" size="sm" variant="secondary" onPress={() => setReporting(false)} style={{ flex: 1 }} />
              <AppButton label="Send report" size="sm" loading={busy} disabled={busy || !reason} onPress={() => run(async () => { await reportSpotlight(sp.id, reason!, details.trim() || undefined); setReporting(false); setReason(null); setDetails(""); }, "Thank you — P2P will review it.")} style={{ flex: 1 }} />
            </View>
          </View>
        ) : (
          <TouchableOpacity onPress={() => setReporting(true)} style={{ alignSelf: "flex-start", minHeight: 36, justifyContent: "center" }} accessibilityRole="button">
            <Text style={[s.muted, { textDecorationLine: "underline" }]}>Report inaccurate or unauthorised content</Text>
          </TouchableOpacity>
        )
      ) : null}
      {msg ? <Text style={s.ok}>{msg}</Text> : null}
      {err ? <Text style={s.error}>{err}</Text> : null}
    </View>
  );
}
