// ADMIN › P2P VOICES USAGE (owner 2026-12-21: "show Speechify monthly usage in admin"). How much of Speechify's
// free monthly allowance P2P has used, day by day, and every voice provider's use this month and last month.
// Read-only; the numbers come from P2P's own usage records (routes/voices.ts GET /voices/admin/usage) — no text,
// no listener names, no secrets.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Platform } from "react-native";
import { Stack } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton } from "@/components/ui";
import { apiRequest } from "@/lib/apiClient";
import { useAdminContentWidth } from "@/lib/adminLayout";
import { PROVIDER_LABEL } from "@/lib/voices";

type Totals = { generated: number; characters: number; cached: number; errors: number };
type Usage = {
  month: { start: string; end: string; lastStart: string };
  speechify: { used: number; allowance: number; remaining: number; percent: number; lastMonth: number; errorsThisMonth: number; recordingsThisMonth: number;
    daily: { day: string; characters: number }[]; plan: string; note: string };
  providers: { provider: string; thisMonth: Totals; lastMonth: Totals }[];
};
const n = (x: number) => x.toLocaleString("en-GB");
const monthName = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default function VoicesUsageAdmin() {
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const width = useAdminContentWidth();
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(() => {
    setLoading(true); setError(null);
    apiRequest<Usage>("/voices/admin/usage", {}, { fallbackError: "Voice usage isn't available right now." })
      .then(setData).catch((e) => setError((e as Error).message)).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const sf = data?.speechify;
  const daysLeft = data ? Math.max(0, Math.ceil((new Date(data.month.end).getTime() - Date.now()) / 86_400_000)) : 0;
  const barColour = !sf ? c.accentGreen : sf.percent >= 90 ? "#C0392B" : sf.percent >= 70 ? "#D68910" : c.accentGreen;
  const maxDay = Math.max(1, ...(sf?.daily ?? []).map((d) => d.characters));

  return (
    <>
      <Stack.Screen options={{ title: "P2P Voices usage" }} />
      <ScrollView style={s.root} contentContainerStyle={{ padding: 16, gap: 14, width: "100%", maxWidth: Math.max(320, Math.min(width, 1000)), alignSelf: "center" }}>
        <View style={s.row}>
          <Text style={[s.h, { flex: 1 }]}>P2P Voices usage</Text>
          <AppButton size="sm" variant="secondary" label={loading ? "Refreshing…" : "Refresh"} disabled={loading} onPress={load} />
        </View>
        {error ? <Text style={s.flash} accessibilityLiveRegion="polite">{error}</Text> : null}

        {sf && data ? (
          <View style={s.card}>
            <Text style={s.h}>Speechify — {monthName(data.month.start)}</Text>
            <Text style={s.big}>{n(sf.used)} <Text style={s.note}>of {n(sf.allowance)} characters used ({sf.percent}%)</Text></Text>
            <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(sf.percent) }}>
              <View style={[s.fill, { width: `${Math.max(sf.percent > 0 ? 1 : 0, sf.percent)}%`, backgroundColor: barColour }]} />
            </View>
            <Text style={s.recTitle}>{n(sf.remaining)} characters left · {daysLeft} {daysLeft === 1 ? "day" : "days"} until the month ends</Text>
            <Text style={s.note}>{n(sf.recordingsThisMonth)} sentences read this month · {n(sf.errorsThisMonth)} failed · last month {n(sf.lastMonth)} characters</Text>
            {sf.percent >= 90 ? <Text style={[s.recTitle, { color: "#C0392B" }]}>Almost used up. When it runs out, Speechify voices stop until next month (other voices keep working).</Text> : null}
            <Text style={s.note}>{sf.plan}</Text>
            <Text style={s.note}>{sf.note} Speechify voices are played live only, so every listen counts again.</Text>

            {sf.daily.length ? (
              <View style={{ gap: 4, marginTop: 6 }}>
                <Text style={s.label}>Characters per day</Text>
                {sf.daily.map((d) => (
                  <View key={d.day} style={s.dayRow}>
                    <Text style={s.dayLabel}>{new Date(d.day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</Text>
                    <View style={s.dayTrack}><View style={[s.dayFill, { width: `${(d.characters / maxDay) * 100}%` }]} /></View>
                    <Text style={s.dayValue}>{n(d.characters)}</Text>
                  </View>
                ))}
              </View>
            ) : <Text style={s.note}>No Speechify listening yet this month.</Text>}
          </View>
        ) : null}

        {data ? (
          <View style={s.card}>
            <Text style={s.h}>All voice providers</Text>
            <Text style={s.note}>Characters are what each provider counted for new recordings. "From storage" means a recording P2P had already kept, so nothing was spent.</Text>
            {data.providers.length ? data.providers.map((p) => (
              <View key={p.provider} style={s.provider}>
                <Text style={s.recTitle}>{PROVIDER_LABEL[p.provider] ?? p.provider}</Text>
                <Text style={s.note}>{monthName(data.month.start)}: {n(p.thisMonth.characters)} characters · {n(p.thisMonth.generated)} new recordings · {n(p.thisMonth.cached)} from storage · {n(p.thisMonth.errors)} failed</Text>
                <Text style={s.note}>{monthName(data.month.lastStart)}: {n(p.lastMonth.characters)} characters · {n(p.lastMonth.generated)} new recordings · {n(p.lastMonth.cached)} from storage · {n(p.lastMonth.errors)} failed</Text>
              </View>
            )) : <Text style={s.note}>No voice use recorded in the last two months.</Text>}
          </View>
        ) : null}
        {Platform.OS === "web" ? null : <View style={{ height: 40 }} />}
      </ScrollView>
    </>
  );
}

const makeStyles = (c: AppColors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: c.lightCream },
  card: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, gap: 8 },
  provider: { paddingTop: 8, borderTopWidth: 1, borderTopColor: c.borderBeige, gap: 2 },
  h: { color: c.textDark, fontSize: 16, fontWeight: "800" },
  big: { color: c.textDark, fontSize: 26, fontWeight: "800" },
  label: { color: c.textMid, fontSize: 13, fontWeight: "800" },
  note: { color: c.textMuted, fontSize: 13, lineHeight: 18, fontWeight: "400" },
  flash: { color: c.textDark, fontSize: 14, fontWeight: "600" },
  recTitle: { color: c.textDark, fontSize: 15, fontWeight: "700" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  track: { height: 14, borderRadius: 7, backgroundColor: c.borderBeige, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 7 },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dayLabel: { width: 56, color: c.textMid, fontSize: 12 },
  dayTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: c.borderBeige, overflow: "hidden" },
  dayFill: { height: "100%", borderRadius: 4, backgroundColor: c.accentGreen },
  dayValue: { width: 70, textAlign: "right", color: c.textDark, fontSize: 12, fontWeight: "600" },
});
