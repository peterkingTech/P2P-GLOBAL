import React, { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder } from "react-native";
import { Share, View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Platform, PixelRatio, useWindowDimensions, StyleSheet, Image, FlatList, TextInput } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { VERSE_BACKGROUNDS, loadVerseBackgrounds, type VerseBackground } from "@/lib/verseBackgrounds";
import { Stack, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import * as Clipboard from "expo-clipboard";
import { useTheme } from "@/contexts/ThemeContext";
import { withAlpha } from "@/lib/colorUtils";
import { bookByCode, formatRef, getChapter, getTranslations, type BibleTranslation } from "@/lib/bibleReaderApi";
import { biblePassageId, smartLink } from "@/lib/smartLinks";
import VerseImageCard, { FORMATS, TEMPLATES, verseLayout, type FormatKey, type LogoPos, type TemplateKey } from "@/components/share/VerseImageCard";

// Bible Verse Image Generator (owner brief 2026-12-15). Scripture images are made ONLY from public / openly licensed
// translations (owner decision 2026-12-15: "share only public translations") — the server's textCopyAllowed flag,
// set from each translation's reviewed licence. Someone reading NIV, ESV … gets the same verses in a public
// translation of their language, clearly named. The text is the translation's own, never paraphrased; the logo is
// the official file. expo-media-library has no web build, so it's loaded on phones only (as in CompletionCard).
const MediaLibrary = Platform.OS !== "web" ? (require("expo-media-library") as typeof import("expo-media-library")) : null;

const MAX_VERSES = 12;
const MAX_CHARS = 1200;
type Params = { book?: string; chapter?: string; v?: string; ve?: string; t?: string };

export default function VerseImageScreen() {
  const p = useLocalSearchParams<Params>();
  const { colors: c } = useTheme();
  const { width: screenW } = useWindowDimensions();
  const book = bookByCode(p.book);
  const chapter = Number(p.chapter) || 1;
  const start = Math.max(1, Number(p.v) || 1);
  const end = Math.min(start + MAX_VERSES - 1, Math.max(start, Number(p.ve) || start));
  const trimmed = (Number(p.ve) || start) > end;

  const [all, setAll] = useState<BibleTranslation[] | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [passage, setPassage] = useState<{ text: string; name: string; abbr: string; attribution: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<FormatKey>("story");
  const [template, setTemplate] = useState<TemplateKey>("midnight");
  const [align, setAlign] = useState<"center" | "left">("center");
  const [textScale, setTextScale] = useState(1);
  // Move the text by dragging it; pinch with two fingers to resize it (owner 2026-12-15). Offsets are fractions of the
  // card so the exported image matches the preview exactly. Limits keep the text on the image.
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const live = useRef({ offset, textScale, w: 1, h: 1 });
  live.current.offset = offset; live.current.textScale = textScale;
  const gesture = useRef<{ start: { x: number; y: number }; scale: number; dist: number | null }>({ start: { x: 0, y: 0 }, scale: 1, dist: null });
  const clampScale = (s: number) => Math.min(1.4, Math.max(0.7, +s.toFixed(3)));
  const clampOff = (o: { x: number; y: number }) => ({ x: Math.min(0.3, Math.max(-0.3, o.x)), y: Math.min(0.3, Math.max(-0.3, o.y)) });
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { gesture.current = { start: live.current.offset, scale: live.current.textScale, dist: null }; setDragging(true); },
    onPanResponderMove: (e, g) => {
      const tt = e.nativeEvent.touches ?? [];
      if (tt.length >= 2) {
        const d = Math.hypot(tt[0].pageX - tt[1].pageX, tt[0].pageY - tt[1].pageY);
        if (!gesture.current.dist) { gesture.current.dist = d; gesture.current.scale = live.current.textScale; return; }
        setTextScale(clampScale(gesture.current.scale * (d / gesture.current.dist)));
        return;
      }
      if (gesture.current.dist) return; // finishing a pinch: don't jump
      const s = gesture.current.start;
      setOffset(clampOff({ x: s.x + g.dx / live.current.w, y: s.y + g.dy / live.current.h }));
    },
    onPanResponderRelease: () => setDragging(false),
    onPanResponderTerminate: () => setDragging(false),
  }), []);
  // The logo sits centred as a footnote; no position choice (owner 2026-12-15).
  const logoPos: LogoPos = "center";
  // Background: a design, a P2P picture, or the person's own photo (kept on the phone — never uploaded).
  const [bg, setBg] = useState<"design" | "p2p" | "mine">("design");
  const [p2pPhoto, setP2pPhoto] = useState<string>(VERSE_BACKGROUNDS[0].uri);
  const [myPhoto, setMyPhoto] = useState<string | null>(null);
  // Every P2P picture (loaded from the server; the first 52 work offline) + a search by topic.
  const [pictures, setPictures] = useState<VerseBackground[]>(VERSE_BACKGROUNDS);
  const [picQuery, setPicQuery] = useState("");
  useEffect(() => { let off = false; loadVerseBackgrounds().then((l) => { if (!off) setPictures(l); }); return () => { off = true; }; }, []);
  const shownPictures = useMemo(() => {
    const q = picQuery.trim().toLowerCase();
    return q ? pictures.filter((b) => b.label.toLowerCase().includes(q)) : pictures;
  }, [pictures, picQuery]);
  const [shade, setShade] = useState(0.45);
  const [busy, setBusy] = useState<null | "save" | "share">(null);
  const [note, setNote] = useState<string | null>(null);
  const exportRef = useRef<View>(null);

  const shareable = useMemo(() => (all ?? []).filter((t) => t.textCopyAllowed), [all]);
  const requested = useMemo(() => (all ?? []).find((t) => t.code === p.t) ?? null, [all, p.t]);
  // Same language first, then everything else that may be shared.
  const choices = useMemo(() => {
    const lang = requested?.language;
    return [...shareable].sort((a, b) => Number(b.language === lang) - Number(a.language === lang) || Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
  }, [shareable, requested]);

  useEffect(() => { getTranslations().then((r) => setAll(r.translations)).catch(() => setError("Bible translations couldn't load. Check your connection.")); }, []);
  useEffect(() => {
    if (!all || code) return;
    if (requested?.textCopyAllowed) return setCode(requested.code);
    const lang = requested?.language ?? "en";
    const pick = shareable.find((t) => t.language === lang && /BSB|WEB/i.test(t.code)) ?? shareable.find((t) => t.language === lang && t.isDefault)
      ?? shareable.find((t) => t.language === lang) ?? shareable.find((t) => /BSB/i.test(t.code)) ?? shareable[0];
    setCode(pick?.code ?? null);
    if (!pick) setError("No public translation is available for images right now.");
  }, [all, requested, shareable, code]);
  useEffect(() => {
    if (!book || !code) return;
    let gone = false;
    setPassage(null);
    getChapter(book.code, chapter, code).then((ch) => {
      if (gone) return;
      if (!ch.translation.textCopyAllowed) { setError("This translation can't be shared as an image."); return; }
      const text = ch.verses.filter((v) => (v.through ?? v.verse) >= start && v.verse <= end).map((v) => v.text.trim()).join(" ").replace(/\s+/g, " ").trim();
      const t = (all ?? []).find((x) => x.code === code);
      // Public-domain notices are left off the image (owner 2026-12-15); an attribution a licence REQUIRES (e.g. CC BY-SA) stays.
      const rawAttr = (ch.copyright || t?.attribution || "").replace(/\s+/g, " ").trim();
      const attribution = rawAttr && !/public domain/i.test(rawAttr) ? rawAttr : null;
      setPassage({ text, name: ch.translation.name, abbr: t?.abbreviation || ch.translation.code.replace(/^AO-/, "").toUpperCase(), attribution });
      setError(text ? null : "These verses aren't in this translation.");
    }).catch(() => !gone && setError("The passage couldn't load. Check your connection."));
    return () => { gone = true; };
  }, [book, chapter, start, end, code, all]);

  if (!book) return <View style={{ padding: 24 }}><Stack.Screen options={{ title: "Verse image" }} /><Text style={{ color: c.textDark }}>Choose verses in the Bible first.</Text></View>;

  const reference = formatRef(book, chapter, start, end);
  const tooLongChars = (passage?.text.length ?? 0) > MAX_CHARS;
  const card = { format, template, align, textScale, logoPos, text: passage?.text ?? "", offset, reference, translation: passage?.abbr ?? "", attribution: passage?.attribution ?? null,
    photo: bg === "p2p" ? p2pPhoto : bg === "mine" ? myPhoto : null, shade };
  const fmt = FORMATS[format];
  const previewMaxW = Math.min(screenW - 32, 520);
  const previewMaxH = 560;
  const previewW = Math.min(previewMaxW, (previewMaxH * fmt.w) / fmt.h);
  const layout = verseLayout({ ...card, width: previewW });
  live.current.w = previewW; live.current.h = (previewW * fmt.h) / fmt.w;
  const blocked = !passage || tooLongChars || layout.tooLong || layout.overflows;
  const link = smartLink("bible", biblePassageId(book.code, chapter, start, end), { translation: code });
  // What travels with the image: why to open the link, and the link that opens these verses in the app.
  const appMessage = `${reference} (${passage?.abbr ?? ""}) — read it, study it and grow with others in the P2P Global app, the free Bible discipleship network. Open these verses in the app:\n${link}`;
  const exportW = fmt.w / PixelRatio.get(); // rendered at the export's own pixel size — no upscaling

  const flash = (m: string) => { setNote(m); setTimeout(() => setNote((x) => (x === m ? null : x)), 5000); };
  const capture = async () => {
    if (Platform.OS === "web") throw new Error("Saving and sharing images works in the P2P app on your phone. Copy the link here instead.");
    if (card.photo && /^https?:/.test(card.photo)) await Image.prefetch(card.photo).catch(() => {});
    return captureRef(exportRef, { format: "png", quality: 1, result: "tmpfile", width: fmt.w, height: fmt.h });
  };
  const save = async () => {
    setBusy("save");
    try {
      const uri = await capture();
      const perm = await MediaLibrary!.requestPermissionsAsync(true);
      if (!perm.granted) throw new Error("Allow P2P to add photos so the image can be saved.");
      await MediaLibrary!.saveToLibraryAsync(uri);
      flash("Saved to your photos.");
    } catch (e: any) { flash(e?.message || "The image couldn't be saved."); } finally { setBusy(null); }
  };
  const share = async () => {
    setBusy("share");
    try {
      const uri = await capture();
      if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device.");
      if (Platform.OS === "ios") {
        // iOS sends the image and the app message together (apps that accept both keep both).
        await Share.share({ url: uri, message: appMessage });
        flash("Shared. If the app dropped the text, tap Copy link and paste it in your caption — or as a link sticker on Instagram Stories.");
      } else {
        // Android shares a picture without text, so the app message goes on the clipboard, ready to paste.
        await Clipboard.setStringAsync(appMessage);
        await Sharing.shareAsync(uri, { mimeType: "image/png", UTI: "public.png", dialogTitle: reference });
        flash("The app link is copied — paste it in your caption, or as a link sticker on Instagram Stories.");
      }
    } catch (e: any) { flash(e?.message || "The image couldn't be shared."); } finally { setBusy(null); }
  };
  const pickMine = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return flash("Allow photo access to use your own picture.");
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
      if (r.canceled || !r.assets?.[0]) return;
      setMyPhoto(r.assets[0].uri); setBg("mine");
    } catch { flash("That photo couldn't be opened."); }
  };
  const copyLink = async () => { await Clipboard.setStringAsync(appMessage); flash("Copied: a short invitation and the link that opens these verses in the P2P Global app."); };
  const anotherDesign = () => {
    const others = TEMPLATES.filter((t) => t.key !== template);
    const next = others[Math.floor(Math.random() * others.length)];
    setTemplate(next.key); setAlign(next.defaultAlign);
  };

  const chip = (on: boolean, label: string, onPress: () => void, key?: string) => (
    <TouchableOpacity key={key ?? label} onPress={onPress} style={[st.chip, { borderColor: on ? c.accentGreen : c.borderBeige, backgroundColor: on ? withAlpha(c.accentGreen, 0.12) : c.card }]}
      accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[st.chipText, { color: on ? c.textDark : c.textMid }]}>{label}</Text>
    </TouchableOpacity>
  );
  const action = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, primary = false, disabled = false) => (
    <TouchableOpacity onPress={onPress} disabled={disabled || !!busy} accessibilityRole="button" accessibilityLabel={label}
      style={[st.action, { backgroundColor: primary ? c.accentGreen : c.card, borderColor: primary ? c.accentGreen : c.borderBeige, opacity: disabled || busy ? 0.5 : 1 }]}>
      <Ionicons name={icon} size={18} color={primary ? "#FFFFFF" : c.textDark} />
      <Text style={[st.actionText, { color: primary ? "#FFFFFF" : c.textDark }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <>
      <Stack.Screen options={{ title: "Verse image" }} />
      <ScrollView scrollEnabled={!dragging} style={{ flex: 1, backgroundColor: c.lightCream }} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48, alignItems: "stretch", maxWidth: 720, width: "100%", alignSelf: "center" }}>
        {requested && !requested.textCopyAllowed && code ? (
          <Text style={[st.notice, { color: c.textDark, backgroundColor: withAlpha(c.accentGreen, 0.1) }]}>
            {requested.abbreviation || requested.name} can't be shared as an image under its licence. These are the same verses in {passage?.name ?? "a public translation"}.
          </Text>
        ) : null}
        {trimmed ? <Text style={[st.notice, { color: c.textDark, backgroundColor: withAlpha(c.amber, 0.15) }]}>An image holds up to {MAX_VERSES} verses — showing {reference}.</Text> : null}

        <View style={{ alignItems: "center" }}>
          {passage ? (
            <View {...pan.panHandlers} style={Platform.OS === "web" ? ({ cursor: dragging ? "grabbing" : "grab", touchAction: "none", userSelect: "none" } as any) : undefined}
              accessibilityHint="Drag to move the verse. Pinch with two fingers to change its size.">
              <VerseImageCard {...card} width={previewW} />
            </View>
          ) : (
            <View style={{ width: previewW, height: (previewW * fmt.h) / fmt.w, alignItems: "center", justifyContent: "center", backgroundColor: c.card, borderRadius: 8 }}>
              {error ? <Text style={{ color: c.textMid, padding: 20, textAlign: "center" }}>{error}</Text> : <ActivityIndicator color={c.accentGreen} />}
            </View>
          )}
          {passage ? <Text style={[st.help, { color: c.textMuted, marginTop: 8, textAlign: "center" }]}>{Platform.OS === "web" ? "Drag the verse to move it. Use A− / A+ to resize." : "Drag the verse to move it. Pinch with two fingers to resize."}</Text> : null}
        </View>
        {tooLongChars || layout.tooLong ? (
          <Text style={[st.notice, { color: c.textDark, backgroundColor: withAlpha(c.amber, 0.15) }]}>
            This passage is too long to stay readable in the {fmt.label.toLowerCase()} format. Try Story, or choose fewer verses in the Bible.
          </Text>
        ) : layout.overflows ? (
          <Text style={[st.notice, { color: c.textDark, backgroundColor: withAlpha(c.amber, 0.15) }]}>The text is too large to fit — pinch it smaller (or tap A−) before sharing.</Text>
        ) : !layout.fits ? <Text style={[st.help, { color: c.textMuted }]}>Text is at its smallest readable size — make it larger only with fewer verses.</Text> : null}

        <View style={st.row}>
          {action("share-outline", busy === "share" ? "Preparing…" : "Share image", share, true, blocked)}
          {action("download-outline", busy === "save" ? "Saving…" : "Save", save, false, blocked)}
          {action("link-outline", "Copy link", copyLink)}
        </View>
        {passage ? (
          <View style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, gap: 4 }}>
            <Text style={[st.help, { color: c.textMuted, fontFamily: "Inter_600SemiBold" }]}>Sent with the image</Text>
            <Text style={{ color: c.textDark, fontSize: 13.5, lineHeight: 19, fontFamily: "Inter_400Regular" }} selectable>{appMessage}</Text>
          </View>
        ) : null}
        {note ? <Text style={[st.notice, { color: c.textDark, backgroundColor: withAlpha(c.accentGreen, 0.1) }]}>{note}</Text> : null}

        <Text style={[st.label, { color: c.textDark }]}>Size</Text>
        <View style={st.row}>{(Object.keys(FORMATS) as FormatKey[]).map((k) => chip(format === k, `${FORMATS[k].label} ${FORMATS[k].ratio}`, () => setFormat(k), k))}</View>

        <Text style={[st.label, { color: c.textDark }]}>Background</Text>
        <View style={st.row}>
          {chip(bg === "design", "Designs", () => setBg("design"))}
          {chip(bg === "p2p", "P2P pictures", () => setBg("p2p"))}
          {chip(bg === "mine", myPhoto ? "My photo" : "Upload my photo", () => (myPhoto ? setBg("mine") : pickMine()))}
          {bg === "mine" && myPhoto ? chip(false, "Choose another", pickMine) : null}
        </View>
        {bg === "p2p" ? (
          <View style={{ gap: 8 }}>
            <TextInput
              value={picQuery}
              onChangeText={setPicQuery}
              placeholder={`Search ${pictures.length} P2P pictures (e.g. prayer, hope)`}
              placeholderTextColor={c.textMuted}
              accessibilityLabel="Search P2P pictures"
              style={{ borderWidth: 1, borderColor: c.borderBeige, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: c.textDark, fontFamily: "Inter_400Regular" }}
            />
            <FlatList
              horizontal
              data={shownPictures}
              keyExtractor={(b) => b.uri}
              initialNumToRender={8}
              windowSize={5}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
              ListEmptyComponent={<Text style={{ fontSize: 13, color: c.textMuted, fontFamily: "Inter_400Regular" }}>No picture matches that word.</Text>}
              renderItem={({ item: b }) => (
                <TouchableOpacity onPress={() => setP2pPhoto(b.uri)} accessibilityRole="button" accessibilityLabel={b.label} accessibilityState={{ selected: p2pPhoto === b.uri }} style={{ alignItems: "center", gap: 4, width: 72 }}>
                  <Image source={{ uri: b.uri }} style={{ width: 64, height: 64, borderRadius: 12, borderWidth: p2pPhoto === b.uri ? 3 : 1, borderColor: p2pPhoto === b.uri ? c.accentGreen : c.borderBeige }} />
                  <Text style={{ fontSize: 11, color: c.textMid, fontFamily: "Inter_500Medium" }} numberOfLines={1}>{b.label}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        ) : null}
        {bg !== "design" ? (
          <>
            <View style={st.row}>
              {chip(shade === 0.3, "Light shade", () => setShade(0.3))}
              {chip(shade === 0.45, "Medium shade", () => setShade(0.45))}
              {chip(shade === 0.6, "Strong shade", () => setShade(0.6))}
            </View>
            <Text style={[st.help, { color: c.textMuted }]}>
              {bg === "mine" ? "Your photo stays on your phone — P2P doesn't upload it. Use only photos you have the right to share. " : ""}The photo is darkened so the verse stays easy to read.
            </Text>
          </>
        ) : null}

        {bg === "design" ? <>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={[st.label, { color: c.textDark }]}>Design</Text>
          <TouchableOpacity onPress={anotherDesign} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36 }}>
            <Ionicons name="shuffle" size={16} color={c.accentGreen} /><Text style={{ color: c.accentGreen, fontFamily: "Inter_600SemiBold" }}>Another design</Text>
          </TouchableOpacity>
        </View>
        <View style={st.row}>
          {TEMPLATES.map((t) => (
            <TouchableOpacity key={t.key} onPress={() => { setTemplate(t.key); setAlign(t.defaultAlign); }} accessibilityRole="button" accessibilityLabel={t.label} accessibilityState={{ selected: template === t.key }}
              style={{ alignItems: "center", gap: 4, width: 64 }}>
              <View style={{ width: 52, height: 52, borderRadius: 12, borderWidth: template === t.key ? 3 : 1, borderColor: template === t.key ? c.accentGreen : c.borderBeige, backgroundColor: t.colors[Math.floor(t.colors.length / 2)], alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontFamily: "Georgia", fontSize: 20, color: t.text }}>Aa</Text>
              </View>
              <Text style={{ fontSize: 11, color: c.textMid, fontFamily: "Inter_500Medium" }} numberOfLines={1}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        </> : null}

        <Text style={[st.label, { color: c.textDark }]}>Text</Text>
        <View style={st.row}>
          {chip(align === "center", "Centred", () => setAlign("center"))}
          {chip(align === "left", "Left", () => setAlign("left"))}
          {chip(false, "A−", () => setTextScale((s) => clampScale(s - 0.05)))}
          {chip(false, "A+", () => setTextScale((s) => clampScale(s + 0.05)))}
          {textScale !== 1 || offset.x || offset.y ? chip(false, "Reset", () => { setTextScale(1); setOffset({ x: 0, y: 0 }); }) : null}
        </View>

        <Text style={[st.label, { color: c.textDark }]}>Translation</Text>
        <Text style={[st.help, { color: c.textMuted }]}>Only public and openly licensed translations can be shared as images.</Text>
        <View style={st.row}>
          {choices.slice(0, 30).map((t) => chip(code === t.code, t.abbreviation || t.name, () => setCode(t.code), t.code))}
        </View>
      </ScrollView>

      {/* Full-resolution copy for export, laid out off screen at the image's own pixel size. */}
      {passage ? (
        <View pointerEvents="none" style={{ position: "absolute", left: -100000, top: 0 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <VerseImageCard ref={exportRef} {...card} width={exportW} />
        </View>
      ) : null}
    </>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, justifyContent: "center" },
  chipText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  label: { fontSize: 14, fontFamily: "Inter_700Bold" },
  help: { fontSize: 12.5, lineHeight: 17, fontFamily: "Inter_400Regular" },
  notice: { fontSize: 13.5, lineHeight: 19, fontFamily: "Inter_500Medium", padding: 12, borderRadius: 12 },
  action: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1 },
  actionText: { fontSize: 14, fontFamily: "Inter_700Bold" },
});
