// ONE complete colour system for every theme (owner brief 2026-12-09 "when a user selects a theme, the ENTIRE
// application must change"). Every App Style — the 4 Originals and the 15 paired styles, in light and dark — passes
// through completeColors(), so each has every semantic token, derived from its OWN colours unless it sets a value
// explicitly (Original Dark sets the brief's palette). Nothing falls back to another theme's colours.
//
// The Prayer area ("Upper Room") follows the selected theme too (owner 2026-12-09: "the prayer tab colours have been
// so constant, it should fit every current theme"): its surfaces, text and gold come from the theme itself.
import type { AppColors } from "./themes";
import { darken, hexToRgb, lighten } from "../lib/colorUtils";

const hex6 = (c: string) => /^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : null;
export function luminanceOf(c: string): number {
  const h = hex6(c); if (!h) return 0;
  const v = hexToRgb(h).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
export const contrastRatio = (a: string, b: string) => { const x = luminanceOf(a), y = luminanceOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** White or near-black — whichever reads better on this fill. */
export const readableTextOn = (fill: string) => (contrastRatio("#FFFFFF", fill) >= contrastRatio("#121212", fill) ? "#FFFFFF" : "#121212");
export const isDarkColor = (c: string) => luminanceOf(c) < 0.18;

/**
 * The same colour, moved toward black (on light surfaces) or white (on dark ones) in small steps until it reaches
 * the needed contrast against EVERY given surface — same hue, just readable. Unchanged when already readable.
 */
export function ensureContrast(fg: string, surfaces: string[], need: number): string {
  let x = hex6(fg); if (!x) return fg;
  const darkBg = isDarkColor(surfaces[0]);
  const ok = (h: string) => surfaces.every((s) => !hex6(s) || contrastRatio(h, s) >= need);
  for (let i = 0; i < 30 && !ok(x); i++) x = darkBg ? lighten(x, 0.06) : darken(x, 0.06);
  return x === hex6(fg) ? fg : x;
}

export function completeColors(raw: AppColors): AppColors {
  const bg = raw.background ?? raw.lightCream;
  const dark = isDarkColor(bg);
  // Readability first (brief §4): text and accent colours that are too faint for THIS theme's own surfaces are
  // nudged until they read (same hue). Surfaces keep the theme's identity.
  const surfaces = [bg, raw.surface ?? raw.card, raw.cardBeige];
  const c: AppColors = {
    ...raw,
    textMid: ensureContrast(raw.textMid, surfaces, 4.5),
    textMuted: ensureContrast(raw.textMuted, surfaces, 4.5),
    // A theme that sets its own button colour (the 15 themes, constants/themeCatalog.ts) keeps its fills exactly:
    // they are chosen to carry white text, and text uses accentText instead.
    accentGreen: raw.buttonPrimaryBackground ? raw.accentGreen : ensureContrast(raw.accentGreen, [bg], 4.5),
    primaryGreen: raw.buttonPrimaryBackground ? raw.primaryGreen : dark ? ensureContrast(raw.primaryGreen, [bg], 3) : ensureContrast(raw.primaryGreen, [bg], 4.5),
    amber: ensureContrast(raw.amber, [bg], 4.5),
    ...(raw.accent ? { accent: ensureContrast(raw.accent, [bg], 4.5) } : {}),
  };
  const shift = (x: string, t: number) => (hex6(x) ? (dark ? lighten(hex6(x)!, t) : darken(hex6(x)!, t)) : x);
  const accent = c.accent ?? c.accentGreen;
  const primaryFill = c.buttonPrimaryBackground ?? (c.monochrome && !c.accentButtons ? c.textDark : c.primaryGreen);
  const navBg = c.navigationBackground ?? c.navBg;
  const accentSurface = c.accentSurface ?? (hex6(accent) ? `${hex6(accent)}${dark ? "29" : "1A"}` : accent);
  // The accent tint over the background, as an opaque colour (for checking text on it).
  const tintSolid = hex6(accentSurface) && accentSurface.length === 9
    ? (() => { const a = parseInt(accentSurface.slice(7, 9), 16) / 255; const f = hexToRgb(hex6(accentSurface)!), b = hexToRgb(hex6(bg) ?? "#000000");
        return `#${f.map((v, i) => Math.round(b[i] + (v - b[i]) * a).toString(16).padStart(2, "0")).join("")}`; })()
    : (hex6(accentSurface) ?? bg);
  const surfaceSelected = c.surfaceSelected ?? (contrastRatio(c.textDark, c.warmBeige) >= 4.5 ? c.warmBeige : (hex6(c.card) ? shift(hex6(c.card)!, 0.06) : c.card));
  const full: AppColors = {
    ...c,
    background: bg,
    backgroundSecondary: c.backgroundSecondary ?? shift(bg, 0.035),
    surface: c.surface ?? c.card,
    surfaceElevated: c.surfaceElevated ?? c.cardBeige,
    surfaceSelected: contrastRatio(c.textDark, surfaceSelected) >= 4.5 ? surfaceSelected : ensureContrast(surfaceSelected, [c.textDark], 4.5),
    textPrimary: c.textPrimary ?? c.textDark,
    textSecondary: c.textSecondary ?? c.textMid,
    textDisabled: c.textDisabled ?? c.textMutedLight,
    border: c.border ?? c.borderBeige,
    divider: c.divider ?? c.borderBeige,
    accent,
    primaryText: ensureContrast(c.primaryText ?? c.primaryGreen, [bg, c.surface ?? c.card, c.cardBeige], 4.5),
    accentText: ensureContrast(c.accentText ?? c.accentGreen, [bg, c.surface ?? c.card, c.cardBeige, tintSolid], 4.5),
    accentPressed: c.accentPressed ?? (hex6(accent) ? darken(hex6(accent)!, 0.15) : accent),
    accentSurface,
    inputBackground: c.inputBackground ?? c.card,
    inputBorder: c.inputBorder ?? c.borderBeige,
    inputPlaceholder: c.inputPlaceholder ?? c.textMuted,
    buttonPrimaryBackground: primaryFill,
    buttonPrimaryText: c.buttonPrimaryText ?? readableTextOn(primaryFill),
    buttonSecondaryBackground: c.buttonSecondaryBackground ?? c.cardBeige,
    buttonSecondaryText: c.buttonSecondaryText ?? c.textDark,
    navigationBackground: navBg,
    navigationActive: ensureContrast(c.navigationActive ?? (c.monochrome ? c.textDark : c.accentGreen), [navBg], 4.5),
    navigationInactive: c.navigationInactive ?? (isDarkColor(navBg) ? "#9A9A9A" : "#6E6E6E"),
    success: ensureContrast(c.success ?? "#1D9E75", [c.surface ?? c.card], 3),
    warning: c.warning ?? c.amber,
    error: c.error ?? (dark ? "#E45B5B" : "#C0392B"),
    overlay: c.overlay ?? "rgba(0,0,0,0.6)",
  };
  // Prayer follows the theme completely (owner 2026-12-10): same surfaces and text as everything else, and its
  // highlights in the theme's OWN accent (no longer gold in every theme). upperRoomOnAmber = readable text/icons on
  // a filled highlight (chips, buttons).
  full.upperRoomBg = bg;
  full.upperRoomCard = full.surface!;
  full.upperRoomBorder = full.border!;
  full.upperRoomAmber = full.accentText!;
  full.upperRoomAmberLight = shift(full.accentText!, 0.12);
  full.upperRoomOnAmber = readableTextOn(full.accentText!);
  full.upperRoomCream = full.textPrimary!;
  full.upperRoomMuted = c.textMuted;
  return full;
}

/**
 * The Home greeting card ("Good morning, … + Daily Word") in the selected theme's own colour (owner 2026-12-10:
 * "the greeting cards … should also change matching every current theme"). A deep gradient of the theme's accent —
 * a little brighter in the morning, deepest at night — always dark enough for white text (≥ 7:1), with highlights
 * in a light tint of the same colour.
 */
export type HeroDayPart = "morning" | "afternoon" | "evening";
export function heroPalette(c: AppColors, dayPart: HeroDayPart) {
  const base = hex6(c.accent ?? c.primaryGreen) ?? "#168BEB";
  const depth = dayPart === "morning" ? 0.45 : dayPart === "afternoon" ? 0.55 : 0.65;
  // Darken until white text stays comfortably readable on it.
  const deep = (x: string) => { let y = x; for (let i = 0; i < 30 && contrastRatio("#FFFFFF", y) < 7; i++) y = darken(y, 0.08); return y; };
  const gradient: [string, string, string] = [deep(darken(base, depth)), deep(darken(base, depth + 0.2)), deep(darken(base, depth + 0.32))];
  const highlight = ensureContrast(lighten(base, 0.35), [gradient[0], gradient[1]], 4.5);
  return { gradient, highlight, onHighlight: readableTextOn(highlight), highlightFaint: `${highlight}99` };
}
