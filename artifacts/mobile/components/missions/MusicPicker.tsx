import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, Modal, TextInput, FlatList, StyleSheet, ActivityIndicator, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { useMissionStyles } from "@/components/missions/ui";
import { withAlpha } from "@/lib/colorUtils";
import { getMusicStatus, searchMusic, freshPreview, removeSong, clock, type MusicChoice, type MusicStatus, type MusicTrack } from "@/lib/musicApi";

// Gospel music for a Reel — picked freely, like Instagram (owner 2026-12-14). Search a Gospel collection, tap a song
// to hear it, "Use" it, then choose where the song starts and how loud the song and the video's own sound are.
// Previews play only when tapped (they may cost credits later) and stop when the picker closes.

const LEVELS = [
  { v: 0, label: "Off" }, { v: 0.25, label: "Low" }, { v: 0.5, label: "Medium" }, { v: 0.8, label: "High" }, { v: 1, label: "Full" },
];

function usePreview() {
  const player = useRef<AudioPlayer | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = useCallback(() => { try { player.current?.pause(); } catch {} setPlaying(null); }, []);
  useEffect(() => () => { try { player.current?.remove(); } catch {} player.current = null; }, []);
  const play = useCallback(async (t: MusicTrack, from = 0, volume = 1) => {
    setPlaying(t.id);
    const start = async (url: string) => {
      if (!player.current) player.current = createAudioPlayer({ uri: url });
      else player.current.replace({ uri: url });
      const p = player.current;
      p.volume = volume;
      const sub = p.addListener("playbackStatusUpdate", (x) => { if (x.didJustFinish) { sub.remove(); setPlaying(null); } });
      if (from > 0) { try { await p.seekTo(from); } catch {} }
      p.play();
    };
    try {
      await start(t.previewUrl ?? (await freshPreview(t.id)).url);
    } catch {
      try { await start((await freshPreview(t.id)).url); } catch { setPlaying(null); }
    }
  }, []);
  return { playing, play, stop };
}

export function MusicSection({ value, onChange, forPhotos = false }: { value: MusicChoice | null; onChange: (v: MusicChoice | null) => void; forPhotos?: boolean }) {
  const { colors, s } = useMissionStyles();
  const [status, setStatus] = useState<MusicStatus | null>(null);
  const [open, setOpen] = useState(false);
  const preview = usePreview();

  useEffect(() => { getMusicStatus().then(setStatus).catch(() => setStatus({ enabled: false, collections: [], dailySearchLimit: 0 })); }, []);

  if (!status) return null;
  if (!status.enabled) {
    return (
      <View style={[s.card, { marginTop: 16 }]}>
        <Text style={s.strong}><Ionicons name="musical-notes-outline" size={14} color={colors.textMuted} /> Gospel music</Text>
        <Text style={s.muted}>Adding Gospel music isn't switched on yet. Your video's original sound is kept.</Text>
      </View>
    );
  }

  const set = (patch: Partial<MusicChoice>) => value && onChange({ ...value, ...patch });
  const dur = value?.track.durationSeconds ?? 0;
  const step = (d: number) => value && set({ startSeconds: Math.max(0, Math.min(Math.max(0, dur - 5), Math.round(value.startSeconds + d))) });

  return (
    <View style={[s.card, { marginTop: 16, gap: 10 }]}>
      <Text style={s.strong}><Ionicons name="musical-notes" size={14} color={colors.accentGreen} /> Gospel music</Text>
      {!value ? (
        <>
          <Text style={s.muted}>{forPhotos ? "Add a Gospel song to your photos. It plays while people look at your post." : "Add a Gospel song to your Reel. Your video's own sound is turned off — you can turn it back up."}</Text>
          <TouchableOpacity onPress={() => setOpen(true)} style={[st.addBtn, { borderColor: colors.accentGreen, backgroundColor: withAlpha(colors.accentGreen, 0.08) }]} accessibilityRole="button" accessibilityLabel="Add Gospel music">
            <Ionicons name="add-circle-outline" size={20} color={colors.accentGreen} />
            <Text style={[st.addText, { color: colors.accentText ?? colors.accentGreen }]}>Add music</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <View style={st.row}>
            <TouchableOpacity onPress={() => (preview.playing ? preview.stop() : preview.play(value.track, value.startSeconds, value.musicVolume || 0.8))} style={[st.playBtn, { backgroundColor: withAlpha(colors.accentGreen, 0.12) }]} accessibilityRole="button" accessibilityLabel={preview.playing ? "Stop" : "Play from the chosen start"}>
              <Ionicons name={preview.playing ? "pause" : "play"} size={18} color={colors.accentGreen} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={[st.title, { color: colors.textDark }]} numberOfLines={1}>{value.track.title}</Text>
              <Text style={s.muted} numberOfLines={1}>{[value.track.artist, clock(value.track.durationSeconds)].filter(Boolean).join(" · ")}</Text>
            </View>
            <TouchableOpacity onPress={() => { preview.stop(); setOpen(true); }} hitSlop={8} accessibilityRole="button"><Text style={[st.link, { color: colors.accentText ?? colors.accentGreen }]}>Change</Text></TouchableOpacity>
          </View>

          <Text style={s.label}>Song starts at {clock(value.startSeconds)}</Text>
          <View style={st.row}>
            {[-15, -5].map((d) => <Step key={d} label={`${d}s`} onPress={() => step(d)} />)}
            <View style={[st.bar, { backgroundColor: colors.borderBeige }]}>
              <View style={[st.barFill, { backgroundColor: colors.accentGreen, width: `${dur ? Math.min(100, (value.startSeconds / dur) * 100) : 0}%` }]} />
            </View>
            {[5, 15].map((d) => <Step key={d} label={`+${d}s`} onPress={() => step(d)} />)}
          </View>
          <Text style={s.help}>{forPhotos ? "One minute of the song plays from this point. Press play to hear it." : "Your Reel begins with the song from this point. Press play to hear it."}</Text>

          <Text style={s.label}>Music volume</Text>
          <Levels value={value.musicVolume} onChange={(v) => set({ musicVolume: v })} skipOff />
          {forPhotos ? null : <><Text style={s.label}>Your video's own sound</Text>
          <Levels value={value.originalVolume} onChange={(v) => set({ originalVolume: v })} /></>}

          <TouchableOpacity onPress={() => { preview.stop(); onChange(null); }} style={st.row} accessibilityRole="button">
            <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
            <Text style={s.muted}>Remove music</Text>
          </TouchableOpacity>
          <Text style={s.help}>{forPhotos ? "The song is added when you publish (it can take a minute). A draft keeps your choice." : "The song is added to your video when you publish (it can take a minute). A draft keeps your choice."}</Text>
        </>
      )}

      <PickerModal
        visible={open}
        status={status}
        onClose={() => setOpen(false)}
        onUse={(t) => { setOpen(false); onChange({ track: t, startSeconds: 0, musicVolume: value?.musicVolume ?? 0.8, originalVolume: value?.originalVolume ?? 0 /* video sound muted by default (owner 2026-12-14) */ }); }}
      />
    </View>
  );
}

function Step({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useMissionStyles();
  return (
    <TouchableOpacity onPress={onPress} style={[st.step, { borderColor: colors.borderBeige, backgroundColor: colors.card }]} accessibilityRole="button" accessibilityLabel={`Move the start ${label}`}>
      <Text style={[st.stepText, { color: colors.textDark }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Levels({ value, onChange, skipOff }: { value: number; onChange: (v: number) => void; skipOff?: boolean }) {
  const { colors, s } = useMissionStyles();
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  return (
    <View style={[s.chips, { marginTop: -2 }]} accessibilityRole="radiogroup">
      {LEVELS.filter((l) => !(skipOff && l.v === 0)).map((l) => {
        const on = near(l.v, value);
        return (
          <TouchableOpacity key={l.label} onPress={() => onChange(l.v)} style={[s.chip, on && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
            <Text style={[s.chipText, on && s.chipTextOn]}>{l.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function PickerModal({ visible, status, onClose, onUse }: { visible: boolean; status: MusicStatus; onClose: () => void; onUse: (t: MusicTrack) => void }) {
  const { colors, s } = useMissionStyles();
  const insets = useSafeAreaInsets();
  const preview = usePreview();
  const [collection, setCollection] = useState(status.collections[0]?.key ?? "gospel");
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState({ collection: status.collections[0]?.key ?? "gospel", q: "" });
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const doRemove = async (t: MusicTrack) => {
    try { await removeSong(t.id); setTracks((list) => list.filter((x) => x.id !== t.id)); setConfirmRemove(null); }
    catch (e: any) { setError(e?.message || "Could not remove the song."); }
  };

  const load = useCallback(async (col: string, text: string, pg: number) => {
    setLoading(true); setError(null);
    try {
      const r = await searchMusic(col, text, pg);
      setTracks((prev) => (pg > 1 ? [...prev, ...r.tracks.filter((t) => !prev.some((x) => x.id === t.id))] : r.tracks));
      setTotal(r.total); setPage(pg); setAsked({ collection: col, q: text });
    } catch (e: any) {
      setError(e?.message || "Music couldn't load right now.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { if (visible && !tracks.length && !loading) void load(collection, "", 1); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const stopPreview = preview.stop;
  useEffect(() => { if (!visible) stopPreview(); }, [visible, stopPreview]);

  const pickCollection = (k: string) => { setCollection(k); preview.stop(); void load(k, q, 1); };
  const submit = () => { preview.stop(); void load(collection, q, 1); };
  const more = total != null && tracks.length < total && tracks.length >= 25 * page;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={onClose} accessibilityLabel="Close music" />
      <View style={[st.sheet, { backgroundColor: colors.card, borderColor: colors.borderBeige, paddingBottom: insets.bottom + 10 }]}>
        <View style={st.sheetHead}>
          <Text style={[st.sheetTitle, { color: colors.textDark }]}>Gospel music</Text>
          <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={22} color={colors.textDark} /></TouchableOpacity>
        </View>
        <View style={[st.search, { borderColor: colors.borderBeige, backgroundColor: colors.lightCream }]}>
          <Ionicons name="search" size={16} color={colors.textMuted} />
          <TextInput value={q} onChangeText={setQ} onSubmitEditing={submit} returnKeyType="search" placeholder="Search songs or artists" placeholderTextColor={colors.textMuted} style={[st.searchInput, { color: colors.textDark }]} accessibilityLabel="Search songs or artists" />
          {q ? <TouchableOpacity onPress={() => { setQ(""); void load(collection, "", 1); }} hitSlop={8} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={18} color={colors.textMuted} /></TouchableOpacity> : null}
          <TouchableOpacity onPress={submit} style={[st.goBtn, { backgroundColor: colors.accentGreen }]} accessibilityRole="button" accessibilityLabel="Search"><Text style={st.goText}>Search</Text></TouchableOpacity>
        </View>
        <FlatList
          horizontal
          data={status.collections}
          keyExtractor={(c) => c.key}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 10, alignItems: "center" }}
          style={{ flexGrow: 0, flexShrink: 0, minHeight: 50 }}
          renderItem={({ item }) => {
            const on = item.key === collection;
            return (
              <TouchableOpacity onPress={() => pickCollection(item.key)} style={[s.chip, on && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={item.about}>
                <Text style={[s.chipText, on && s.chipTextOn]}>{item.label}</Text>
              </TouchableOpacity>
            );
          }}
        />
        {error ? <Text style={[s.muted, { paddingHorizontal: 18, paddingBottom: 8 }]}>{error}</Text> : null}
        <FlatList
          data={tracks}
          keyExtractor={(t) => t.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={loading ? <ActivityIndicator color={colors.accentGreen} style={{ marginTop: 30 }} /> : <Text style={[s.muted, { padding: 18 }]}>{asked.q ? `No songs found for “${asked.q}” here. Try another collection or word.` : "No songs here yet."}</Text>}
          ListFooterComponent={tracks.length ? (
            <View style={{ padding: 14, gap: 10, alignItems: "center" }}>
              {loading ? <ActivityIndicator color={colors.accentGreen} /> : more ? (
                <TouchableOpacity onPress={() => void load(asked.collection, asked.q, page + 1)} accessibilityRole="button"><Text style={[st.link, { color: colors.accentText ?? colors.accentGreen }]}>Show more songs</Text></TouchableOpacity>
              ) : null}
              <Text style={[s.help, { textAlign: "center" }]}>Licensed music from The Rights Foundry. Songs play only when you tap them.</Text>
            </View>
          ) : null}
          renderItem={({ item }) => {
            const on = preview.playing === item.id;
            return (
              <View style={[st.track, on && { backgroundColor: withAlpha(colors.accentGreen, 0.08) }]}>
                <TouchableOpacity onPress={() => (on ? preview.stop() : preview.play(item))} style={[st.playBtn, { backgroundColor: withAlpha(colors.accentGreen, 0.12) }]} accessibilityRole="button" accessibilityLabel={on ? `Stop ${item.title}` : `Play ${item.title}`}>
                  <Ionicons name={on ? "pause" : "play"} size={18} color={colors.accentGreen} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={[st.title, { color: colors.textDark }]} numberOfLines={1}>{item.title}</Text>
                  <Text style={s.muted} numberOfLines={1}>{[item.artist, clock(item.durationSeconds), item.vocals === "instrumental" ? "Instrumental" : null].filter(Boolean).join(" · ")}</Text>
                </View>
                {status.canRemoveSongs ? (
                  confirmRemove === item.id ? (
                    <TouchableOpacity onPress={() => void doRemove(item)} style={[st.useBtn, { borderColor: colors.textMuted }]} accessibilityRole="button" accessibilityLabel={`Confirm: remove ${item.title} for everyone`}>
                      <Text style={[st.useText, { color: colors.textMuted }]}>Remove?</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity onPress={() => setConfirmRemove(item.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Admin: remove ${item.title} from P2P music`}>
                      <Ionicons name="eye-off-outline" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  )
                ) : null}
                <TouchableOpacity onPress={() => { preview.stop(); onUse(item); }} style={[st.useBtn, { borderColor: colors.accentGreen }]} accessibilityRole="button" accessibilityLabel={`Use ${item.title}`}>
                  <Text style={[st.useText, { color: colors.accentText ?? colors.accentGreen }]}>Use</Text>
                </TouchableOpacity>
              </View>
            );
          }}
        />
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  addBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 46, borderRadius: 12, borderWidth: 1 },
  addText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  playBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  link: { fontSize: 14, fontFamily: "Inter_700Bold" },
  step: { minWidth: 44, minHeight: 36, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  stepText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  bar: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  barFill: { height: 6 },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, height: "85%", borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, paddingTop: 14 },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingBottom: 10 },
  sheetTitle: { fontSize: 17, fontFamily: "Inter_700Bold" },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 10, paddingLeft: 12, paddingRight: 4, borderRadius: 12, borderWidth: 1, minHeight: 44 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular", paddingVertical: 8 },
  goBtn: { paddingHorizontal: 12, minHeight: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  goText: { color: "#fff", fontSize: 13, fontFamily: "Inter_700Bold" },
  track: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 62 },
  useBtn: { paddingHorizontal: 14, minHeight: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  useText: { fontSize: 13.5, fontFamily: "Inter_700Bold" },
});
