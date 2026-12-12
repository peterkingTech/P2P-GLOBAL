import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Switch, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import * as Haptics from "expo-haptics";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppButton } from "@/components/ui";
import { prayerPalette, PRAYER_READING_WIDTH, type PrayerPalette } from "@/components/prayer/prayerPalette";
import {
  requestsV2, getAudienceCandidates, getPrayerRequest, savePrayerRequest, visibilitySummary, type AudienceEntry,
} from "@/lib/prayerRequestsApi";

// Submit (or edit) a prayer request — owner brief 2026-12-12 part 2. Minimal: optional title, the request, who can
// see it (Private / Selected peers / Global), anonymous only for Global, and the asker's own notification choices.
// Before sending, a plain sentence says exactly who will be able to see it. The server enforces all of it.

type Vis = "private" | "selected" | "global";

export default function PrayerRequestFormScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { profile } = useAuth();
  const { colors } = useTheme();
  const p = prayerPalette(colors);
  const s = makeStyles(p);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;

  const [ready, setReady] = useState(false);
  const [v2, setV2] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [vis, setVis] = useState<Vis>("private");
  const [anon, setAnon] = useState(false);
  const [notifyPraying, setNotifyPraying] = useState(true);
  const [notifyComments, setNotifyComments] = useState(true);
  const [candidates, setCandidates] = useState<AudienceEntry[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const ok = await requestsV2().catch(() => false);
      setV2(ok);
      if (!ok) setVis("global");
      if (ok) setCandidates(await getAudienceCandidates().catch(() => []));
      if (editing && profile?.id) {
        const r = await getPrayerRequest(editing, profile.id).catch(() => null);
        if (r && r.isMine) {
          setTitle(r.title ?? ""); setBody(r.body); setAnon(r.isAnonymous);
          setVis(r.visibility === "peer_group" ? "global" : (r.visibility as Vis));
          if (r.notifyPraying !== null) setNotifyPraying(r.notifyPraying);
          if (r.notifyComments !== null) setNotifyComments(r.notifyComments);
          setChosen(new Set((r.audience ?? []).map((a) => `${a.kind}:${a.id}`)));
        }
      }
      setReady(true);
    })();
  }, [editing, profile?.id]);

  const chosenEntries = candidates.filter((c) => chosen.has(`${c.kind}:${c.id}`));
  const summary = visibilitySummary(t, { visibility: vis, isAnonymous: vis === "global" && anon, audience: vis === "selected" ? chosenEntries : [] });
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? candidates.filter((c) => c.name.toLowerCase().includes(q)) : candidates;
  }, [candidates, filter]);
  const canSubmit = !!body.trim() && (vis !== "selected" || chosenEntries.length > 0) && !saving;

  function toggle(c: AudienceEntry) {
    const k = `${c.kind}:${c.id}`;
    setChosen((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  }

  async function submit() {
    if (!profile?.id || !canSubmit) return;
    setSaving(true); setError(null);
    try {
      const newId = await savePrayerRequest({
        id: editing, title: title.trim() || null, body: body.trim(), visibility: vis, isAnonymous: vis === "global" && anon,
        memberIds: vis === "selected" ? chosenEntries.filter((c) => c.kind === "person").map((c) => c.id) : [],
        groupIds: vis === "selected" ? chosenEntries.filter((c) => c.kind === "group").map((c) => c.id) : [],
        notifyPraying, notifyComments,
      }, profile.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/prayer/request/${newId}` as any);
    } catch (e: any) {
      setError(e?.message || t("prayer.v2.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const options: { key: Vis; icon: keyof typeof Ionicons.glyphMap; label: string; help: string }[] = [
    { key: "private", icon: "lock-closed-outline", label: t("prayer.v2.visPrivate"), help: t("prayer.v2.visPrivateHelp") },
    { key: "selected", icon: "people-outline", label: t("prayer.v2.visSelected"), help: t("prayer.v2.visSelectedHelp") },
    { key: "global", icon: "earth-outline", label: t("prayer.v2.visGlobal"), help: t("prayer.v2.visGlobalHelp") },
  ];

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[s.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("prayer.v2.cancel")} style={s.backBtn}>
          <Ionicons name="close" size={24} color={p.text} />
        </TouchableOpacity>
        <Text style={s.topTitle} accessibilityRole="header">{editing ? t("prayer.v2.editRequest") : t("prayer.v2.submitRequest")}</Text>
        <View style={{ width: 40 }} />
      </View>
      {!ready ? <ActivityIndicator color={p.accent} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
          <View style={s.reading}>
            <Text style={s.label}>{t("prayer.v2.titleOptional")}</Text>
            <TextInput style={s.input} value={title} onChangeText={setTitle} maxLength={120} placeholder={t("prayer.v2.titlePlaceholder")}
              placeholderTextColor={p.muted} accessibilityLabel={t("prayer.v2.titleOptional")} />

            <Text style={s.label}>{t("prayer.v2.requestLabel")}</Text>
            <TextInput style={[s.input, s.multi]} value={body} onChangeText={setBody} maxLength={2000} multiline textAlignVertical="top"
              placeholder={t("prayer.v2.requestPlaceholder")} placeholderTextColor={p.muted} accessibilityLabel={t("prayer.v2.requestLabel")} />

            <Text style={s.label}>{t("prayer.v2.whoCanSee")}</Text>
            <View style={{ gap: 10 }} accessibilityRole="radiogroup">
              {options.map((o) => {
                const disabled = !v2 && o.key !== "global";
                const on = vis === o.key;
                return (
                  <TouchableOpacity key={o.key} style={[s.option, on && s.optionOn, disabled && s.optionOff]} disabled={disabled} onPress={() => setVis(o.key)}
                    accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} accessibilityLabel={`${o.label}. ${o.help}`}>
                    <Ionicons name={o.icon} size={20} color={on ? p.accent : p.muted} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[s.optionLabel, on && { color: p.accent }]}>{o.label}</Text>
                      <Text style={s.optionHelp}>{disabled ? t("prayer.v2.notAvailableYet") : o.help}</Text>
                    </View>
                    <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={on ? p.accent : p.muted} />
                  </TouchableOpacity>
                );
              })}
            </View>

            {vis === "selected" ? (
              <View style={s.picker}>
                <Text style={s.pickerTitle}>{t("prayer.v2.chooseWho")}</Text>
                {candidates.length === 0 ? <Text style={s.help}>{t("prayer.v2.noCandidates")}</Text> : (
                  <>
                    {candidates.length > 8 ? (
                      <TextInput style={s.input} value={filter} onChangeText={setFilter} placeholder={t("prayer.v2.searchPeople")}
                        placeholderTextColor={p.muted} accessibilityLabel={t("prayer.v2.searchPeople")} />
                    ) : null}
                    {shown.map((c) => {
                      const on = chosen.has(`${c.kind}:${c.id}`);
                      return (
                        <TouchableOpacity key={`${c.kind}:${c.id}`} style={s.person} onPress={() => toggle(c)}
                          accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${c.name}${c.kind === "group" ? `, ${t("prayer.v2.group")}` : ""}`}>
                          <Ionicons name={c.kind === "group" ? "people-circle-outline" : "person-circle-outline"} size={26} color={p.muted} />
                          <View style={{ flex: 1 }}>
                            <Text style={s.personName}>{c.name}</Text>
                            {c.kind === "group" ? <Text style={s.help}>{t("prayer.v2.group")}</Text> : null}
                          </View>
                          <Ionicons name={on ? "checkbox" : "square-outline"} size={22} color={on ? p.accent : p.muted} />
                        </TouchableOpacity>
                      );
                    })}
                  </>
                )}
              </View>
            ) : null}

            {vis === "global" ? (
              <View style={s.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.switchLabel}>{t("prayer.v2.postAnonymously")}</Text>
                  <Text style={s.help}>{t("prayer.v2.anonymousHelp")}</Text>
                </View>
                <Switch value={anon} onValueChange={setAnon} accessibilityLabel={t("prayer.v2.postAnonymously")} trackColor={{ true: p.accent, false: p.border }} />
              </View>
            ) : null}

            {vis !== "private" ? (
              <>
                <Text style={s.label}>{t("prayer.v2.notifyTitle")}</Text>
                <View style={s.switchRow}>
                  <Text style={[s.switchLabel, { flex: 1 }]}>{t("prayer.v2.notifyPraying")}</Text>
                  <Switch value={notifyPraying} onValueChange={setNotifyPraying} accessibilityLabel={t("prayer.v2.notifyPraying")} trackColor={{ true: p.accent, false: p.border }} />
                </View>
                <View style={s.switchRow}>
                  <Text style={[s.switchLabel, { flex: 1 }]}>{t("prayer.v2.notifyComments")}</Text>
                  <Switch value={notifyComments} onValueChange={setNotifyComments} accessibilityLabel={t("prayer.v2.notifyComments")} trackColor={{ true: p.accent, false: p.border }} />
                </View>
              </>
            ) : null}

            <View style={s.summary} accessibilityLiveRegion="polite">
              <Ionicons name="eye-outline" size={18} color={p.accent} />
              <Text style={s.summaryText}>{summary}</Text>
            </View>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <AppButton label={editing ? t("prayer.v2.saveChanges") : t("prayer.v2.submit")} icon="send" fullWidth disabled={!canSubmit} loading={saving} onPress={submit} style={{ marginTop: 16 }} />
          </View>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

function makeStyles(p: PrayerPalette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: p.bg },
    topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: p.border },
    backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    topTitle: { flex: 1, textAlign: "center", fontSize: 16, color: p.text, fontFamily: "Inter_700Bold" },
    content: { paddingHorizontal: 20, paddingTop: 12 },
    reading: { width: "100%", maxWidth: PRAYER_READING_WIDTH, alignSelf: "center" },
    label: { fontSize: 13, color: p.text, fontFamily: "Inter_700Bold", marginTop: 20, marginBottom: 8 },
    input: { borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.input, color: p.text, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, fontFamily: "Inter_400Regular" },
    multi: { minHeight: 140, lineHeight: 22 },
    option: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.card },
    optionOn: { borderColor: p.accent, backgroundColor: p.accentSoft },
    optionOff: { opacity: 0.55 },
    optionLabel: { fontSize: 15, color: p.text, fontFamily: "Inter_600SemiBold" },
    optionHelp: { fontSize: 13, lineHeight: 18, color: p.muted, fontFamily: "Inter_400Regular" },
    picker: { marginTop: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.card, gap: 8 },
    pickerTitle: { fontSize: 14, color: p.text, fontFamily: "Inter_600SemiBold" },
    person: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
    personName: { fontSize: 15, color: p.text, fontFamily: "Inter_500Medium" },
    help: { fontSize: 12.5, lineHeight: 17, color: p.muted, fontFamily: "Inter_400Regular" },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, marginTop: 6 },
    switchLabel: { fontSize: 14.5, color: p.text, fontFamily: "Inter_500Medium" },
    summary: { flexDirection: "row", gap: 10, alignItems: "flex-start", marginTop: 22, padding: 14, borderRadius: 14, backgroundColor: p.accentSoft, borderWidth: 1, borderColor: p.accentLine },
    summaryText: { flex: 1, fontSize: 14, lineHeight: 20, color: p.text, fontFamily: "Inter_500Medium" },
    error: { marginTop: 12, fontSize: 13.5, color: p.text, fontFamily: "Inter_600SemiBold" },
  });
}
