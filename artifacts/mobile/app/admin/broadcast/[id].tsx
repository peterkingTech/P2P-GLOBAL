import React, { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, Switch } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { useAuth } from "@/contexts/AuthContext";
import { uploadPostMedia } from "@/lib/missionsNetApi";
import AnnouncementBody from "@/components/broadcast/AnnouncementBody";
import {
  broadcastMeta, getBroadcast, createBroadcast, updateBroadcast, publishBroadcast, cancelBroadcast, withdrawBroadcast, previewAudience,
  listSavedAudiences, saveAudience, deleteSavedAudience, searchPeople, STATUS_LABEL,
  type Broadcast, type Segment, type AudienceCategory, type AudienceScope, type AudiencePreview,
} from "@/lib/broadcastsApi";

// One announcement: write it, choose the audience, see the server's count, confirm, send or schedule — then follow
// delivery, read its history, edit its content, cancel (scheduled) or withdraw (sent). Owner brief 2026-12-15.
// Every count shown here comes from the server; the app never estimates an audience.

type Media = Broadcast["media"][number];
type Detail = Awaited<ReturnType<typeof getBroadcast>>;
type Meta = Awaited<ReturnType<typeof broadcastMeta>>;
const pad = (n: number) => String(n).padStart(2, "0");
const toLocal = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocal = (v: string) => { const t = v.trim(); if (!t) return null; const d = new Date(t.replace(" ", "T")); return Number.isNaN(d.getTime()) ? undefined : d.toISOString(); };
const ACTION_LABEL: Record<string, string> = { created: "Draft created", edited: "Edited", edited_after_sending: "Edited after sending", scheduled: "Scheduled", published: "Published", cancelled: "Cancelled", withdrawn: "Withdrawn", audience_resolved: "Audience worked out", dispatch_started: "Sending started", dispatch_finished: "Delivery finished", expired_before_sending: "Expired before sending", dispatch_error: "Sending problem (retrying)" };

export default function BroadcastEditor() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const { user } = useAuth();
  const { colors, s } = useMissionStyles();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(!isNew);
  // Form
  const [kind, setKind] = useState<"announcement" | "service">("announcement");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [media, setMedia] = useState<Media[]>([]);
  const [links, setLinks] = useState<{ label: string; url: string }[]>([]);
  const [channels, setChannels] = useState<("notification" | "mail")[]>(["notification"]);
  const [important, setImportant] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [audience, setAudience] = useState<Segment[]>([]);
  // Audience builder
  const [cat, setCat] = useState<AudienceCategory>("peers");
  const [scope, setScope] = useState<AudienceScope>("worldwide");
  const [value, setValue] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof searchPeople>>["people"]>([]);
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([]);
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof listSavedAudiences>>["audiences"]>([]);
  const [saveName, setSaveName] = useState("");
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [largeOk, setLargeOk] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const status = detail?.broadcast.status ?? "draft";
  const editableAll = isNew || status === "draft" || status === "cancelled";
  const contentEditable = editableAll || status === "sent" || status === "scheduled";
  const canPublish = !!meta?.canPublish;

  const fill = (b: Broadcast) => {
    setKind(b.kind); setTitle(b.title); setSummary(b.summary ?? ""); setBody(b.body ?? ""); setMedia(b.media ?? []); setLinks(b.links ?? []);
    setChannels(b.channels?.length ? b.channels : ["notification"]); setImportant(b.important); setPinned(b.pinned);
    setScheduledAt(toLocal(b.scheduledAt)); setExpiresAt(toLocal(b.expiresAt)); setAudience(b.audience ?? []);
  };
  const load = useCallback(async () => {
    setError(null);
    try {
      const [m, sa] = await Promise.all([broadcastMeta(), listSavedAudiences().catch(() => ({ audiences: [] }))]);
      setMeta(m); setSaved(sa.audiences);
      if (!isNew && id) { const d = await getBroadcast(id); setDetail(d); fill(d.broadcast); }
    } catch (e: any) { setError(e?.message || "This announcement couldn't load."); }
    finally { setLoading(false); }
  }, [id, isNew]);
  useEffect(() => { void load(); }, [load]);
  // Any audience change invalidates the count the admin saw.
  useEffect(() => { setPreview(null); setConfirming(false); setLargeOk(false); }, [audience]);

  const payload = () => {
    const sch = fromLocal(scheduledAt), exp = fromLocal(expiresAt);
    if (sch === undefined || exp === undefined) throw new Error("Write dates as YYYY-MM-DD HH:MM (your local time).");
    if (sch && exp && Date.parse(exp) <= Date.parse(sch)) throw new Error("The expiry must be after the send time.");
    const p: Record<string, unknown> = { title, summary, body, media: media.map(({ type, path, width, height }) => ({ type, path, width, height })), links: links.filter((l) => l.url.trim()), pinned, important, expiresAt: exp };
    if (editableAll) Object.assign(p, { kind, channels, audience, scheduledAt: sch });
    return p;
  };
  const save = async (quiet = false) => {
    const p = payload();
    if (isNew) {
      const r = await createBroadcast(p);
      router.replace(`/admin/broadcast/${r.broadcast.id}` as any);
      return r.broadcast.id;
    }
    await updateBroadcast(id!, p);
    if (!quiet) { setNote("Saved."); await load(); }
    return id!;
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null); setNote(null);
    try { await fn(); } catch (e: any) { setError(e?.message || "That didn't work."); } finally { setBusy(false); }
  };

  const addSegment = () => {
    if (cat === "selected") {
      if (!picked.length) return setError("Search for people and add them first.");
      setAudience((a) => [...a, { category: "selected", scope: "worldwide", userIds: picked.map((p) => p.id), names: picked.map((p) => p.name) }]);
      setPicked([]); setFound([]); setQ(""); return;
    }
    if (scope !== "worldwide" && !value.trim()) return setError(scope === "city" ? "Write the city as “City, CC” (for example Lagos, NG)." : "Choose where.");
    setError(null);
    setAudience((a) => [...a, { category: cat, scope, value: scope === "worldwide" ? null : value.trim() }]);
  };
  const segText = (g: Segment) => {
    const c = meta?.categories.find((x) => x.key === g.category)?.label ?? g.category;
    if (g.category === "selected") return `${c}: ${(g.names ?? []).join(", ") || `${g.userIds?.length ?? 0} people`}`;
    const where = g.scope === "worldwide" ? "worldwide" : g.scope === "continent" ? meta?.continents[String(g.value)] ?? g.value : g.value;
    return `${c} · ${where}`;
  };
  const pickMedia = () => run(async () => {
    if (!user?.id) throw new Error("Sign in again to add media.");
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) throw new Error("Allow photo access to add media.");
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 0.85 });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    const up = await uploadPostMedia(user.id, { uri: a.uri, mimeType: a.mimeType, type: a.type, width: a.width, height: a.height, duration: a.duration });
    setMedia((m) => [...m, { type: up.mediaType, path: up.path, url: a.uri, width: a.width ?? null, height: a.height ?? null }].slice(0, 10));
  });
  const doPreview = () => run(async () => { setPreview(await previewAudience(audience)); setConfirming(false); });
  const doPublish = () => run(async () => {
    if (!preview) throw new Error("Check the audience first.");
    const bid = await save(true);
    const r = await publishBroadcast(bid, preview.unique, largeOk);
    setConfirming(false);
    setNote(r.status === "scheduled" ? `Scheduled for ${r.unique} people.` : `Sending to ${r.unique} people now.`);
    await load();
  });

  if (loading) return <View style={{ padding: 40 }}><ActivityIndicator color={colors.accentGreen} /></View>;
  const chip = (on: boolean, label: string, onPress: () => void, disabled = false) => (
    <TouchableOpacity key={label} onPress={onPress} disabled={disabled} style={[s.chip, on && s.chipOn, disabled && { opacity: 0.5 }]} accessibilityRole="button" accessibilityState={{ selected: on, disabled }}>
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
  const btn = (label: string, onPress: () => void, primary = false, disabled = false) => (
    <TouchableOpacity onPress={onPress} disabled={busy || disabled} accessibilityRole="button"
      style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.accentGreen, backgroundColor: primary ? colors.accentGreen : "transparent", opacity: busy || disabled ? 0.55 : 1 }}>
      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: primary ? "#FFFFFF" : colors.accentGreen }}>{label}</Text>
    </TouchableOpacity>
  );
  const d = detail?.delivery;

  return (
    <ScrollView contentContainerStyle={[s.content, { gap: 16 }]} keyboardShouldPersistTaps="handled">
      <TouchableOpacity onPress={() => router.replace("/admin/broadcasts" as any)} style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessibilityRole="link">
        <Ionicons name="chevron-back" size={18} color={colors.textMid} /><Text style={s.muted}>Announcement Centre</Text>
      </TouchableOpacity>
      <View style={{ gap: 6 }}>
        <Text style={s.title}>{isNew ? "New announcement" : title || "Announcement"}</Text>
        {!isNew ? <Text style={s.badge}>{STATUS_LABEL[status]}</Text> : null}
        {detail?.createdBy ? <Text style={s.muted}>Written by {detail.createdBy}{detail.publishedBy ? ` · published by ${detail.publishedBy}` : ""}</Text> : null}
        {status === "withdrawn" ? <Text style={s.error}>Withdrawn: {detail?.broadcast.withdrawReason}</Text> : null}
      </View>
      {!canPublish ? <Text style={s.muted}>You can read announcements. Writing and sending needs the marketing administrator role.</Text> : null}

      {/* ── Message ── */}
      <View style={s.card}>
        <Text style={s.section}>Message</Text>
        <View style={s.chips}>
          {chip(kind === "announcement", "Announcement", () => setKind("announcement"), !editableAll)}
          {chip(kind === "service", "Service notice", () => setKind("service"), !editableAll)}
        </View>
        {kind === "service" ? <Text style={s.help}>Service notices (outages, security, policy changes) reach people even if they turned community notifications off. Use them only for that.</Text> : null}
        <Text style={s.label}>Title</Text>
        <TextInput style={s.input} value={title} onChangeText={setTitle} maxLength={160} editable={contentEditable && canPublish} placeholder="What is this about?" placeholderTextColor={colors.textMuted} />
        <Text style={s.label}>Short summary (shown in the notification)</Text>
        <TextInput style={s.input} value={summary} onChangeText={setSummary} maxLength={300} editable={contentEditable && canPublish} placeholder="One or two lines" placeholderTextColor={colors.textMuted} />
        <Text style={s.label}>Full message</Text>
        <TextInput style={[s.input, { minHeight: 160, textAlignVertical: "top" }]} multiline value={body} onChangeText={setBody} maxLength={20000} editable={contentEditable && canPublish}
          placeholder={"# Heading\n**bold**, *italic*\n- a list item"} placeholderTextColor={colors.textMuted} />
        <Text style={s.help}># heading · **bold** · *italic* · “- ” starts a list item.</Text>

        <Text style={s.label}>Photos and videos</Text>
        <View style={s.chips}>
          {media.map((m, i) => (
            <View key={m.path} style={[s.chip, { flexDirection: "row", alignItems: "center", gap: 6 }]}>
              <Ionicons name={m.type === "video" ? "videocam" : "image"} size={14} color={colors.textMid} />
              <Text style={s.chipText}>{m.type === "video" ? "Video" : "Photo"} {i + 1}</Text>
              {contentEditable && canPublish ? <TouchableOpacity onPress={() => setMedia((x) => x.filter((_, j) => j !== i))} accessibilityLabel={`Remove media ${i + 1}`}><Ionicons name="close" size={16} color={colors.textMid} /></TouchableOpacity> : null}
            </View>
          ))}
          {contentEditable && canPublish && media.length < 10 ? chip(false, "+ Add photo or video", pickMedia) : null}
        </View>

        <Text style={s.label}>Links</Text>
        {links.map((l, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <TextInput style={[s.input, { flex: 1 }]} value={l.label} placeholder="Label" placeholderTextColor={colors.textMuted} editable={contentEditable && canPublish} onChangeText={(t) => setLinks((x) => x.map((y, j) => (j === i ? { ...y, label: t } : y)))} />
            <TextInput style={[s.input, { flex: 2 }]} value={l.url} placeholder="https://" autoCapitalize="none" placeholderTextColor={colors.textMuted} editable={contentEditable && canPublish} onChangeText={(t) => setLinks((x) => x.map((y, j) => (j === i ? { ...y, url: t } : y)))} />
            {contentEditable && canPublish ? <TouchableOpacity onPress={() => setLinks((x) => x.filter((_, j) => j !== i))} accessibilityLabel="Remove link"><Ionicons name="close" size={20} color={colors.textMid} /></TouchableOpacity> : null}
          </View>
        ))}
        {contentEditable && canPublish && links.length < 10 ? <View style={s.chips}>{chip(false, "+ Add link", () => setLinks((x) => [...x, { label: "", url: "" }]))}</View> : null}

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={s.optionLabel}>Important</Text>
          <Switch value={important} onValueChange={setImportant} disabled={!contentEditable || !canPublish} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={s.optionLabel}>Pin to the top of Notifications</Text>
          <Switch value={pinned} onValueChange={setPinned} disabled={!contentEditable || !canPublish || status === "withdrawn"} />
        </View>
        {btn(showPreview ? "Hide preview" : "Preview how people see it", () => setShowPreview((v) => !v))}
        {showPreview ? <View style={{ borderTopWidth: 1, borderTopColor: colors.borderBeige, paddingTop: 12 }}><AnnouncementBody b={{ title, body, media, links: links.filter((l) => l.url.trim()), important, kind, publishedAt: detail?.broadcast.publishedAt ?? null }} /></View> : null}
      </View>

      {/* ── Audience + delivery ── */}
      <View style={s.card}>
        <Text style={s.section}>Who receives it</Text>
        {audience.length === 0 ? <Text style={s.muted}>No audience yet.</Text> : audience.map((g, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Ionicons name="people" size={16} color={colors.textMid} />
            <Text style={[s.text, { flex: 1 }]}>{segText(g)}</Text>
            {editableAll && canPublish ? <TouchableOpacity onPress={() => setAudience((a) => a.filter((_, j) => j !== i))} accessibilityLabel="Remove group"><Ionicons name="close" size={18} color={colors.textMid} /></TouchableOpacity> : null}
          </View>
        ))}
        {status === "scheduled" ? <Text style={s.help}>To change the audience or channels, cancel the schedule first.</Text> : null}

        {editableAll && canPublish ? (
          <View style={{ gap: 10, marginTop: 6 }}>
            <Text style={s.label}>Add a group</Text>
            <View style={s.chips}>{(meta?.categories ?? []).map((c) => chip(cat === c.key, c.label, () => setCat(c.key)))}</View>
            {meta?.categories.find((c) => c.key === cat)?.help ? <Text style={s.help}>{meta.categories.find((c) => c.key === cat)!.help}</Text> : null}
            {cat === "selected" ? (
              <View style={{ gap: 8 }}>
                <TextInput style={s.input} value={q} onChangeText={setQ} placeholder="Search by name or username" placeholderTextColor={colors.textMuted} autoCapitalize="none"
                  onSubmitEditing={() => run(async () => setFound((await searchPeople(q)).people))} returnKeyType="search" />
                {found.map((p) => (
                  <TouchableOpacity key={p.id} style={s.row} onPress={() => setPicked((x) => (x.some((y) => y.id === p.id) ? x : [...x, { id: p.id, name: p.name || p.username || "Member" }]))}>
                    <Text style={[s.text, { flex: 1 }]}>{p.name || "Member"}{p.username ? ` @${p.username}` : ""}{p.countryCode ? ` · ${p.countryCode}` : ""}</Text>
                    <Ionicons name={picked.some((y) => y.id === p.id) ? "checkmark-circle" : "add-circle-outline"} size={20} color={colors.accentGreen} />
                  </TouchableOpacity>
                ))}
                {picked.length ? <Text style={s.muted}>Chosen: {picked.map((p) => p.name).join(", ")}</Text> : null}
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <View style={s.chips}>{(["worldwide", "continent", "country", "city"] as AudienceScope[]).map((sc) => chip(scope === sc, sc[0].toUpperCase() + sc.slice(1), () => { setScope(sc); setValue(""); }))}</View>
                {scope === "continent" ? <View style={s.chips}>{Object.entries(meta?.continents ?? {}).map(([k, v]) => chip(value === k, v, () => setValue(k)))}</View> : null}
                {scope === "country" ? (
                  <>
                    <TextInput style={s.input} value={value} onChangeText={(t) => setValue(t.toUpperCase().slice(0, 2))} placeholder="Country code, e.g. NG" placeholderTextColor={colors.textMuted} autoCapitalize="characters" />
                    {meta?.knownCountries.length ? <View style={s.chips}>{meta.knownCountries.map((cc) => chip(value === cc, cc, () => setValue(cc)))}</View> : null}
                  </>
                ) : null}
                {scope === "city" ? <TextInput style={s.input} value={value} onChangeText={setValue} placeholder="City, CC (e.g. Lagos, NG)" placeholderTextColor={colors.textMuted} /> : null}
                <Text style={s.help}>People whose location isn't known are counted separately and never guessed into a place.</Text>
              </View>
            )}
            {btn("Add this group", addSegment)}

            {saved.length ? (
              <>
                <Text style={s.label}>Saved audiences</Text>
                {saved.map((a) => (
                  <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <TouchableOpacity style={{ flex: 1 }} onPress={() => setAudience(a.criteria)} accessibilityRole="button"><Text style={s.text}>{a.name} · use</Text></TouchableOpacity>
                    <TouchableOpacity onPress={() => run(async () => { await deleteSavedAudience(a.id); setSaved((x) => x.filter((y) => y.id !== a.id)); })} accessibilityLabel={`Delete saved audience ${a.name}`}><Ionicons name="trash-outline" size={18} color={colors.textMid} /></TouchableOpacity>
                  </View>
                ))}
              </>
            ) : null}
            {audience.length ? (
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <TextInput style={[s.input, { flex: 1 }]} value={saveName} onChangeText={setSaveName} placeholder="Save this audience as…" placeholderTextColor={colors.textMuted} />
                {btn("Save", () => run(async () => { if (!saveName.trim()) throw new Error("Name the audience."); await saveAudience(saveName.trim(), audience); setSaveName(""); setSaved((await listSavedAudiences()).audiences); setNote("Audience saved."); }))}
              </View>
            ) : null}

            <Text style={s.label}>Send as</Text>
            <View style={s.chips}>
              {chip(channels.includes("notification"), "Notification", () => setChannels((c) => (c.includes("notification") ? (c.length > 1 ? c.filter((x) => x !== "notification") : c) : [...c, "notification"])))}
              {chip(channels.includes("mail"), "P2P Mail message", () => setChannels((c) => (c.includes("mail") ? (c.length > 1 ? c.filter((x) => x !== "mail") : c) : [...c, "mail"])))}
            </View>
            <Text style={s.label}>Send later (optional)</Text>
            <TextInput style={s.input} value={scheduledAt} onChangeText={setScheduledAt} placeholder="YYYY-MM-DD HH:MM — empty sends when you publish" placeholderTextColor={colors.textMuted} />
          </View>
        ) : null}
        {contentEditable && canPublish ? (
          <>
            <Text style={s.label}>Expires (optional)</Text>
            <TextInput style={s.input} value={expiresAt} onChangeText={setExpiresAt} placeholder="YYYY-MM-DD HH:MM — hidden after this" placeholderTextColor={colors.textMuted} />
          </>
        ) : null}
      </View>

      {error ? <Text style={s.error}>{error}</Text> : null}
      {note ? <Text style={s.ok}>{note}</Text> : null}

      {/* ── Actions ── */}
      {canPublish ? (
        <View style={{ gap: 10 }}>
          {contentEditable && status !== "withdrawn" ? btn(isNew ? "Save draft" : status === "sent" ? "Save changes to the sent announcement" : "Save", () => run(() => save()), false, !title.trim()) : null}
          {editableAll && !isNew ? btn("Check audience", doPreview, false, !audience.length) : null}
          {preview && editableAll ? (
            <View style={s.card}>
              <Text style={s.strong}>{preview.unique} {preview.unique === 1 ? "person" : "people"} will receive this</Text>
              {preview.segments.map((g, i) => (
                <Text key={i} style={s.muted}>{g.label}: {g.people} people{g.accounts !== g.people ? ` (${g.accounts} accounts)` : ""}{g.noLocation ? ` · ${g.noLocation} without a known location not included` : ""}</Text>
              ))}
              {preview.overlapRemoved ? <Text style={s.muted}>{preview.overlapRemoved} counted once though they match more than one group.</Text> : null}
              {preview.inactiveRemoved ? <Text style={s.muted}>{preview.inactiveRemoved} deactivated accounts left out.</Text> : null}
              {preview.shareOfNetwork != null ? <Text style={s.muted}>About {preview.shareOfNetwork}% of P2P members.</Text> : null}
              {!confirming ? btn(fromLocal(scheduledAt) ? "Schedule…" : "Send…", () => setConfirming(true), true, !preview.unique) : (
                <View style={{ gap: 10 }}>
                  <Text style={s.text}>
                    {fromLocal(scheduledAt) ? `Schedule “${title}” for ${scheduledAt}` : `Send “${title}” now`} to {preview.unique} {preview.unique === 1 ? "person" : "people"} by {channels.map((c) => (c === "mail" ? "P2P Mail" : "notification")).join(" and ")}? This can't be unsent — only withdrawn.
                  </Text>
                  {preview.large ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <Switch value={largeOk} onValueChange={setLargeOk} />
                      <Text style={[s.text, { flex: 1 }]}>I understand this reaches a large part of P2P.</Text>
                    </View>
                  ) : null}
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    {btn("Go back", () => setConfirming(false))}
                    {btn(fromLocal(scheduledAt) ? "Yes, schedule" : "Yes, send", doPublish, true, preview.large && !largeOk)}
                  </View>
                </View>
              )}
            </View>
          ) : null}
          {status === "scheduled" || status === "sending" ? btn(status === "scheduled" ? "Cancel the schedule" : "Stop sending", () => run(async () => { await cancelBroadcast(id!); setNote("Cancelled."); await load(); })) : null}
          {status === "sent" || status === "sending" ? (
            <View style={s.card}>
              <Text style={s.label}>Withdraw</Text>
              <Text style={s.help}>Recipients will see that it was withdrawn, with your reason. Notifications already delivered to phones can't be recalled.</Text>
              <TextInput style={s.input} value={withdrawReason} onChangeText={setWithdrawReason} maxLength={300} placeholder="Reason" placeholderTextColor={colors.textMuted} />
              {btn("Withdraw announcement", () => run(async () => { await withdrawBroadcast(id!, withdrawReason); setWithdrawReason(""); setNote("Withdrawn."); await load(); }), false, !withdrawReason.trim())}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* ── Delivery report + history ── */}
      {d && detail && ["sending", "sent", "withdrawn", "cancelled"].includes(status) ? (
        <View style={s.card}>
          <Text style={s.section}>Delivery</Text>
          {detail.broadcast.audienceSnapshot ? <Text style={s.text}>Audience at sending: {detail.broadcast.audienceSnapshot.unique} people</Text> : null}
          {detail.broadcast.channels.includes("notification") ? (
            <Text style={s.text}>Notifications — created {d.notification.created}, waiting {d.notification.queued}, failed {d.notification.failed}; pushed to phones {d.notification.sentToProvider}; read {d.notification.read}</Text>
          ) : null}
          {detail.broadcast.channels.includes("mail") ? <Text style={s.text}>P2P Mail — delivered {d.mail.created}, waiting {d.mail.queued}, failed {d.mail.failed}</Text> : null}
          <Text style={s.help}>“Pushed to phones” means handed to Apple/Google; whether it appeared on a phone can't be known.</Text>
        </View>
      ) : null}
      {detail?.history.length ? (
        <View style={s.card}>
          <Text style={s.section}>History</Text>
          {detail.history.map((h, i) => (
            <Text key={i} style={s.muted}>{new Date(h.at).toLocaleString()} · {ACTION_LABEL[h.action] ?? h.action} · {h.actor}{h.detail?.reason ? ` — ${h.detail.reason}` : ""}{h.detail?.unique ? ` (${h.detail.unique} people)` : ""}</Text>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
