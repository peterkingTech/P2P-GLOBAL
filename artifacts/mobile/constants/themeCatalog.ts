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
  /** The look this theme had before it gained a second appearance — used when the person hasn't chosen one. */
  native: "light" | "dark";
  /** Every theme has a hand-designed Light AND Dark palette (owner 2026-12-11) — never one inverted from the other. */
  palettes: { light: ThemePalette; dark: ThemePalette };
  /** The native palette (kept so older code that reads `palette` sees exactly what it saw before). */
  palette: ThemePalette;
}

const def = (id: string, name: string, description: string, neutral: boolean, native: "light" | "dark", light: ThemePalette, dark: ThemePalette): ThemeDefinition =>
  ({ id, name, description, ...(neutral ? { neutral: true } : {}), native, palettes: { light, dark }, palette: native === "dark" ? dark : light });

// IDs are prefixed "theme-" so they never collide with the earlier App Styles (e.g. "ocean", "forest", "sunset"),
// which stay available for the people who saved them. Each theme: (light palette, dark palette); the third
// argument after the description says which one it always had, so nobody's current look changes until they pick.
export const THEME_CATALOG: ThemeDefinition[] = [
  // Midnight dark refined 2026-12-11 (owner: "default themes must look genuinely professional"): cool near-black layers
  // that separate clearly and quieter borders. Before: #101010 / #171717 / #202020 / #292929, border #383838,
  // text #FFFFFF / #C4C4C4 / #A0A0A0 (the 2026-12-10 brief values) — restore those five lines to go back.
  def("theme-midnight", "Midnight", "Premium, modern and elegant.", true, "dark",
    { isDark: false, background: "#F6F7F9", backgroundSecondary: "#EDEFF3", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#111318", textSecondary: "#4A5260", textMuted: "#5E6673", border: "#E2E5EA", accent: "#1677D2" },
    { isDark: true, background: "#0D0E10", backgroundSecondary: "#141518", surface: "#1B1D21", surfaceElevated: "#24272C", textPrimary: "#F5F6F8", textSecondary: "#B8BDC5", textMuted: "#969CA6", border: "#2C3036", accent: "#168BEB", accentPressed: "#0876CC" }),
  def("theme-ivory", "Ivory", "Warm, elegant and comfortable.", false, "light",
    { isDark: false, background: "#F7F4ED", backgroundSecondary: "#F0ECE3", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#292820", textSecondary: "#625F55", textMuted: "#6F6B5F", border: "#E5DFD3", accent: "#9B7848" },
    { isDark: true, background: "#1A1712", backgroundSecondary: "#221E18", surface: "#2B261F", surfaceElevated: "#353027", textPrimary: "#FAF6EE", textSecondary: "#D6CDBD", textMuted: "#B4AA98", border: "#453E33", accent: "#C9A36B" }),
  def("theme-ocean", "Ocean", "Deep blue, confident and modern.", false, "dark",
    { isDark: false, background: "#F1F7FB", backgroundSecondary: "#E4EFF6", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#0D2536", textSecondary: "#3F5B70", textMuted: "#526C80", border: "#D3E2EC", accent: "#1B7FC4" },
    { isDark: true, background: "#071B2B", backgroundSecondary: "#0B263B", surface: "#10344D", surfaceElevated: "#16415E", textPrimary: "#FFFFFF", textSecondary: "#C6D9E7", textMuted: "#A3BED1", border: "#28516B", accent: "#36A9F5" }),
  def("theme-forest", "Forest", "Natural, peaceful and refreshing.", false, "dark",
    { isDark: false, background: "#F3F7F3", backgroundSecondary: "#E7EFE8", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#142319", textSecondary: "#44584A", textMuted: "#55695B", border: "#D6E2D8", accent: "#2E7D4F" },
    { isDark: true, background: "#101E18", backgroundSecondary: "#172820", surface: "#20372B", surfaceElevated: "#2A4434", textPrimary: "#F7FFF8", textSecondary: "#CBDCCF", textMuted: "#A9C0AE", border: "#3B5543", accent: "#78C99A" }),
  def("theme-royal", "Royal", "Rich, sophisticated and elegant.", false, "dark",
    { isDark: false, background: "#FAF4F8", backgroundSecondary: "#F2E6EE", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#2C1724", textSecondary: "#6B4F60", textMuted: "#79606F", border: "#EAD7E2", accent: "#A3466F" },
    { isDark: true, background: "#21131C", backgroundSecondary: "#2C1926", surface: "#39212F", surfaceElevated: "#472A3B", textPrimary: "#FFF8FC", textSecondary: "#E0C8D6", textMuted: "#C7AEBD", border: "#5B3B50", accent: "#D68BB3" }),
  def("theme-earth", "Earth", "Warm, welcoming and grounded.", false, "dark",
    { isDark: false, background: "#FAF5EF", backgroundSecondary: "#F2E9DE", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#2E2119", textSecondary: "#6A5444", textMuted: "#776252", border: "#E8DACB", accent: "#A8643A" },
    { isDark: true, background: "#211B17", backgroundSecondary: "#2D241F", surface: "#3A2D25", surfaceElevated: "#48372D", textPrimary: "#FFF9F2", textSecondary: "#E1D1C2", textMuted: "#C4B1A2", border: "#5C493B", accent: "#D99A6B" }),
  def("theme-lavender", "Lavender", "Gentle, modern and calming.", false, "light",
    { isDark: false, background: "#F5F1FA", backgroundSecondary: "#ECE5F5", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#30263C", textSecondary: "#685B76", textMuted: "#75697F", border: "#DDD3EA", accent: "#8060B5" },
    { isDark: true, background: "#17131F", backgroundSecondary: "#1F1A2A", surface: "#282236", surfaceElevated: "#322B43", textPrimary: "#F7F3FD", textSecondary: "#D3C9E3", textMuted: "#B3A8C6", border: "#40375A", accent: "#B39AE6" }),
  def("theme-pure", "Pure", "Minimal, clean and simple.", true, "light",
    { isDark: false, background: "#FFFFFF", backgroundSecondary: "#F7F7F7", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#171717", textSecondary: "#555555", textMuted: "#6B6B6B", border: "#E5E5E5", accent: "#168BEB" },
    { isDark: true, background: "#0B0B0B", backgroundSecondary: "#131313", surface: "#1A1A1A", surfaceElevated: "#232323", textPrimary: "#FFFFFF", textSecondary: "#C8C8C8", textMuted: "#A3A3A3", border: "#2E2E2E", accent: "#168BEB", accentPressed: "#0876CC" }),
  def("theme-gold", "Gold", "Premium, distinctive and luxurious.", false, "dark",
    { isDark: false, background: "#FBF8F0", backgroundSecondary: "#F3EEDF", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#26200F", textSecondary: "#5F5540", textMuted: "#6E644D", border: "#E8E0C9", accent: "#9A7420" },
    { isDark: true, background: "#11100D", backgroundSecondary: "#1B1914", surface: "#252219", surfaceElevated: "#302B20", textPrimary: "#FFFDF5", textSecondary: "#D6CEBA", textMuted: "#AAA18D", border: "#48402D", accent: "#D7B56D" }),
  def("theme-sky", "Sky", "Bright, fresh and welcoming.", false, "light",
    { isDark: false, background: "#EFF7FC", backgroundSecondary: "#E3F0F9", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#173248", textSecondary: "#496579", textMuted: "#5F7687", border: "#D2E3EF", accent: "#258DD1" },
    { isDark: true, background: "#0C1822", backgroundSecondary: "#12212E", surface: "#182B3B", surfaceElevated: "#1F3548", textPrimary: "#F1F8FD", textSecondary: "#C3D6E4", textMuted: "#9FB6C8", border: "#2B4458", accent: "#5BB4EE" }),
  def("theme-teal", "Teal", "Vibrant, refreshing and modern.", false, "dark",
    { isDark: false, background: "#F0F8F7", backgroundSecondary: "#E2F0EE", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#0F2724", textSecondary: "#3E5C57", textMuted: "#50706A", border: "#D0E4E0", accent: "#1A8A78" },
    { isDark: true, background: "#102321", backgroundSecondary: "#17302D", surface: "#1F3C38", surfaceElevated: "#294A45", textPrimary: "#F4FFFD", textSecondary: "#C6E1DC", textMuted: "#A6C8C1", border: "#3A5D57", accent: "#48C6B0" }),
  def("theme-rose", "Rose", "Soft, graceful and elegant.", false, "light",
    { isDark: false, background: "#FCF3F4", backgroundSecondary: "#F7E8EA", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#39252B", textSecondary: "#745B63", textMuted: "#7F6870", border: "#EBD5DA", accent: "#C66C86" },
    { isDark: true, background: "#1C1215", backgroundSecondary: "#25181C", surface: "#2F1F24", surfaceElevated: "#3A272D", textPrimary: "#FFF5F7", textSecondary: "#E3C9D0", textMuted: "#C5A8B1", border: "#4C3239", accent: "#E08BA3" }),
  def("theme-graphite", "Graphite", "Professional, restrained and sophisticated.", true, "dark",
    { isDark: false, background: "#F4F5F7", backgroundSecondary: "#E9EBEE", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#1A1D21", textSecondary: "#4B5159", textMuted: "#5D646C", border: "#DDE0E4", accent: "#4F5B69" },
    { isDark: true, background: "#181A1D", backgroundSecondary: "#202327", surface: "#292D32", surfaceElevated: "#343940", textPrimary: "#F8F9FA", textSecondary: "#C4C9CE", textMuted: "#A6ADB4", border: "#424850", accent: "#AEBAC7" }),
  def("theme-sunset", "Sunset", "Warm, energetic and expressive.", false, "light",
    { isDark: false, background: "#FFF5EF", backgroundSecondary: "#FCE9DD", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#422A23", textSecondary: "#775348", textMuted: "#856358", border: "#F0D5C7", accent: "#D96B43" },
    { isDark: true, background: "#1E1410", backgroundSecondary: "#281B15", surface: "#33231B", surfaceElevated: "#3E2C22", textPrimary: "#FFF6F1", textSecondary: "#E6CFC3", textMuted: "#C7AC9E", border: "#523A2E", accent: "#EE8A63" }),
  def("theme-indigo", "Indigo", "Creative, deep and distinctive.", false, "dark",
    { isDark: false, background: "#F5F4FC", backgroundSecondary: "#EAE8F8", surface: "#FFFFFF", surfaceElevated: "#FFFFFF", textPrimary: "#1C1938", textSecondary: "#4F4B73", textMuted: "#615D84", border: "#DCD9F0", accent: "#5B4BC4" },
    { isDark: true, background: "#17152B", backgroundSecondary: "#201D3A", surface: "#2A2650", surfaceElevated: "#353060", textPrimary: "#F9F7FF", textSecondary: "#D2CEED", textMuted: "#B0AAD6", border: "#49436F", accent: "#A89AFB" }),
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

/** The complete colours for a theme in one appearance (its native one when none is given). */
export function buildThemeColors(t: ThemeDefinition, appearance?: "light" | "dark"): AppColors {
  const p = t.palettes[appearance ?? t.native];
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
    // Quieter card outlines (owner 2026-12-11: "excessive borders"): cards separate by their surface first; the
    // outline is a soft edge, not a frame. Inputs keep their stronger border (inputBorder).
    borderBeige: mix(p.border, p.surface, 0.3),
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
    navBorder: mix(p.border, navBg, 0.3),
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
