import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, useWindowDimensions } from "react-native";
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { timeAgo } from "@/lib/timeFormat";
import { getAccount } from "@/lib/missionsNetApi";
import {
  adminClaims, adminDecideClaim, adminRemovePost, adminInviteCurator, adminReports, adminResolveReport, adminRevokeAccess, adminSetVerification, adminSetVisibility,
  adminSpotlightHistory, adminSpotlightOverview, spotlightKindLabel, REPORT_REASONS, type AdminClaim, type Spotlight,
} from "@/lib/missionSpotlightsApi";

// Mission Spotlights in the Admin Centre (owner brief 2026-12-14, part 11): create P2P-curated Spotlights, edit them,
// publish / hide, verify (verification admins), review claims and reports, invite P2P curators, revoke delegated access
// and read each Spotlight's ownership + administration history. Every decision asks for a reason, which the server
// records in the Spotlight's history and the Admin Centre audit. Roles: super_admin, admin_content, admin_verification,
// admin_moderation (the server decides; verification itself needs admin_verification).

type Tab = "spotlights" | "claims" | "reports";
type History = Awaited<ReturnType<typeof adminSpotlightHistory>> & { posts: { id: string; caption: string | null; kind: string; at: string | null }[] };
const REASON_LABEL = Object.fromEntries(REPORT_REASONS.map((r) => [r.value, r.label])) as Record<string, string>;

export default function MissionSpotlightsAdmin() {
  const router = useRouter();
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const { colors, s } = useMissionStyles();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>("spotlights");
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof adminSpotlightOverview>> | null>(null);
  const [claims, setClaims] = useState<AdminClaim[] | null>(null);
  const [reports, setReports] = useState<Awaited<ReturnType<typeof adminReports>>["reports"] | null>(null);
  const [reason, setReason] = useState("");
  const [filter, setFilter] = useState<"all" | "draft" | "published" | "hidden" | "curated">("all");
  const [open, setOpen] = useState<string | null>(typeof focus === "string" ? focus : null);
  const [history, setHistory] = useState<Record<string, History>>({});
  const [curator, setCurator] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [o, c, r] = await Promise.all([adminSpotlightOverview(), adminClaims(), adminReports()]);
      setOverview(o); setClaims(c.claims); setReports(r.reports);
    } catch (e: any) { setError(e?.message || "Mission Spotlights couldn't load."); setOverview((x) => x ?? { ready: false, spotlights: [], pendingClaims: 0, openReports: 0, pendingVerifications: 0 }); setClaims((x) => x ?? []); setReports((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const act = async (fn: () => Promise<unknown>, done: string, after?: () => void) => {
    setNote(null); setError(null);
    try { await fn(); setNote(done); after?.(); await load(); } catch (e: any) { setError(e?.message || "That didn't work."); }
  };
  const loadHistory = async (id: string) => {
    try {
      const [h, acct] = await Promise.all([adminSpotlightHistory(id), getAccount(id).catch(() => null)]);
      const posts = (acct?.posts ?? []).map((p) => ({ id: p.id, caption: p.caption, kind: p.kind, at: p.publishedAt }));
      setHistory((m) => ({ ...m, [id]: { ...h, posts } }));
    } catch (e: any) { setError(e?.message || "History couldn't load."); }
  };
  const toggle = (id: string) => { const next = open === id ? null : id; setOpen(next); if (next && !history[next]) void loadHistory(next); };
  React.useEffect(() => { if (open && !history[open]) void loadHistory(open); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  const list = (overview?.spotlights ?? []).filter((x) => filter === "all" ? true : filter === "curated" ? x.curated : x.status === filter);
  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}><Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text></TouchableOpacity>
  );
  const Btn = ({ label, onPress, icon }: { label: string; onPress: () => void; icon?: string }) => (
    <TouchableOpacity style={[s.chip, { flexDirection: "row", alignItems: "center", gap: 6 }]} onPress={onPress} accessibilityRole="button">
      {icon ? <Ionicons name={icon as any} size={14} color={colors.accentGreen} /> : null}<Text style={s.chipText}>{label}</Text>
    </TouchableOpacity>
  );
  const need = (what: string) => { if (!reason.trim()) { setError(`Write the ${what} in the box at the top first — it is recorded.`); return false; } return true; };

  const SpotRow = ({ x }: { x: Spotlight }) => {
    const h = history[x.id];
    const expanded = open === x.id;
    return (
      <View style={[s.card, { marginTop: 12 }]}>
        <TouchableOpacity onPress={() => toggle(x.id)} style={{ flexDirection: "row", alignItems: "center", gap: 10 }} accessibilityRole="button" accessibilityState={{ expanded }}>
          <View style={{ flex: 1 }}>
            <Text style={s.strong}>{x.name}{x.verified ? " ✓" : ""}</Text>
            <Text style={s.muted}>{[spotlightKindLabel(x.kind), x.status === "published" ? "Published" : x.status === "hidden" ? "Hidden" : "Draft", x.curated ? "P2P-curated" : "Owner-managed", x.verified ? "Verified" : x.verification === "pending" ? "Verification pending" : "Not verified", x.countryCode].filter(Boolean).join(" · ")}</Text>
          </View>
          <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
        </TouchableOpacity>
        {expanded ? (
          <View style={{ gap: 10, marginTop: 8 }}>
            {x.hiddenReason ? <Text style={s.muted}>Hidden because: {x.hiddenReason}</Text> : null}
            <View style={s.chips}>
              <Btn label="Open" icon="open-outline" onPress={() => router.push(`/missions/profile/${x.id}` as any)} />
              {x.curated ? <Btn label="Edit" icon="create-outline" onPress={() => router.push(`/missions/spotlight/edit/${x.id}` as any)} /> : null}
              {x.status !== "published" ? <Btn label="Publish" icon="megaphone-outline" onPress={() => act(() => adminSetVisibility(x.id, "published", reason.trim() || undefined), "Published.")} /> : null}
              {x.status !== "draft" ? <Btn label="Back to draft" icon="arrow-undo-outline" onPress={() => act(() => adminSetVisibility(x.id, "draft", reason.trim() || undefined), "Back to draft.")} /> : null}
              {x.status !== "hidden" ? <Btn label="Hide" icon="eye-off-outline" onPress={() => need("reason for hiding") && act(() => adminSetVisibility(x.id, "hidden", reason.trim()), "Hidden. The managers were told why.")} /> : null}
              {!x.verified ? <Btn label="Verify" icon="checkmark-circle-outline" onPress={() => need("how the identity was verified") && act(() => adminSetVerification(x.id, "verified", reason.trim()), "Verified.")} /> : null}
              {x.verification === "pending" ? <Btn label="Decline verification" icon="close-circle-outline" onPress={() => need("reason") && act(() => adminSetVerification(x.id, "rejected", reason.trim()), "Verification declined.")} /> : null}
              {x.verified ? <Btn label="Remove verification" icon="remove-circle-outline" onPress={() => need("reason") && act(() => adminSetVerification(x.id, "unverified", reason.trim()), "Verification removed.")} /> : null}
            </View>
            {x.curated ? (
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <TextInput value={curator} onChangeText={setCurator} placeholder="P2P team member's @username" placeholderTextColor={colors.textMuted} autoCapitalize="none" style={[s.input, { flex: 1 }]} accessibilityLabel="Curator username" />
                <Btn label="Invite curator" icon="person-add-outline" onPress={() => curator.trim() && act(() => adminInviteCurator(x.id, curator.trim()), "Invitation sent — they accept with their own login.", () => setCurator(""))} />
              </View>
            ) : null}
            {!h ? <ActivityIndicator color={colors.accentGreen} /> : (
              <View style={{ gap: 6 }}>
                <Text style={s.label}>People who manage it</Text>
                {h.managers.filter((m) => m.status !== "declined").length ? h.managers.filter((m) => m.status !== "declined").map((m) => (
                  <View key={m.userId} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={[s.text, { flex: 1 }]}>{m.name} · {m.role === "owner" ? "Owner" : "Administrator"} · {m.status}</Text>
                    {m.role !== "owner" && m.status !== "revoked" ? <Btn label="Revoke" onPress={() => need("reason for revoking") && act(() => adminRevokeAccess(x.id, m.userId, reason.trim()), "Access revoked.", () => void loadHistory(x.id))} /> : null}
                  </View>
                )) : <Text style={s.muted}>{x.curated ? "Nobody yet — P2P maintains it." : "—"}</Text>}
                {h.claims.length ? <Text style={[s.label, { marginTop: 6 }]}>Claims</Text> : null}
                {h.claims.map((c) => <Text key={c.id} style={s.muted}>{timeAgo(c.at, "ago")} · {c.claimant} ({c.onBehalf}) · {c.status}{c.decidedBy ? ` by ${c.decidedBy}` : ""}{c.note ? ` — ${c.note}` : ""}</Text>)}
                {h.reports.length ? <Text style={[s.label, { marginTop: 6 }]}>Reports</Text> : null}
                {h.reports.map((r) => <Text key={r.id} style={s.muted}>{timeAgo(r.at, "ago")} · {REASON_LABEL[r.reason] ?? r.reason} · {r.status}{r.resolution ? ` — ${r.resolution}` : ""}</Text>)}
                <Text style={[s.label, { marginTop: 6 }]}>Published posts</Text>
                {h.posts.length ? h.posts.slice(0, 30).map((p) => (
                  <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={[s.muted, { flex: 1 }]} numberOfLines={1} onPress={() => router.push(`/missions/post/${p.id}` as any)}>{p.kind} · {(p.caption ?? "").trim() || "(no caption)"}</Text>
                    <Btn label="Remove" onPress={() => need("reason for removing it (the managers see it)") && act(() => adminRemovePost(p.id, reason.trim()), "Post removed (kept for the record).", () => void loadHistory(x.id))} />
                  </View>
                )) : <Text style={s.muted}>No posts.</Text>}
                <Text style={[s.label, { marginTop: 6 }]}>History</Text>
                {h.activity.slice(0, 40).map((a) => <Text key={a.id} style={s.muted}>{timeAgo(a.at, "ago")} · {a.action.replace(/_/g, " ")}{a.actor ? ` · ${a.actor}` : ""}{a.subject ? ` → ${a.subject}` : ""}</Text>)}
              </View>
            )}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={[s.content, { maxWidth: width >= 1000 ? 1100 : 760 }]} keyboardShouldPersistTaps="handled">
        <Text style={s.title} accessibilityRole="header">Mission Spotlights</Text>
        <Text style={s.muted}>Curated Spotlights are never shown as verified just because P2P made them. Ownership changes only by approving a claim. Every action is logged.</Text>
        <TouchableOpacity onPress={() => router.push("/missions/spotlight/new?mode=external" as any)} style={[s.option, { marginTop: 12 }]} accessibilityRole="button">
          <Ionicons name="add-circle-outline" size={22} color={colors.accentGreen} />
          <View style={{ flex: 1 }}><Text style={s.optionLabel}>Create a P2P-curated Spotlight</Text><Text style={s.help}>For a preacher, missionary, church or organisation that isn't on P2P yet.</Text></View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
        <TextInput value={reason} onChangeText={setReason} placeholder="Reason / note for your next decision (recorded in the history and audit)" placeholderTextColor={colors.textMuted} multiline style={[s.input, { marginTop: 12, minHeight: 60, textAlignVertical: "top" }]} accessibilityLabel="Reason for your decision" />
        {note ? <Text style={s.ok}>{note}</Text> : null}
        {error ? <Text style={s.error}>{error}</Text> : null}

        <View style={s.tabRow} accessibilityRole="tablist">
          <Chip on={tab === "spotlights"} label={`Spotlights${overview ? ` (${overview.spotlights.length})` : ""}`} onPress={() => setTab("spotlights")} />
          <Chip on={tab === "claims"} label={`Claims${overview?.pendingClaims ? ` (${overview.pendingClaims})` : ""}`} onPress={() => setTab("claims")} />
          <Chip on={tab === "reports"} label={`Reports${overview?.openReports ? ` (${overview.openReports})` : ""}`} onPress={() => setTab("reports")} />
        </View>

        {!overview ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.accentGreen} /> : overview.ready === false ? (
          <Text style={[s.muted, { marginTop: 20 }]}>Mission Spotlights open once migration 281 is applied.</Text>
        ) : tab === "spotlights" ? (
          <>
            <View style={[s.chips, { marginTop: 12 }]}>
              {(["all", "published", "draft", "hidden", "curated"] as const).map((f) => <Chip key={f} on={filter === f} label={f === "all" ? "All" : f === "curated" ? "P2P-curated" : f[0].toUpperCase() + f.slice(1)} onPress={() => setFilter(f)} />)}
            </View>
            {overview.pendingVerifications ? <Text style={[s.muted, { marginTop: 8 }]}>{overview.pendingVerifications} waiting for verification.</Text> : null}
            {list.length ? list.map((x) => <SpotRow key={x.id} x={x} />) : <Text style={[s.muted, { marginTop: 20 }]}>No Spotlights here.</Text>}
          </>
        ) : tab === "claims" ? (
          !claims?.length ? <Text style={[s.muted, { marginTop: 20 }]}>No claims waiting.</Text> : claims.map((c) => (
            <View key={c.id} style={[s.card, { marginTop: 12, gap: 6 }]}>
              <Text style={s.strong}>{c.claimant.name}{c.claimant.username ? ` (@${c.claimant.username})` : ""} → {c.spotlight.name}</Text>
              <Text style={s.muted}>{timeAgo(c.at, "ago")} · claiming for {c.onBehalf === "self" ? "themselves" : c.onBehalf === "church" ? `the church ${c.church?.name ?? ""}` : "the ministry / organisation they represent"}</Text>
              <Text style={s.text}>Relationship: {c.relationship}</Text>
              {c.evidence ? <Text style={s.text}>Evidence: {c.evidence}</Text> : <Text style={s.muted}>No evidence given.</Text>}
              <Text style={s.muted}>{[c.contactEmail, c.contactPhone, c.claimant.email ? `account email ${c.claimant.email}` : null].filter(Boolean).join(" · ")}</Text>
              <Text style={s.help}>Don't approve on a matching name, email or social account alone. Confirm their authority independently (e.g. the official phone number or letterhead).</Text>
              <View style={s.chips}>
                <Btn label="Open Spotlight" icon="open-outline" onPress={() => router.push(`/missions/profile/${c.spotlight.id}` as any)} />
                <Btn label="Approve" icon="checkmark-outline" onPress={() => need("note on how you confirmed it") && act(() => adminDecideClaim(c.id, true, reason.trim()), "Approved — they now manage it with their own login.")} />
                <Btn label="Reject" icon="close-outline" onPress={() => need("reason (the claimant sees it)") && act(() => adminDecideClaim(c.id, false, reason.trim()), "Rejected.")} />
              </View>
            </View>
          ))
        ) : (
          !reports?.length ? <Text style={[s.muted, { marginTop: 20 }]}>No open reports.</Text> : reports.map((r) => (
            <View key={r.id} style={[s.card, { marginTop: 12, gap: 6 }]}>
              <Text style={s.strong}>{REASON_LABEL[r.reason] ?? r.reason} · {r.spotlight.name}</Text>
              <Text style={s.muted}>{timeAgo(r.at, "ago")}</Text>
              {r.details ? <Text style={s.text}>{r.details}</Text> : null}
              <View style={s.chips}>
                <Btn label="Open Spotlight" icon="open-outline" onPress={() => router.push(`/missions/profile/${r.spotlight.id}` as any)} />
                <Btn label="Resolved" icon="checkmark-outline" onPress={() => need("what was done") && act(() => adminResolveReport(r.id, "resolved", reason.trim()), "Report resolved.")} />
                <Btn label="Dismiss" icon="close-outline" onPress={() => need("reason for dismissing") && act(() => adminResolveReport(r.id, "dismissed", reason.trim()), "Report dismissed.")} />
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}
