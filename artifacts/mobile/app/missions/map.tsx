import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, ActivityIndicator, Image, Modal, Pressable, useWindowDimensions } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { timeAgo } from "@/lib/timeFormat";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";
import { categoryLabel, categoryColour } from "@/lib/missionCategories";
import { CategoryDropdown } from "@/components/missions/CategoryDropdown";
import MissionMapView from "@/components/missions/map/MissionMapView";
import type { MapFeature, MissionMapHandle } from "@/components/missions/map/missionMapTypes";
import { getPost, getProject, followAccount, ACCOUNT_KIND_LABEL } from "@/lib/missionsNetApi";
import {
  getMapPoints, getNearby, searchMap, reportLocation, locationAnswer, askAndLocate, currentPosition, formatKm, zoomFor,
  type MapPoint, type MapFilters, type Place,
} from "@/lib/missionsMapApi";

// Missions Discovery Map (owner brief 2026-12-14; docs/missions-network/discovery-map.md). Full screen, map first:
// Nearby (closest first — distance only, never likes or popularity) when the member shares their location, otherwise
// search a city / country / street or browse the world. Markers cluster, colours follow the mission category, an
// approximate place shows a soft ring. Tapping a marker opens a preview without leaving the map; "Open mission" goes
// to the mission and Back returns to the same place on the map. Only public mission work at its PUBLIC point is shown —
// never anyone's live location (the "you are here" dot stays on this device).

type Mode = "nearby" | "city" | "country" | "world";
const RADII = [5, 10, 25, 50, 100, 0];
const ACTIVITY: [string, string][] = [["ongoing", "Ongoing"], ["recent", "Recently documented"], ["past", "Past"]];
const KINDS: [string, string][] = [["individual", "Individual missionaries"], ["church", "Churches"], ["organisation", "Ministries and organisations"], ["other", "Other"]];
const WORLD = { lat: 15, lng: 10, zoom: 1.4 };
const REPORT: [string, string][] = [["inaccurate", "Wrong place"], ["sensitive", "Puts people at risk"], ["privacy", "Private address"], ["misleading", "Misleading"], ["inappropriate", "Inappropriate"], ["fraudulent", "Fake organisation"]];

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const activityText = (a: MapPoint["activity"]) => (a === "ongoing" ? "Ongoing" : a === "recent" ? "Recently documented" : "Past activity");

export default function MissionsMapScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors, resolvedMode } = useTheme();
  const s = makeStyles(colors);
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const params = useLocalSearchParams<{ lat?: string; lng?: string; zoom?: string; focus?: string }>();
  const map = useRef<MissionMapHandle>(null);

  const linkStart = Number.isFinite(Number(params.lat)) && Number.isFinite(Number(params.lng)) && params.lat ? { lat: Number(params.lat), lng: Number(params.lng), zoom: Number(params.zoom) || 12 } : null;
  const [start] = useState(linkStart ?? WORLD);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [answer, setAnswer] = useState<"granted" | "denied" | null | "loading">("loading");
  const [mode, setMode] = useState<Mode>(linkStart ? "city" : "world");
  const [listView, setListView] = useState(false);
  const [radius, setRadius] = useState(25);
  const [filters, setFilters] = useState<MapFilters>({ category: null, accountKind: [], activity: [], type: [] });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [vp, setVp] = useState<{ bbox: [number, number, number, number]; zoom: number; center: { lat: number; lng: number } } | null>(null);
  const [points, setPoints] = useState<MapPoint[]>([]);
  const [nearby, setNearby] = useState<MapPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [mapError, setMapError] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchMap>> | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<MapPoint | null>(null);
  const [detail, setDetail] = useState<{ image: string | null; text: string | null; logo: string | null } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Where "nearby" is measured from: my location, else the chosen place, else the map centre.
  const origin = me ?? (place ? { lat: place.lat, lng: place.lng } : vp?.center ?? null);

  // ── location: never asked on open; only after the member presses "Use my location" ──
  useEffect(() => {
    (async () => {
      const a = await locationAnswer();
      setAnswer(a);
      if (a === "granted" && !linkStart) {
        const pos = await currentPosition();
        if (pos) { setMe(pos); setMode("nearby"); map.current?.setMe(pos.lat, pos.lng); map.current?.flyTo(pos.lat, pos.lng, 11); }
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const useMyLocation = async () => {
    setNote(null);
    const pos = await askAndLocate();
    if (!pos) { setAnswer("denied"); setNote("Location is off. Search a city, country or street instead, or move the map."); return; }
    setAnswer("granted"); setMe(pos); setMode("nearby"); setPlace(null);
    map.current?.setMe(pos.lat, pos.lng); map.current?.flyTo(pos.lat, pos.lng, 11);
  };

  // ── data ──
  const loadPoints = useCallback(async (bbox: [number, number, number, number] | null) => {
    setLoading(true);
    try { setPoints((await getMapPoints(filters, bbox)).points); } catch { /* keep what is shown */ } finally { setLoading(false); }
  }, [filters]);
  useEffect(() => { if (vp) void loadPoints(vp.bbox); }, [vp, loadPoints]);
  useEffect(() => {
    if (mode !== "nearby" || !origin) return;
    getNearby(origin, filters, radius || null).then((r) => setNearby(r.points)).catch(() => setNearby([]));
  }, [mode, origin?.lat, origin?.lng, filters, radius]); // eslint-disable-line react-hooks/exhaustive-deps

  const features: MapFeature[] = useMemo(() => points.map((p) => ({
    type: "Feature" as const, id: p.id, geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] as [number, number] },
    properties: { id: p.id, ptype: p.type, color: categoryColour(p.category, colors.accentGreen), approximate: p.approximate },
  })), [points, colors.accentGreen]);

  // ── selection / preview ──
  const select = useCallback(async (p: MapPoint | null) => {
    setSelected(p); setDetail(null); setReportOpen(false);
    map.current?.select(p?.id ?? null);
    if (!p) return;
    try {
      if (p.type === "post") {
        const r = await getPost(p.id);
        setDetail({ image: r.post.media.find((m) => m.type === "image")?.url ?? null, text: r.post.caption, logo: r.post.account?.logoUrl ?? null });
      } else {
        const r: any = await getProject(p.id);
        setDetail({ image: null, text: r.project?.description ?? null, logo: r.account?.logoUrl ?? null });
      }
    } catch { setDetail({ image: null, text: null, logo: null }); }
  }, []);
  // Deep link focus (?focus=post:<id>): open that mission's preview once its point has loaded.
  const focusDone = useRef(false);
  useEffect(() => {
    if (focusDone.current || !params.focus) return;
    const id = String(params.focus).split(":")[1];
    const hit = points.find((p) => p.id === id);
    if (hit) { focusDone.current = true; void select(hit); }
  }, [points, params.focus, select]);
  const onMarker = (id: string | null) => {
    if (!id) { void select(null); return; }
    const p = points.find((x) => x.id === id) ?? nearby.find((x) => x.id === id);
    if (p) void select(p);
  };
  const openMission = (p: MapPoint) => router.push((p.type === "post" ? `/missions/post/${p.id}` : `/missions/project/${p.id}`) as any);

  // ── modes ──
  const goMode = (m: Mode) => {
    setMode(m);
    const at = me ?? (place ? { lat: place.lat, lng: place.lng } : vp?.center ?? null);
    if (m === "world") { map.current?.flyTo(WORLD.lat, WORLD.lng, WORLD.zoom); return; }
    if (m === "nearby") { if (!me && !place) { void useMyLocation(); return; } if (at) map.current?.flyTo(at.lat, at.lng, 11); return; }
    if (!at) return;
    if (m === "city") { if (place?.bbox && place.kind !== "country") map.current?.fit(place.bbox); else map.current?.flyTo(at.lat, at.lng, 10.5); }
    if (m === "country") { if (place?.bbox && place.kind === "country") map.current?.fit(place.bbox); else map.current?.flyTo(at.lat, at.lng, 5); }
  };

  // ── search (debounced; places and missions kept apart) ──
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) { setResults(null); setSearching(false); return; }
    setSearching(true);
    const h = setTimeout(() => { searchMap(text, origin).then(setResults).catch(() => setResults({ places: [], missions: [], accounts: [] })).finally(() => setSearching(false)); }, 450);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const choosePlace = (pl: Place) => {
    setPlace(pl); setQ(""); setResults(null); void select(null);
    const country = pl.kind === "country";
    setMode(country ? "country" : "city");
    if (pl.bbox) map.current?.fit(pl.bbox); else map.current?.flyTo(pl.lat, pl.lng, country ? 5 : pl.kind === "street" || pl.kind === "house" ? 16 : 12);
  };
  const chooseMission = (p: MapPoint) => { setQ(""); setResults(null); map.current?.flyTo(p.lat, p.lng, zoomFor(p)); void select(p); };

  // ── what the list shows ──
  const list = useMemo(() => {
    if (mode === "nearby") return nearby;
    const base = points.map((p) => (origin ? { ...p, distanceKm: Math.round(km(origin, p) * 10) / 10 } : p));
    return [...base].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  }, [mode, nearby, points, origin?.lat, origin?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const areaCats = useMemo(() => [...new Set(points.map((p) => p.category).filter(Boolean) as string[])], [points]);
  const activeFilters = (filters.category ? 1 : 0) + (filters.accountKind?.length ?? 0) + (filters.activity?.length ?? 0) + (filters.type?.length ?? 0);
  const close = () => (router.canGoBack() ? router.back() : router.replace(MISSIONS_ROUTE as any));
  const distanceOf = (p: MapPoint) => formatKm(p.distanceKm ?? (me || place ? km(origin!, p) : undefined));
  const toggleIn = (key: "accountKind" | "activity" | "type", v: string) =>
    setFilters((f) => { const cur = f[key] ?? []; return { ...f, [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] }; });

  const Chip = ({ on, label, onPress, icon }: { on: boolean; label: string; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap }) => (
    <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
      {icon ? <Ionicons name={icon} size={14} color={on ? "#FFFFFF" : colors.textDark} /> : null}
      <Text style={[s.chipText, on && { color: "#FFFFFF" }]}>{label}</Text>
    </TouchableOpacity>
  );
  const Small = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <TouchableOpacity style={[s.smallChip, on && s.smallChipOn]} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
      <Text style={[s.smallChipText, on && { color: "#FFFFFF" }]}>{label}</Text>
    </TouchableOpacity>
  );
  const Row = ({ p }: { p: MapPoint }) => (
    <TouchableOpacity style={s.row} onPress={() => { setListView(false); map.current?.flyTo(p.lat, p.lng, zoomFor(p)); void select(p); }} accessibilityRole="button">
      <View style={[s.rowDot, { backgroundColor: categoryColour(p.category, colors.accentGreen) }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{p.title}</Text>
        <Text style={s.rowMeta} numberOfLines={1}>{[p.account?.name, categoryLabel(p.category), p.label].filter(Boolean).join(" · ")}</Text>
        <Text style={s.rowMeta}>{[activityText(p.activity), distanceOf(p), p.approximate ? "approximate place" : null].filter(Boolean).join(" · ")}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );

  const preview = selected ? (
    <View style={[s.preview, wide ? s.previewWide : { paddingBottom: insets.bottom + 14 }]}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        {detail?.image ? <Image source={{ uri: detail.image }} style={s.thumb} accessibilityIgnoresInvertColors /> : (
          <View style={[s.thumb, { backgroundColor: withAlpha(categoryColour(selected.category, colors.accentGreen), 0.18), alignItems: "center", justifyContent: "center" }]}>
            {detail?.logo ? <Image source={{ uri: detail.logo }} style={{ width: 44, height: 44, borderRadius: 22 }} /> : <Ionicons name={selected.type === "project" ? "flag" : selected.kind === "reel" ? "videocam" : "images"} size={26} color={categoryColour(selected.category, colors.accentGreen)} />}
          </View>
        )}
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={s.badge}>{selected.type === "project" ? "Mission project" : "Mission post"} · {activityText(selected.activity)}</Text>
          <Text style={s.previewTitle} numberOfLines={2}>{selected.title}</Text>
          {selected.account ? <Text style={s.rowMeta} onPress={() => router.push(`/missions/profile/${selected.account!.id}` as any)}>{selected.account.name} · {(ACCOUNT_KIND_LABEL as Record<string, string>)[selected.account.kind] ?? ""}</Text> : null}
          <Text style={s.rowMeta} numberOfLines={1}>{[categoryLabel(selected.category), selected.label].filter(Boolean).join(" · ")}</Text>
          <Text style={s.rowMeta}>{[distanceOf(selected) ? `${distanceOf(selected)} away` : null, selected.precision === "country" ? "Country only" : selected.precision === "city" ? "City area" : selected.approximate ? "Approximate place" : "Exact public place", selected.date ? timeAgo(selected.date, "ago") : null].filter(Boolean).join(" · ")}</Text>
        </View>
        <TouchableOpacity onPress={() => void select(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close preview"><Ionicons name="close" size={22} color={colors.textMuted} /></TouchableOpacity>
      </View>
      {detail?.text ? <Text style={s.previewText} numberOfLines={2}>{detail.text}</Text> : !detail ? <ActivityIndicator color={colors.accentGreen} style={{ marginTop: 6 }} /> : null}
      <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
        <TouchableOpacity style={[s.primary, { flex: 1 }]} onPress={() => openMission(selected)} accessibilityRole="button"><Text style={s.primaryText}>Open mission</Text></TouchableOpacity>
        {selected.account ? <TouchableOpacity style={s.secondary} onPress={async () => { try { await followAccount(selected.account!.id, true); setNote(`Following ${selected.account!.name}.`); } catch { setNote("That didn't work."); } }} accessibilityRole="button"><Text style={s.secondaryText}>Follow</Text></TouchableOpacity> : null}
        <TouchableOpacity style={s.secondary} onPress={() => setReportOpen((v) => !v)} accessibilityRole="button" accessibilityLabel="Report this location"><Ionicons name="flag-outline" size={18} color={colors.textDark} /></TouchableOpacity>
      </View>
      {reportOpen ? (
        <View style={{ marginTop: 10, gap: 6 }}>
          <Text style={s.rowMeta}>What's wrong with this location?</Text>
          <View style={s.wrap}>
            {REPORT.map(([k, l]) => (
              <Small key={k} on={false} label={l} onPress={async () => {
                try { await reportLocation(selected.type, selected.id, k); setNote("Thank you. P2P's team will look at it."); } catch (e: any) { setNote(e?.message || "The report couldn't be sent."); }
                setReportOpen(false);
              }} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <View style={s.screen}>
      <View style={StyleSheet.absoluteFill}>
        <MissionMapView ref={map} dark={resolvedMode === "dark"} brand={colors.accentGreen} start={start} features={features}
          onViewport={(v) => setVp(v)} onSelect={(id) => onMarker(id)} onError={() => setMapError(true)}
          onReady={() => { if (me) map.current?.setMe(me.lat, me.lng); }} />
      </View>

      {/* Top: back, search, filters, modes */}
      <View style={[s.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={s.searchRow}>
          <TouchableOpacity onPress={close} style={s.roundBtn} accessibilityRole="button" accessibilityLabel={t("missions.v2.back")}><Ionicons name="arrow-back" size={22} color={colors.textDark} /></TouchableOpacity>
          <View style={s.search}>
            <Ionicons name="search" size={17} color={colors.textMuted} />
            <TextInput value={q} onChangeText={setQ} placeholder={t("missions.map.search", "Search a city, country, street or mission")} placeholderTextColor={colors.textMuted} style={s.searchInput} returnKeyType="search" accessibilityLabel="Search the map" />
            {searching ? <ActivityIndicator size="small" color={colors.accentGreen} /> : q ? <TouchableOpacity onPress={() => { setQ(""); setResults(null); }} hitSlop={8} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={18} color={colors.textMuted} /></TouchableOpacity> : null}
          </View>
          <TouchableOpacity onPress={() => setFiltersOpen(true)} style={s.roundBtn} accessibilityRole="button" accessibilityLabel={`Filters${activeFilters ? ` (${activeFilters})` : ""}`}>
            <Ionicons name="options-outline" size={21} color={colors.textDark} />
            {activeFilters ? <View style={s.dot}><Text style={s.dotText}>{activeFilters}</Text></View> : null}
          </TouchableOpacity>
        </View>
        {results ? (
          <ScrollView style={s.results} keyboardShouldPersistTaps="handled">
            {results.places.length ? <Text style={s.resHead}>Places</Text> : null}
            {results.places.map((pl, i) => (
              <TouchableOpacity key={`p${i}`} style={s.resRow} onPress={() => choosePlace(pl)} accessibilityRole="button">
                <Ionicons name={pl.kind === "country" ? "flag-outline" : pl.kind === "city" ? "business-outline" : pl.kind === "street" ? "trail-sign-outline" : "location-outline"} size={18} color={colors.accentGreen} />
                <View style={{ flex: 1 }}><Text style={s.rowTitle} numberOfLines={1}>{pl.name}</Text><Text style={s.rowMeta} numberOfLines={1}>{pl.label}</Text></View>
              </TouchableOpacity>
            ))}
            {results.missions.length ? <Text style={s.resHead}>Missions on the map</Text> : null}
            {results.missions.map((p) => (
              <TouchableOpacity key={p.id} style={s.resRow} onPress={() => chooseMission(p)} accessibilityRole="button">
                <View style={[s.rowDot, { backgroundColor: categoryColour(p.category, colors.accentGreen) }]} />
                <View style={{ flex: 1 }}><Text style={s.rowTitle} numberOfLines={1}>{p.title}</Text><Text style={s.rowMeta} numberOfLines={1}>{[p.account?.name, p.label].filter(Boolean).join(" · ")}</Text></View>
              </TouchableOpacity>
            ))}
            {results.accounts.length ? <Text style={s.resHead}>Churches, ministries and missionaries</Text> : null}
            {results.accounts.map((a) => (
              <TouchableOpacity key={a.id} style={s.resRow} onPress={() => router.push(`/missions/profile/${a.id}` as any)} accessibilityRole="button">
                <Ionicons name={a.kind === "church" ? "home-outline" : a.kind === "organisation" ? "business-outline" : "person-outline"} size={18} color={colors.accentGreen} />
                <View style={{ flex: 1 }}><Text style={s.rowTitle} numberOfLines={1}>{a.name}</Text><Text style={s.rowMeta} numberOfLines={1}>{[a.place, a.onMap ? "On the map" : "Not on the map"].filter(Boolean).join(" · ")}</Text></View>
              </TouchableOpacity>
            ))}
            {!results.places.length && !results.missions.length && !results.accounts.length ? <Text style={[s.rowMeta, { padding: 14 }]}>Nothing found for “{q.trim()}”.</Text> : null}
          </ScrollView>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 }}>
            <Chip on={mode === "nearby"} label="Nearby" icon="navigate" onPress={() => goMode("nearby")} />
            <Chip on={mode === "city"} label="This City" icon="business-outline" onPress={() => goMode("city")} />
            <Chip on={mode === "country"} label="This Country" icon="flag-outline" onPress={() => goMode("country")} />
            <Chip on={mode === "world"} label="Worldwide" icon="earth" onPress={() => goMode("world")} />
          </ScrollView>
        )}
      </View>

      {/* Right-side controls */}
      {!results ? (
        <View style={[s.controls, { top: insets.top + 118 }]}>
          <TouchableOpacity onPress={() => (me ? map.current?.flyTo(me.lat, me.lng, 12) : void useMyLocation())} style={s.roundBtn} accessibilityRole="button" accessibilityLabel="Go to my location"><Ionicons name="locate" size={21} color={colors.accentGreen} /></TouchableOpacity>
          <TouchableOpacity onPress={() => setListView((v) => !v)} style={s.roundBtn} accessibilityRole="button" accessibilityLabel={listView ? "Show the map" : "Show as a list"}><Ionicons name={listView ? "map-outline" : "list"} size={21} color={colors.textDark} /></TouchableOpacity>
          <TouchableOpacity onPress={() => router.push(MISSIONS_ROUTE as any)} style={s.roundBtn} accessibilityRole="button" accessibilityLabel="Missions feed"><Ionicons name="albums-outline" size={20} color={colors.textDark} /></TouchableOpacity>
        </View>
      ) : null}

      {/* First visit without location: explain before asking */}
      {answer === null && !me && !results && !selected && !listView ? (
        <View style={[s.intro, { bottom: insets.bottom + 18 }]}>
          <Text style={s.previewTitle}>Discover missions near you</Text>
          <Text style={s.previewText}>Share your approximate location to see public mission work closest to you first. It is used only on this map. It is never shown to anyone and never added to your posts.</Text>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
            <TouchableOpacity style={[s.primary, { flex: 1 }]} onPress={useMyLocation} accessibilityRole="button"><Text style={s.primaryText}>Use my location</Text></TouchableOpacity>
            <TouchableOpacity style={[s.secondary, { flex: 1 }]} onPress={() => setAnswer("denied")} accessibilityRole="button"><Text style={s.secondaryText}>Search a place</Text></TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* List (nearby / this area) */}
      {listView && !results ? (
        <View style={[s.listSheet, { paddingBottom: insets.bottom + 10 }]}>
          <Text style={s.previewTitle}>{mode === "nearby" ? (me ? "Nearest to you" : place ? `Nearest to ${place.name}` : "Nearest to the map centre") : place ? place.label : mode === "world" ? "Worldwide" : "In this area"}</Text>
          {mode === "nearby" ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 8 }} style={{ flexGrow: 0 }}>
              {RADII.map((r) => <Small key={r} on={radius === r} label={r ? `Within ${r} km` : "All nearby"} onPress={() => setRadius(r)} />)}
            </ScrollView>
          ) : areaCats.length ? (
            <Text style={[s.rowMeta, { marginVertical: 6 }]}>{`${points.length} public ${points.length === 1 ? "mission" : "missions"} in view · ${areaCats.map((c) => categoryLabel(c)).join(", ")}`}</Text>
          ) : null}
          <ScrollView>
            {list.length ? list.map((p) => <Row key={`${p.type}:${p.id}`} p={p} />) : (
              <Text style={[s.rowMeta, { paddingVertical: 18 }]}>{loading ? "Loading…" : mode === "nearby" ? "No public missions documented within this distance yet. Try a larger distance, or explore the map." : "No public missions documented here yet."}</Text>
            )}
          </ScrollView>
        </View>
      ) : null}

      {preview}
      {note ? <TouchableOpacity onPress={() => setNote(null)} style={[s.toast, { bottom: insets.bottom + (selected ? 240 : 24) }]} accessibilityRole="button"><Text style={s.toastText}>{note}</Text></TouchableOpacity> : null}
      {mapError ? <View style={[s.toast, { top: insets.top + 118 }]}><Text style={s.toastText}>The map couldn't load. You can still search and use the list.</Text></View> : null}

      {/* Filters */}
      <Modal visible={filtersOpen} transparent animationType="slide" onRequestClose={() => setFiltersOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setFiltersOpen(false)} accessibilityLabel="Close filters" />
        <View style={[s.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Text style={[s.previewTitle, { flex: 1 }]}>Filters</Text>
            <TouchableOpacity onPress={() => { setFilters({ category: null, accountKind: [], activity: [], type: [] }); setRadius(25); if (me) goMode("nearby"); }} accessibilityRole="button"><Text style={s.link}>Clear</Text></TouchableOpacity>
          </View>
          <ScrollView>
            <CategoryDropdown label="Mission category" value={filters.category ?? null} onChange={(v) => setFilters((f) => ({ ...f, category: v }))} allowAll allowCustom={false} placeholder="All missions" />
            <Text style={s.filterHead}>Activity</Text>
            <View style={s.wrap}>{ACTIVITY.map(([k, l]) => <Small key={k} on={!!filters.activity?.includes(k)} label={l} onPress={() => toggleIn("activity", k)} />)}</View>
            <Text style={s.filterHead}>Who</Text>
            <View style={s.wrap}>{KINDS.map(([k, l]) => <Small key={k} on={!!filters.accountKind?.includes(k)} label={l} onPress={() => toggleIn("accountKind", k)} />)}</View>
            <Text style={s.filterHead}>Show</Text>
            <View style={s.wrap}>{[["post", "Posts"], ["project", "Projects"]].map(([k, l]) => <Small key={k} on={!!filters.type?.includes(k)} label={l} onPress={() => toggleIn("type", k)} />)}</View>
            <Text style={s.filterHead}>Nearby distance</Text>
            <View style={s.wrap}>{RADII.map((r) => <Small key={r} on={radius === r} label={r ? `Within ${r} km` : "All nearby"} onPress={() => setRadius(r)} />)}</View>
            <Text style={[s.rowMeta, { marginTop: 14 }]}>Only public mission work is shown, at the place its team chose to share. Approximate places show a soft circle. Nobody's live location is ever shown. Map data © OpenStreetMap contributors (ODbL); map tiles by OpenFreeMap.</Text>
          </ScrollView>
          <TouchableOpacity style={[s.primary, { marginTop: 12 }]} onPress={() => setFiltersOpen(false)} accessibilityRole="button"><Text style={s.primaryText}>Show results</Text></TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

function makeStyles(c: AppColors) {
  const card = c.card;
  const shadow = { shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3 };
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    top: { position: "absolute", left: 0, right: 0, top: 0 },
    searchRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
    roundBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: card, alignItems: "center", justifyContent: "center", ...shadow },
    search: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, borderRadius: 22, paddingHorizontal: 14, backgroundColor: card, ...shadow },
    searchInput: { flex: 1, fontSize: 15, color: c.textDark, fontFamily: "Inter_400Regular", paddingVertical: 8 },
    dot: { position: "absolute", top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: c.accentGreen, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
    dotText: { color: "#FFFFFF", fontSize: 10, fontFamily: "Inter_700Bold" },
    chip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 13, borderRadius: 18, backgroundColor: card, ...shadow },
    chipOn: { backgroundColor: c.accentGreen },
    chipText: { fontSize: 13, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    results: { marginTop: 8, marginHorizontal: 12, maxHeight: 420, borderRadius: 16, backgroundColor: card, borderWidth: 1, borderColor: c.borderBeige },
    resHead: { fontSize: 11.5, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 },
    resRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 52 },
    controls: { position: "absolute", right: 12, gap: 10 },
    intro: { position: "absolute", left: 12, right: 12, padding: 16, borderRadius: 18, backgroundColor: card, borderWidth: 1, borderColor: c.borderBeige },
    preview: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: card, borderWidth: 1, borderColor: c.borderBeige },
    previewWide: { left: undefined, right: 16, bottom: 16, width: 400, borderRadius: 20 },
    thumb: { width: 76, height: 76, borderRadius: 12 },
    badge: { fontSize: 11, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },
    previewTitle: { fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold" },
    previewText: { fontSize: 13.5, lineHeight: 19, color: c.textMid, fontFamily: "Inter_400Regular", marginTop: 6 },
    primary: { minHeight: 44, borderRadius: 12, backgroundColor: c.accentGreen, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
    primaryText: { color: "#FFFFFF", fontSize: 14.5, fontFamily: "Inter_700Bold" },
    secondary: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
    secondaryText: { color: c.textDark, fontSize: 14, fontFamily: "Inter_600SemiBold" },
    listSheet: { position: "absolute", left: 0, right: 0, bottom: 0, height: "55%", paddingHorizontal: 16, paddingTop: 14, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: card, borderWidth: 1, borderColor: c.borderBeige },
    row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borderBeige },
    rowDot: { width: 12, height: 12, borderRadius: 6 },
    rowTitle: { fontSize: 14.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    rowMeta: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular" },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    smallChip: { minHeight: 32, paddingHorizontal: 11, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, justifyContent: "center" },
    smallChipOn: { backgroundColor: c.accentGreen, borderColor: c.accentGreen },
    smallChipText: { fontSize: 12.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    toast: { position: "absolute", left: 16, right: 16, padding: 12, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.78)" },
    toastText: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_500Medium", textAlign: "center" },
    backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" },
    sheet: { position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "85%", padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: card },
    filterHead: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6, marginTop: 16, marginBottom: 8 },
    link: { color: c.accentText ?? c.accentGreen, fontSize: 14, fontFamily: "Inter_700Bold" },
  });
}
