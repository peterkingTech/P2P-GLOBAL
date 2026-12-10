// THE 15 P2P GLOBAL THEMES (owner brief 2026-12-10 "Complete 15-Theme System"). One source of truth: each theme is a
// small palette (the brief's values) and buildThemeColors() turns it into the COMPLETE colour set every screen uses —
// the semantic tokens (background … overlay) plus the older field names (lightCream, card, primaryGreen …) that
// existing screens still read. completeColors() (constants/themeTokens.ts) then checks readability: any text colour
// that falls short of WCAG AA on that theme's own surfaces is nudged (same hue) until it reads.
//
// Buttons: the brief's accent is the theme's colour. Main buttons use it as a FILL with white text, deepened only as
// far as needed for white text to stay readable (4.5:1) — so the same button colour works on every screen, including
// older screens that draw white text on the primary colour. Text, icons, links and the active tab use the accent
// itself (readable on the theme's surfaces).
import type { AppColors } from "./themes";
import { darken, lighten } from "../lib/colorUtils";

export interface ThemePalette {
  isDark: boolean;
  background: string;
  backgroundSecondary: string;
  surface: string;
  surfaceElevated: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  accent: string;
  accentPressed?: string;
}

export interface ThemeDefinition {
  id: string;
  name: string;
  description: string;
  /** Neutral surfaces (black / white / grey): feature icons get their own colours (lib/iconColors). */
  neutral?: boolean;
  palette: ThemePalette;
}

// IDs are prefixed "theme-" so they never collide with the earlier App Styles (e.g. "ocean", "forest", "sunset"),
// which stay available for the people who saved them.
export const THEME_CATALOG: ThemeDefinition[] = [
  { id: "theme-midnight", name: "Midnight", description: "Premium dark, modern and elegant.", neutral: true,
    palette: { isDark: true, background: "#101010", backgroundSecondary: "#171717", surface: "#202020", surfaceElevated: "#292929", textPrimary: "#FFFFFF", textSecondary: "#C4C4C4", textMuted: "#A0A0A0", border: "#383838", accent: "#168BEB", accentPressed: "#0876CC" } },
  { id: "theme-ivory", name: "Ivory", description: "Warm, elegant and comfortable.",
    palette: { isDark: false, background: "#F7F4ED", backgroundSecondary: "#F0ECE3", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#292820", textSecondary: "#625F55", textMuted: "#6F6B5F", border: "#E5DFD3", accent: "#9B7848" } },
  { id: "theme-ocean", name: "Ocean", description: "Deep blue, confident and modern.",
    palette: { isDark: true, background: "#071B2B", backgroundSecondary: "#0B263B", surface: "#10344D", surfaceElevated: "#16415E", textPrimary: "#FFFFFF", textSecondary: "#C6D9E7", textMuted: "#A3BED1", border: "#28516B", accent: "#36A9F5" } },
  { id: "theme-forest", name: "Forest", description: "Natural, peaceful and refreshing.",
    palette: { isDark: true, background: "#101E18", backgroundSecondary: "#172820", surface: "#20372B", surfaceElevated: "#2A4434", textPrimary: "#F7FFF8", textSecondary: "#CBDCCF", textMuted: "#A9C0AE", border: "#3B5543", accent: "#78C99A" } },
  { id: "theme-royal", name: "Royal", description: "Rich, sophisticated and elegant.",
    palette: { isDark: true, background: "#21131C", backgroundSecondary: "#2C1926", surface: "#39212F", surfaceElevated: "#472A3B", textPrimary: "#FFF8FC", textSecondary: "#E0C8D6", textMuted: "#C7AEBD", border: "#5B3B50", accent: "#D68BB3" } },
  { id: "theme-earth", name: "Earth", description: "Warm, welcoming and grounded.",
    palette: { isDark: true, background: "#211B17", backgroundSecondary: "#2D241F", surface: "#3A2D25", surfaceElevated: "#48372D", textPrimary: "#FFF9F2", textSecondary: "#E1D1C2", textMuted: "#C4B1A2", border: "#5C493B", accent: "#D99A6B" } },
  { id: "theme-lavender", name: "Lavender", description: "Gentle, modern and calming.",
    palette: { isDark: false, background: "#F5F1FA", backgroundSecondary: "#ECE5F5", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#30263C", textSecondary: "#685B76", textMuted: "#75697F", border: "#DDD3EA", accent: "#8060B5" } },
  { id: "theme-pure", name: "Pure", description: "Minimal, clean and simple.", neutral: true,
    palette: { isDark: false, background: "#FFFFFF", backgroundSecondary: "#F7F7F7", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#171717", textSecondary: "#555555", textMuted: "#6B6B6B", border: "#E5E5E5", accent: "#168BEB" } },
  { id: "theme-gold", name: "Gold", description: "Premium, distinctive and luxurious.",
    palette: { isDark: true, background: "#11100D", backgroundSecondary: "#1B1914", surface: "#252219", surfaceElevated: "#302B20", textPrimary: "#FFFDF5", textSecondary: "#D6CEBA", textMuted: "#AAA18D", border: "#48402D", accent: "#D7B56D" } },
  { id: "theme-sky", name: "Sky", description: "Bright, fresh and welcoming.",
    palette: { isDark: false, background: "#EFF7FC", backgroundSecondary: "#E3F0F9", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#173248", textSecondary: "#496579", textMuted: "#5F7687", border: "#D2E3EF", accent: "#258DD1" } },
  { id: "theme-teal", name: "Teal", description: "Vibrant, refreshing and modern.",
    palette: { isDark: true, background: "#102321", backgroundSecondary: "#17302D", surface: "#1F3C38", surfaceElevated: "#294A45", textPrimary: "#F4FFFD", textSecondary: "#C6E1DC", textMuted: "#A6C8C1", border: "#3A5D57", accent: "#48C6B0" } },
  { id: "theme-rose", name: "Rose", description: "Soft, graceful and elegant.",
    palette: { isDark: false, background: "#FCF3F4", backgroundSecondary: "#F7E8EA", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#39252B", textSecondary: "#745B63", textMuted: "#7F6870", border: "#EBD5DA", accent: "#C66C86" } },
  { id: "theme-graphite", name: "Graphite", description: "Professional, restrained and sophisticated.", neutral: true,
    palette: { isDark: true, background: "#181A1D", backgroundSecondary: "#202327", surface: "#292D32", surfaceElevated: "#343940", textPrimary: "#F8F9FA", textSecondary: "#C4C9CE", textMuted: "#A6ADB4", border: "#424850", accent: "#AEBAC7" } },
  { id: "theme-sunset", name: "Sunset", description: "Warm, energetic and expressive.",
    palette: { isDark: false, background: "#FFF5EF", backgroundSecondary: "#FCE9DD", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#422A23", textSecondary: "#775348", textMuted: "#856358", border: "#F0D5C7", accent: "#D96B43" } },
  { id: "theme-indigo", name: "Indigo", description: "Creative, deep and distinctive.",
    palette: { isDark: true, background: "#17152B", backgroundSecondary: "#201D3A", surface: "#2A2650", surfaceElevated: "#353060", textPrimary: "#F9F7FF", textSecondary: "#D2CEED", textMuted: "#B0AAD6", border: "#49436F", accent: "#A89AFB" } },
];

export const DEFAULT_THEME_ID = "theme-midnight";

// ── colour maths (local so this file has no dependency loop with themeTokens) ──────────────────────────────────────
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a: string, b: string, t: number) => {
  const p = (h: string) => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
};
/** The accent as a button fill that carries WHITE text at 4.5:1 (deepened only as far as needed). */
function whiteTextFill(accent: string): string {
  let x = accent;
  for (let i = 0; i < 40 && ratio("#FFFFFF", x) < 4.5; i++) x = darken(x, 0.05);
  return x;
}
/** Same hue, nudged until it reads at `need` against every surface given. */
function readable(fg: string, surfaces: string[], dark: boolean, need = 4.5): string {
  let x = fg;
  for (let i = 0; i < 40 && !surfaces.every((s) => ratio(x, s) >= need); i++) x = dark ? lighten(x, 0.05) : darken(x, 0.05);
  return x;
}

export function buildThemeColors(t: ThemeDefinition): AppColors {
  const p = t.palette;
  const dark = p.isDark;
  const surfaces = [p.background, p.backgroundSecondary, p.surface, p.surfaceElevated];
  const fill = whiteTextFill(p.accentPressed && ratio("#FFFFFF", p.accent) < 4.5 && ratio("#FFFFFF", p.accentPressed) >= 4.5 ? p.accentPressed : p.accent);
  const accentSurface = mix(p.background, p.accent, dark ? 0.16 : 0.1);
  // Text also sits on tinted chips, selected rows and pressed states: check against those tints too (a little
  // darker / lighter than the plain surfaces), so secondary, muted and accent text keep 4.5:1 everywhere.
  const cardTone = dark ? p.surfaceElevated : p.backgroundSecondary;
  const tints = [accentSurface, mix(cardTone, p.textPrimary, 0.08), mix(cardTone, p.accent, 0.18), mix(p.surface, p.accent, dark ? 0.2 : 0.1)];
  const accentText = readable(p.accent, [...surfaces, ...tints], dark);
  const textSecondary = readable(p.textSecondary, [...surfaces, ...tints], dark);
  const textMuted = readable(p.textMuted, [...surfaces, ...tints], dark);
  const surfaceSelected = mix(p.surface, p.accent, dark ? 0.2 : 0.1);
  const cardBeige = dark ? p.surfaceElevated : p.backgroundSecondary;
  const navBg = dark ? p.backgroundSecondary : p.surface;
  const warning = dark ? "#E5AD45" : "#8A5A00";
  const success = dark ? "#36B879" : "#16794A";
  const error = dark ? "#E45B5B" : "#B42318";
  const textDisabled = mix(p.textMuted, p.background, 0.35); // disabled: distinguishable, intentionally quieter
  return {
    // Older field names — what most screens still read.
    lightCream: p.background,
    card: p.surface,
    cream: p.surface,
    cardBeige,
    warmBeige: surfaceSelected,
    borderBeige: p.border,
    textDark: p.textPrimary,
    textMid: textSecondary,
    textMuted,
    textMutedLight: textDisabled,
    primaryGreen: fill,
    accentGreen: fill,
    lightGreen: dark ? accentText : mix(p.accent, "#FFFFFF", 0.6),
    amber: warning,
    brightYellow: dark ? "#F2C14E" : "#B7791F",
    navBg,
    navBorder: p.border,
    darkBg: dark ? p.background : mix(p.textPrimary, p.accent, 0.25),
    progressFill: dark ? accentText : fill,
    progressTrack: p.border,
    // Prayer (completeColors re-derives these from the theme too).
    upperRoomBg: p.background, upperRoomCard: p.surface, upperRoomBorder: p.border, upperRoomAmber: accentText,
    upperRoomAmberLight: accentText, upperRoomCream: p.textPrimary, upperRoomMuted: textMuted,
    radius: 16,
    monochrome: t.neutral ? true : undefined,
    accentButtons: t.neutral ? true : undefined,
    // Semantic tokens (brief Part 6).
    background: p.background,
    backgroundSecondary: p.backgroundSecondary,
    surface: p.surface,
    surfaceElevated: p.surfaceElevated,
    surfaceSelected,
    textPrimary: p.textPrimary,
    textSecondary,
    textDisabled,
    border: p.border,
    divider: mix(p.border, p.background, 0.35),
    accent: p.accent,
    primaryText: accentText,
    accentText,
    accentPressed: darken(fill, 0.12),
    accentSurface,
    inputBackground: dark ? p.backgroundSecondary : p.surface,
    inputBorder: dark ? mix(p.border, p.textPrimary, 0.12) : mix(p.border, p.textPrimary, 0.15),
    inputPlaceholder: textMuted,
    buttonPrimaryBackground: fill,
    buttonPrimaryText: "#FFFFFF",
    buttonSecondaryBackground: cardBeige,
    buttonSecondaryText: p.textPrimary,
    navigationBackground: navBg,
    // Tab labels are small text: 4.5:1 for the active and inactive colours alike.
    navigationActive: readable(p.accent, [navBg], dark, 4.5),
    navigationInactive: readable(p.textMuted, [navBg], dark, 4.5),
    success,
    warning,
    error,
    overlay: dark ? "rgba(0,0,0,0.7)" : "rgba(20,20,20,0.5)",
  };
}
