import React, { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, Modal, TextInput, ScrollView, StyleSheet, ActivityIndicator, Switch } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { useMissionStyles } from "@/components/missions/ui";
import MissionMapView from "@/components/missions/map/MissionMapView";
import type { MissionMapHandle } from "@/components/missions/map/missionMapTypes";
import { categoryLabel } from "@/lib/missionCategories";
import {
  reversePlace, searchPlacesOnly, locationsReady, SENSITIVE_CATEGORIES, VISIBILITY_TEXT,
  type ChosenLocation, type LocationVisibility, type Place,
} from "@/lib/missionsMapApi";

// Add a place to a mission post or project (owner brief 2026-12-14, part 10–11). Optional. Search a place or tap the
// map, then choose who sees it. The device's GPS is never attached automatically. Sensitive missions (refugees,
// persecuted church, orphans and widows, children, prison, street outreach) start at "City area", and "Exact place"
// needs a clear confirmation — the server checks this again.

const ORDER: LocationVisibility[] = ["exact", "general", "city", "country", "hidden"];

export function LocationField({ value, onChange, category, existingLabel, existingVisibility, onRemoveExisting }: {
  value: ChosenLocation | null; onChange: (v: ChosenLocation | null) => void; category: string | null;
  /** Edit screens: what the post already has (the point itself never comes back from the server). */
  existingLabel?: string | null; existingVisibility?: string | null; onRemoveExisting?: () => void;
}) {
  const { colors, s } = useMissionStyles();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => { void locationsReady().then(setReady); }, []);
  if (!ready) return null; // the map location opens with migration 279; until then the field is not offered
  const shown = value ? { label: value.label, vis: value.visibility } : existingVisibility ? { label: existingLabel ?? "Place set", vis: existingVisibility as LocationVisibility } : null;
  return (
    <View style={{ gap: 6, marginTop: 16 }}>
      <Text style={s.label}>Location on the map (optional)</Text>
      {shown ? (
        <View style={[s.option, { alignItems: "center" }]}>
          <Ionicons name={(VISIBILITY_TEXT[shown.vis]?.icon ?? "location") as any} size={20} color={colors.accentGreen} />
          <View style={{ flex: 1 }}>
            <Text style={s.optionLabel} numberOfLines={1}>{shown.label || "Chosen place"}</Text>
            <Text style={s.help}>{VISIBILITY_TEXT[shown.vis]?.label ?? ""}</Text>
          </View>
          <TouchableOpacity onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button"><Text style={{ color: colors.accentText ?? colors.accentGreen, fontFamily: "Inter_700Bold" }}>Change</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { onChange(null); onRemoveExisting?.(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove location"><Ionicons name="close-circle-outline" size={22} color={colors.textMuted} /></TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity onPress={() => setOpen(true)} style={[s.option, { justifyContent: "center" }]} accessibilityRole="button">
          <Ionicons name="location-outline" size={20} color={colors.accentGreen} />
          <Text style={[s.optionLabel, { flex: 1 }]}>Add location</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      )}
      <Text style={s.help}>Shows this mission on the Missions map. Never an address of a private home or of vulnerable people.</Text>
      <LocationPicker visible={open} category={category} initial={value} onClose={() => setOpen(false)} onDone={(v) => { setOpen(false); onChange(v); }} />
    </View>
  );
}

export default function LocationPicker({ visible, category, initial, onClose, onDone }: {
  visible: boolean; category: string | null; initial: ChosenLocation | null; onClose: () => void; onDone: (v: ChosenLocation) => void;
}) {
  const insets = useSafeAreaInsets();
  const { resolvedMode } = useTheme();
  const { colors, s } = useMissionStyles();
  const map = useRef<MissionMapHandle>(null);
  const sensitive = !!category && SENSITIVE_CATEGORIES.has(category);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(initial ? { lat: initial.lat, lng: initial.lng } : null);
  const [label, setLabel] = useState(initial?.label ?? "");
  const [cc, setCc] = useState<string | null>(initial?.countryCode ?? null);
  const [vis, setVis] = useState<LocationVisibility>(initial?.visibility ?? (sensitive ? "city" : "general"));
  const [confirmed, setConfirmed] = useState(!!initial?.confirmSensitive);
  const [q, setQ] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (visible && sensitive && vis === "exact" && !initial) setVis("city"); }, [visible, sensitive]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (q.trim().length < 2) { setPlaces([]); return; }
    const h = setTimeout(() => { searchPlacesOnly(q).then((r) => setPlaces(r.places)).catch(() => setPlaces([])); }, 450);
    return () => clearTimeout(h);
  }, [q]);

  const choose = async (lat: number, lng: number, name?: string, code?: string | null) => {
    setPoint({ lat, lng }); map.current?.pin(lat, lng);
    if (name) { setLabel(name); setCc(code ?? null); return; }
    setBusy(true);
    try { const r = await reversePlace(lat, lng); if (r.place) { setLabel(r.place.label || r.place.name); setCc(r.place.countryCode); } } catch { /* the member can type a name */ }
    finally { setBusy(false); }
  };
  const pickPlace = (p: Place) => {
    setQ(""); setPlaces([]);
    if (p.bbox) map.current?.fit(p.bbox); else map.current?.flyTo(p.lat, p.lng, 15);
    void choose(p.lat, p.lng, p.label || p.name, p.countryCode);
  };
  const canSave = !!point && (vis !== "exact" || !sensitive || confirmed);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.lightCream }}>
        <View style={{ height: "48%" }}>
          <MissionMapView ref={map} pick dark={resolvedMode === "dark"} brand={colors.accentGreen} features={[]}
            start={initial ? { lat: initial.lat, lng: initial.lng, zoom: 14 } : { lat: 15, lng: 10, zoom: 1.4 }}
            onReady={() => { if (initial) map.current?.pin(initial.lat, initial.lng); }}
            onTap={(lat, lng) => void choose(lat, lng)} />
          <View style={[st.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
            <TouchableOpacity onPress={onClose} style={[st.round, { backgroundColor: colors.card }]} accessibilityRole="button" accessibilityLabel="Cancel"><Ionicons name="close" size={22} color={colors.textDark} /></TouchableOpacity>
            <View style={[st.search, { backgroundColor: colors.card }]}>
              <Ionicons name="search" size={16} color={colors.textMuted} />
              <TextInput value={q} onChangeText={setQ} placeholder="Search a place, street or city" placeholderTextColor={colors.textMuted} style={[st.input, { color: colors.textDark }]} accessibilityLabel="Search a place" />
            </View>
          </View>
          {places.length ? (
            <ScrollView style={[st.results, { backgroundColor: colors.card, borderColor: colors.borderBeige, top: insets.top + 62 }]} keyboardShouldPersistTaps="handled">
              {places.map((p, i) => (
                <TouchableOpacity key={i} style={st.resRow} onPress={() => pickPlace(p)} accessibilityRole="button">
                  <Ionicons name="location-outline" size={18} color={colors.accentGreen} />
                  <View style={{ flex: 1 }}><Text style={s.strong} numberOfLines={1}>{p.name}</Text><Text style={s.muted} numberOfLines={1}>{p.label}</Text></View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
          <Text style={s.muted}>{point ? "Tap the map again to move the pin." : "Search for a place, or tap the map to drop a pin."}</Text>
          <View style={{ gap: 6, marginTop: 12 }}>
            <Text style={s.label}>Place name</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <TextInput value={label} onChangeText={setLabel} maxLength={120} placeholder="Add a place, city or nation" placeholderTextColor={colors.textMuted} style={[s.input, { flex: 1 }]} accessibilityLabel="Place name" />
              {busy ? <ActivityIndicator color={colors.accentGreen} /> : null}
            </View>
          </View>
          {sensitive ? (
            <View style={[st.warn, { borderColor: "#E5A000", backgroundColor: "rgba(229,160,0,0.1)" }]}>
              <Ionicons name="shield-half-outline" size={20} color="#E5A000" />
              <Text style={[s.muted, { flex: 1, color: colors.textDark }]}>{categoryLabel(category)} can involve people at risk. The map shows a city area unless you are sure an exact place is safe to share.</Text>
            </View>
          ) : null}
          <Text style={[s.label, { marginTop: 16 }]}>Who sees where</Text>
          <View style={{ gap: 8, marginTop: 8 }} accessibilityRole="radiogroup">
            {ORDER.map((v) => {
              const on = vis === v;
              return (
                <TouchableOpacity key={v} onPress={() => setVis(v)} style={[s.option, on && s.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                  <Ionicons name={VISIBILITY_TEXT[v].icon as any} size={20} color={on ? colors.accentGreen : colors.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.optionLabel, on && { color: colors.accentText ?? colors.accentGreen }]}>{VISIBILITY_TEXT[v].label}</Text>
                    <Text style={s.help}>{VISIBILITY_TEXT[v].help}</Text>
                  </View>
                  <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={on ? colors.accentGreen : colors.textMuted} />
                </TouchableOpacity>
              );
            })}
          </View>
          {sensitive && vis === "exact" ? (
            <View style={[s.option, { marginTop: 10 }]}>
              <Text style={[s.optionLabel, { flex: 1 }]}>I confirm this exact place is public and safe to show</Text>
              <Switch value={confirmed} onValueChange={setConfirmed} accessibilityLabel="Confirm the exact place is safe to show" trackColor={{ true: colors.accentGreen, false: colors.borderBeige }} />
            </View>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10, marginTop: 18 }}>
            <TouchableOpacity onPress={onClose} style={[st.btn, { borderWidth: 1, borderColor: colors.borderBeige }]} accessibilityRole="button"><Text style={[s.strong]}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity disabled={!canSave} onPress={() => point && onDone({ lat: point.lat, lng: point.lng, label: label.trim(), countryCode: cc, visibility: vis, confirmSensitive: sensitive && vis === "exact" ? confirmed : undefined })}
              style={[st.btn, { flex: 1, backgroundColor: canSave ? colors.accentGreen : colors.borderBeige }]} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
              <Text style={{ color: "#FFFFFF", fontFamily: "Inter_700Bold", fontSize: 15 }}>Use this place</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", gap: 8, paddingHorizontal: 12 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", elevation: 3, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  search: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, borderRadius: 22, paddingHorizontal: 14, elevation: 3, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  input: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular", paddingVertical: 8 },
  results: { position: "absolute", left: 12, right: 12, maxHeight: 260, borderRadius: 14, borderWidth: 1 },
  resRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 50 },
  warn: { flexDirection: "row", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, marginTop: 14 },
  btn: { minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
});
