export type ThemeName = "light" | "dark" | "sepia" | "midnight";

export interface AppColors {
  lightCream: string;
  card: string;
  cream: string;
  cardBeige: string;
  warmBeige: string;
  borderBeige: string;
  textDark: string;
  textMid: string;
  textMuted: string;
  textMutedLight: string;
  primaryGreen: string;
  accentGreen: string;
  lightGreen: string;
  amber: string;
  brightYellow: string;
  navBg: string;
  navBorder: string;
  darkBg: string;
  progressFill: string;
  progressTrack: string;
  upperRoomBg: string;
  upperRoomCard: string;
  upperRoomBorder: string;
  upperRoomAmber: string;
  upperRoomAmberLight: string;
  upperRoomCream: string;
  upperRoomMuted: string;
  /** Text / icons on a filled prayer highlight. Set by completeColors(). */
  upperRoomOnAmber?: string;
  radius: number;
  /** Neutral styles (Original Dark / Light): black, charcoal, white and grey surfaces — no brand-green surfaces. */
  monochrome?: boolean;
  /** Neutral style whose main buttons use the accent colour (Dark: P2P blue) instead of black/white. */
  accentButtons?: boolean;
  // ── Semantic tokens (owner brief 2026-12-09). Every theme has ALL of them: constants/themeTokens.ts completes any
  //    a theme doesn't set explicitly, from its own colours. Prefer these names in new code.
  background?: string;
  backgroundSecondary?: string;
  surface?: string;
  surfaceElevated?: string;
  surfaceSelected?: string;
  textPrimary?: string;
  textSecondary?: string;
  textDisabled?: string;
  border?: string;
  divider?: string;
  accent?: string;
  /** The primary / accent colour as TEXT: same hue, readable (4.5:1) on the background and every card. */
  primaryText?: string;
  accentText?: string;
  accentPressed?: string;
  accentSurface?: string;
  inputBackground?: string;
  inputBorder?: string;
  inputPlaceholder?: string;
  buttonPrimaryBackground?: string;
  buttonPrimaryText?: string;
  buttonSecondaryBackground?: string;
  buttonSecondaryText?: string;
  navigationBackground?: string;
  navigationActive?: string;
  navigationInactive?: string;
  success?: string;
  warning?: string;
  error?: string;
  overlay?: string;
}

export const THEMES: Record<ThemeName, AppColors> = {
  // LIGHT (owner 2026-12-09): white, with a touch of black and grey, in the spirit of YouVersion and Spotify. Main
  // buttons are black with white text. Colour only where it means something: gold highlights (Daily Word, Scripture
  // references), the warm candlelit prayer room, and each feature's own icon colour (lib/iconColors).
  light: {
    monochrome: true,
    lightCream: "#FFFFFF",
    card: "#F5F5F5",
    cream: "#F5F5F5",
    cardBeige: "#EEEEEE",
    warmBeige: "#E8E8E8",
    borderBeige: "#E2E2E2",
    textDark: "#121212",
    textMid: "#4D4D4D",
    textMuted: "#666666",
    textMutedLight: "#9E9E9E",
    primaryGreen: "#121212",
    accentGreen: "#2B2B2B",
    lightGreen: "#E6E6E6",
    amber: "#8A5A00",
    brightYellow: "#F7C948",
    navBg: "#FFFFFF",
    navBorder: "#E6E6E6",
    darkBg: "#121212",
    progressFill: "#121212",
    progressTrack: "#E2E2E2",
    upperRoomBg: "#100B06",
    upperRoomCard: "#140D07",
    upperRoomBorder: "#3A2C14",
    upperRoomAmber: "#E0A441",
    upperRoomAmberLight: "#EFB659",
    upperRoomCream: "#F4ECD8",
    upperRoomMuted: "#C9B48A",
    radius: 16,
  },

  // DARK — the default (owner brief 2026-12-09 "polished, modern dark theme"): deep black background, layered
  // charcoal cards, white typography, soft grey secondary text, P2P blue as a controlled accent.
  //   background #101010 · secondary #171717 · cards #202020 · elevated #292929 · selected #333333 · borders #383838
  //   text #FFFFFF / #C4C4C4 / muted #A0A0A0 / disabled #777777 · blue #168BEB (pressed #0876CC, subtle #10283D)
  // Blue is split for readability (WCAG AA): buttons and filled boxes use #0876CC (white text 4.7:1); links, labels
  // and icons use #1C7ED4, which reads on black and carries white text best of any single blue; the active tab
  // and progress use the brand #168BEB itself.
  dark: {
    monochrome: true,
    accentButtons: true,
    lightCream: "#101010",
    card: "#202020",
    cream: "#202020",
    cardBeige: "#292929",
    warmBeige: "#333333",
    borderBeige: "#383838",
    textDark: "#FFFFFF",
    textMid: "#C4C4C4",
    textMuted: "#A0A0A0",
    textMutedLight: "#777777",
    primaryGreen: "#0876CC",
    accentGreen: "#1C7ED4",
    lightGreen: "#8EC8F7",
    amber: "#E5AD45",
    brightYellow: "#F2C14E",
    navBg: "#171717",
    navBorder: "#2A2A2A",
    darkBg: "#0A0A0A",
    progressFill: "#168BEB",
    progressTrack: "#383838",
    upperRoomBg: "#101010",
    upperRoomCard: "#202020",
    upperRoomBorder: "#383838",
    upperRoomAmber: "#E5AD45",
    upperRoomAmberLight: "#F2C14E",
    upperRoomCream: "#FFFFFF",
    upperRoomMuted: "#A0A0A0",
    radius: 16,
    // Explicit semantic values from the brief (others are derived — constants/themeTokens.ts).
    backgroundSecondary: "#171717",
    surfaceElevated: "#292929",
    surfaceSelected: "#333333",
    accent: "#168BEB",
    accentPressed: "#0876CC",
    accentSurface: "#10283D",
    navigationActive: "#168BEB",
    success: "#36B879",
    warning: "#E5AD45",
    error: "#E45B5B",
  },

  sepia: {
    lightCream: "#F5EDD8",
    card: "#EDE0C4",
    cream: "#EDE0C4",
    cardBeige: "#E5D4B0",
    warmBeige: "#DEC99E",
    borderBeige: "#C9B48A",
    textDark: "#2D1B0E",
    textMid: "#5C3D1E",
    textMuted: "#8B6B44",
    textMutedLight: "#A8896A",
    primaryGreen: "#4A6E2A",
    accentGreen: "#3A8A28",
    lightGreen: "#8AC87A",
    amber: "#C07820",
    brightYellow: "#E8B52A",
    navBg: "#1A0F06",
    navBorder: "#3A2510",
    darkBg: "#0D0804",
    progressFill: "#3A8A28",
    progressTrack: "#C9B48A",
    upperRoomBg: "#100A04",
    upperRoomCard: "#180E06",
    upperRoomBorder: "#3A2510",
    upperRoomAmber: "#C07820",
    upperRoomAmberLight: "#D8922A",
    upperRoomCream: "#F5EDD8",
    upperRoomMuted: "#8B6B44",
    radius: 16,
  },

  midnight: {
    lightCream: "#080C12",
    card: "#0E1520",
    cream: "#0E1520",
    cardBeige: "#111B2A",
    warmBeige: "#142034",
    borderBeige: "#1A2840",
    textDark: "#E8EEF5",
    textMid: "#8CA8C5",
    textMuted: "#4A6A8A",
    textMutedLight: "#3A5570",
    primaryGreen: "#1A9FAA",
    accentGreen: "#15B8A8",
    lightGreen: "#6AD4CC",
    amber: "#C08A20",
    brightYellow: "#E0B030",
    navBg: "#050810",
    navBorder: "#162035",
    darkBg: "#030508",
    progressFill: "#15B8A8",
    progressTrack: "#1A2840",
    upperRoomBg: "#030508",
    upperRoomCard: "#080C14",
    upperRoomBorder: "#162035",
    upperRoomAmber: "#C08A20",
    upperRoomAmberLight: "#D4A030",
    upperRoomCream: "#E8EEF5",
    upperRoomMuted: "#4A6A8A",
    radius: 16,
  },
};

export const THEME_META: Record<ThemeName, { label: string; preview: string[]; isDark: boolean }> = {
  light: {
    label: "Light",
    preview: ["#FFFFFF", "#F5F5F5", "#121212", "#6E6E6E"],
    isDark: false,
  },
  dark: {
    label: "Dark",
    preview: ["#101010", "#202020", "#168BEB", "#FFFFFF"],
    isDark: true,
  },
  sepia: {
    label: "Sepia",
    preview: ["#F5EDD8", "#EDE0C4", "#3A8A28", "#2D1B0E"],
    isDark: false,
  },
  midnight: {
    label: "Midnight",
    preview: ["#080C12", "#0E1520", "#15B8A8", "#E8EEF5"],
    isDark: true,
  },
};
