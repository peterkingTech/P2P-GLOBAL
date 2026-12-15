import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, TextInput, TouchableOpacity, ActivityIndicator, useWindowDimensions } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { MHeader, useMissionStyles } from "@/components/missions/ui";
import { CategoryDropdown } from "@/components/missions/CategoryDropdown";
import SpotlightCard from "@/components/missions/spotlight/SpotlightCard";
import { getSpotlights, SPOTLIGHT_KINDS, type Spotlight } from "@/lib/missionSpotlightsApi";

// Mission Spotlights — one unified section (no internal / external split): people and organisations advancing the
// Gospel, whether on P2P or curated by P2P. Search, type, country and mission category. Fills the screen: the grid
// adds columns as the window widens instead of leaving empty margins.

export default function MissionSpotlights() {
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string; category?: string }>();
  const { colors, s } = useMissionStyles();
  const { width } = useWindowDimensions();
  const [q, setQ] = useState("");
  const [type, setType] = useState<string | null>(typeof params.type === "string" ? params.type : null);
  const [country, setCountry] = useState("");
  const [category, setCategory] = useState<string | null>(typeof params.category === "string" ? params.category : null);
  const [list, setList] = useState<Spotlight[] | null>(null);
  // Featured (owner 2026-12-15): P2P's editorial picks, shown first when no search or filter is on. Never by popularity.
  const [featured, setFeatured] = useState<Spotlight[]>([]);
  useEffect(() => { getSpotlights({ featured: true, limit: 12 }).then((r) => setFeatured(r.spotlights)).catch(() => setFeatured([])); }, []);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    setError(null);
    try {
      const r = await getSpotlights({ q: q.trim() || undefined, type, country: /^[A-Za-z]{2}$/.test(country) ? country : null, category, limit: 100 });
      if (n === seq.current) setList(r.spotlights);
    } catch (e: any) { if (n === seq.current) { setError(e?.message || "Mission Spotlights couldn't load."); setList([]); } }
  }, [q, type, country, category]);
  useEffect(() => { const h = setTimeout(load, 250); return () => clearTimeout(h); }, [load]);

  const pad = 16, gap = 14;
  const inner = Math.min(width, 1400) - pad * 2;
  const cols = inner >= 1100 ? 4 : inner >= 800 ? 3 : inner >= 520 ? 2 : 1;
  const cardW = Math.floor((inner - gap * (cols - 1)) / cols);

  return (
    <View style={s.screen}>
      <MHeader title="Mission Spotlights" right={
        <TouchableOpacity onPress={() => router.push("/missions/spotlight/new" as any)} hitSlop={10} accessibilityRole="button" accessibilityLabel="New Mission Spotlight">
          <Ionicons name="add-circle-outline" size={23} color={colors.textDark} />
        </TouchableOpacity>
      } />
      <ScrollView contentContainerStyle={{ padding: pad, paddingBottom: 60, width: "100%", maxWidth: 1400, alignSelf: "center" }} keyboardShouldPersistTaps="handled">
        <Text style={s.text}>People and organisations advancing the Gospel — preachers, missionaries, churches, ministries and mission movements.</Text>
        <View style={[s.input, { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 }]}>
          <Ionicons name="search" size={17} color={colors.textMuted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search names, places, ministries" placeholderTextColor={colors.textMuted} style={{ flex: 1, color: colors.textDark, fontFamily: "Inter_400Regular", fontSize: 15 }} accessibilityLabel="Search Mission Spotlights" />
        </View>
        <View style={[s.chips, { marginTop: 12 }]} accessibilityRole="tablist">
          {[{ value: null, label: "All" }, ...SPOTLIGHT_KINDS.map((k) => ({ value: k.value as string | null, label: k.label }))].map((k) => {
            const on = type === k.value;
            return (
              <TouchableOpacity key={k.label} onPress={() => setType(k.value)} style={[s.chip, on && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                <Text style={[s.chipText, on && s.chipTextOn]}>{k.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={{ flexDirection: width >= 700 ? "row" : "column", gap: 12, marginTop: 4 }}>
          <View style={{ flex: 1 }}><CategoryDropdown label="Mission category" value={category} onChange={setCategory} allowAll marginTop={12} placeholder="All categories" /></View>
          <View style={{ width: width >= 700 ? 180 : "100%", marginTop: 12, gap: 6 }}>
            <Text style={s.label}>Country code</Text>
            <TextInput value={country} onChangeText={(v) => setCountry(v.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2))} placeholder="e.g. NG" placeholderTextColor={colors.textMuted} maxLength={2} autoCapitalize="characters" style={s.input} accessibilityLabel="Country code" />
          </View>
        </View>

        {featured.length && !q && !type && !country && !category ? (
          <View style={{ marginTop: 18 }}>
            <Text style={[s.label, { marginBottom: 10 }]}>Featured by P2P</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap }}>
              {featured.map((sp) => <SpotlightCard key={"f" + sp.id} s={sp} width={cardW} />)}
            </View>
            <Text style={[s.label, { marginTop: 22 }]}>All Mission Spotlights</Text>
          </View>
        ) : null}
        {error ? <Text style={s.error}>{error}</Text> : null}
        {!list ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /> : list.length === 0 ? (
          <View style={{ alignItems: "center", gap: 8, marginTop: 40 }}>
            <Ionicons name="sparkles-outline" size={30} color={colors.textMuted} />
            <Text style={s.strong}>{q || type || country || category ? "No Spotlights match" : "No Spotlights yet"}</Text>
            <Text style={[s.muted, { textAlign: "center" }]}>{q || type || country || category ? "Try fewer filters." : "Create one for yourself, your church or your ministry."}</Text>
          </View>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap, marginTop: 18 }}>
            {list.map((sp) => <SpotlightCard key={sp.id} s={sp} width={cardW} />)}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
