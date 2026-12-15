import React, { forwardRef } from "react";
import { View, Text, Image } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SCRIPTURE_FONT } from "@/lib/bibleReaderApi";

// The Scripture image (owner brief 2026-12-15). Everything is drawn from real elements — the verse text exactly as
// the translation gives it, the reference, the translation's own attribution and the OFFICIAL logo file
// (assets/images/logo.png, never redrawn, recoloured or stretched) — so the export is exact. Every size is a
// fraction of the card width, so the preview and the full-resolution export are the same design.

export type FormatKey = "story" | "square" | "portrait" | "landscape";
export const FORMATS: Record<FormatKey, { label: string; ratio: string; w: number; h: number }> = {
  story: { label: "Story", ratio: "9:16", w: 1080, h: 1920 },
  square: { label: "Square", ratio: "1:1", w: 1080, h: 1080 },
  portrait: { label: "Portrait", ratio: "4:5", w: 1080, h: 1350 },
  landscape: { label: "Landscape", ratio: "16:9", w: 1920, h: 1080 },
};

export type TemplateKey = "midnight" | "dawn" | "paper" | "editorial" | "forest" | "ocean" | "dusk" | "sky" | "dramatic";
export interface Template {
  key: TemplateKey; label: string; colors: [string, string, ...string[]]; start?: { x: number; y: number }; end?: { x: number; y: number };
  text: string; muted: string; accent: string; light: boolean; quoteMark?: boolean; rule?: boolean; refUpper?: boolean; defaultAlign: "center" | "left";
}
export const TEMPLATES: Template[] = [
  { key: "midnight", label: "P2P Blue", colors: ["#0A1A38", "#123A73", "#1F5AA6"], start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, text: "#FFFFFF", muted: "rgba(255,255,255,0.72)", accent: "#9CC3F5", light: false, rule: true, defaultAlign: "center" },
  { key: "paper", label: "Minimal", colors: ["#F8F5EF", "#EFE9DE"], text: "#1E1B16", muted: "rgba(30,27,22,0.62)", accent: "#8A6D3B", light: true, rule: true, defaultAlign: "center" },
  { key: "editorial", label: "Editorial", colors: ["#111111", "#1C1C1C"], text: "#F5F2EA", muted: "rgba(245,242,234,0.65)", accent: "#D9B46A", light: false, quoteMark: true, refUpper: true, defaultAlign: "left" },
  { key: "dawn", label: "Peaceful", colors: ["#FFF1DC", "#FBD3B5", "#F3B3A0"], start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, text: "#3A2418", muted: "rgba(58,36,24,0.66)", accent: "#A0533A", light: true, defaultAlign: "center" },
  { key: "forest", label: "Nature", colors: ["#0E2F24", "#1F5A43", "#3C7A5A"], start: { x: 0, y: 1 }, end: { x: 1, y: 0 }, text: "#F4F8F2", muted: "rgba(244,248,242,0.7)", accent: "#B9DBA8", light: false, defaultAlign: "center" },
  { key: "ocean", label: "Atmospheric", colors: ["#072A40", "#0E5277", "#3D8DB5"], start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, text: "#FFFFFF", muted: "rgba(255,255,255,0.74)", accent: "#BFE3F5", light: false, defaultAlign: "center" },
  { key: "dusk", label: "Cinematic", colors: ["#1C1236", "#4A2A5E", "#B0546F"], start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, text: "#FFF7F2", muted: "rgba(255,247,242,0.72)", accent: "#F3C2A6", light: false, quoteMark: true, defaultAlign: "center" },
  { key: "sky", label: "Light", colors: ["#EEF5FC", "#CFE1F4"], start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, text: "#10263F", muted: "rgba(16,38,63,0.64)", accent: "#2F6DB5", light: true, rule: true, defaultAlign: "center" },
  { key: "dramatic", label: "Dramatic", colors: ["#000000", "#1A1A1A", "#2B2418"], start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 }, text: "#F2D98F", muted: "rgba(242,217,143,0.7)", accent: "#F2D98F", light: false, refUpper: true, defaultAlign: "center" },
];
export const templateBy = (k: TemplateKey) => TEMPLATES.find((t) => t.key === k) ?? TEMPLATES[0];

export type LogoPos = "left" | "center" | "right";
export interface VerseImageProps {
  width: number; format: FormatKey; template: TemplateKey; align: "center" | "left"; textScale: number; logoPos: LogoPos;
  text: string; reference: string; translation: string; attribution: string | null;
  /** Photo background (a P2P picture or the person's own photo, which stays on the phone) and how much it is darkened. */
  photo?: string | null; shade?: number;
  /** Where the person dragged the text, as fractions of the card's width / height (so preview and export match). */
  offset?: { x: number; y: number };
}
// Text on photos: always light on a darkened picture, so any photo stays readable.
const PHOTO_STYLE = { text: "#FFFFFF", muted: "rgba(255,255,255,0.78)", accent: "#FFFFFF", light: false };

const LOGO = require("@/assets/images/logo.png");
const LOGO_RATIO = 1536 / 1024; // the file's own proportions — never stretched

/** Layout numbers, also used by the screen to warn before a passage is too long for a format. */
export function verseLayout(p: Pick<VerseImageProps, "width" | "format" | "textScale" | "text" | "attribution">) {
  const f = FORMATS[p.format];
  const w = p.width, h = (w * f.h) / f.w, u = w / 100;
  const landscape = p.format === "landscape";
  const padX = landscape ? 7 * u : 9 * u;
  const padTop = p.format === "story" ? 22 * u : landscape ? 5 * u : 10 * u;   // Story: clear of the platform's top bar
  // The logo is a footnote: near the bottom, lifted a little off the edge (owner 2026-12-15). Story keeps clear of
  // the reply bar Instagram/WhatsApp draw over the bottom of a story.
  const padBottom = p.format === "story" ? 13 * u : landscape ? 3.6 * u : 5.5 * u;
  const footer = (landscape ? 4 : 5.6) * u;
  const refBlock = (landscape ? 4.4 : 6) * u + (p.attribution ? (landscape ? 3.4 : 4.6) * u : 0);
  const textW = w - padX * 2;
  const textH = h - padTop - padBottom - footer - refBlock - 6 * u;
  const chars = Math.max(1, p.text.length);
  // Area-based fit: characters × average glyph width × line height must fill the available box.
  const ideal = Math.sqrt((textH * textW) / (chars * 0.52 * 1.42 * 1.08));
  const max = (landscape ? 5.2 : 8) * u, min = (landscape ? 1.9 : 3.1) * u;
  const size = Math.min(max, ideal) * p.textScale;
  return { w, h, u, padX, padTop, padBottom, footer, size: Math.max(min * 0.92, size), overflows: size > ideal * 1.03, fits: ideal * p.textScale >= min, tooLong: ideal < min };
}

const VerseImageCard = forwardRef<View, VerseImageProps>(function VerseImageCard(p, ref) {
  const base = templateBy(p.template);
  const t = p.photo ? { ...base, ...PHOTO_STYLE } : base;
  const L = verseLayout(p);
  const { w, h, u } = L;
  const landscape = p.format === "landscape";
  const logoH = (landscape ? 4.4 : 6) * u; // emblem only (owner 2026-12-15: no "P2P Global" text)
  const footerJustify = p.logoPos === "left" ? "flex-start" : p.logoPos === "right" ? "flex-end" : "center";
  const textAlign = p.align;
  return (
    <View ref={ref} collapsable={false} style={{ width: w, height: h, overflow: "hidden", backgroundColor: t.colors[0] }}>
      {p.photo ? (
        <>
          <Image source={{ uri: p.photo }} style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} resizeMode="cover" />
          <LinearGradient colors={[`rgba(0,0,0,${(p.shade ?? 0.45) * 0.7})`, `rgba(0,0,0,${p.shade ?? 0.45})`, `rgba(0,0,0,${Math.min(0.85, (p.shade ?? 0.45) + 0.2)})`]}
            start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} />
        </>
      ) : <LinearGradient colors={t.colors} start={t.start ?? { x: 0, y: 0 }} end={t.end ?? { x: 1, y: 1 }} style={{ position: "absolute", left: 0, top: 0, width: w, height: h }} />}
      <View style={{ flex: 1, paddingHorizontal: L.padX, paddingTop: L.padTop, paddingBottom: L.padBottom }}>
        <View style={{ flex: 1, justifyContent: "center", alignItems: textAlign === "center" ? "center" : "flex-start",
          transform: [{ translateX: (p.offset?.x ?? 0) * w }, { translateY: (p.offset?.y ?? 0) * h }] }}>
          {t.quoteMark ? <Text style={{ fontFamily: SCRIPTURE_FONT, fontSize: 14 * u, lineHeight: 12 * u, color: t.accent, opacity: 0.85, marginBottom: 1 * u }}>“</Text> : null}
          {t.rule && !t.quoteMark ? <View style={{ width: 10 * u, height: Math.max(1, 0.35 * u), backgroundColor: t.accent, opacity: 0.8, marginBottom: 4 * u }} /> : null}
          <Text style={{ fontFamily: SCRIPTURE_FONT, fontSize: L.size, lineHeight: L.size * 1.42, color: t.text, textAlign }}>{p.text}</Text>
          <Text style={{ marginTop: 4 * u, fontFamily: "Inter_700Bold", fontSize: (landscape ? 2.4 : 3.4) * u, letterSpacing: t.refUpper ? 0.25 * u : 0, color: t.accent, textAlign }}>
            {t.refUpper ? p.reference.toUpperCase() : p.reference} · {p.translation}
          </Text>
          {p.attribution ? (
            <Text numberOfLines={2} style={{ marginTop: 1.4 * u, fontFamily: "Inter_400Regular", fontSize: (landscape ? 1.3 : 1.9) * u, lineHeight: (landscape ? 1.8 : 2.6) * u, color: t.muted, textAlign }}>{p.attribution}</Text>
          ) : null}
        </View>
        {/* The signature: the official emblem alone (owner 2026-12-15). On light templates the emblem sits on a small dark plate
            so the silver logo stays visible — the logo itself is never altered. */}
        <View style={{ alignItems: footerJustify, marginTop: 4 * u }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 1.6 * u }}>
            <View style={t.light ? { backgroundColor: "#0F2346", borderRadius: 1.4 * u, paddingHorizontal: 1 * u, paddingVertical: 0.6 * u } : null}>
              <Image source={LOGO} style={{ height: logoH, width: logoH * LOGO_RATIO }} resizeMode="contain" accessibilityIgnoresInvertColors />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
});
export default VerseImageCard;
