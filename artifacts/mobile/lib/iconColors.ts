// Icon colours for the black-and-white styles (owner 2026-12-09: "not just white, black and gray — add colours that
// match the images or icons in each screen, to make it more attractive"). Surfaces, text and main buttons stay black
// and white; each feature's ICON gets its own colour, so screens are lively and every feature is easy to recognise
// (the way YouVersion and Spotify use colourful artwork on a black or white base).
//
// Bright hues on Dark, deeper versions of the same hues on Light — both readable against their tile (WCAG AA for
// icons). Other App Styles keep their own tints (the caller falls back to them).
import type { AppColors } from "@/constants/themes";

export type Hue = "green" | "gold" | "blue" | "purple" | "teal" | "rose" | "orange" | "sky" | "lime";
const BRIGHT: Record<Hue, string> = { green: "#34C77B", gold: "#F5B83D", blue: "#5B9BFF", purple: "#A78BFA", teal: "#2DD4BF", rose: "#FB7185", orange: "#FB923C", sky: "#38BDF8", lime: "#A3E635" };
const DEEP: Record<Hue, string> = { green: "#15803D", gold: "#A16207", blue: "#1D4ED8", purple: "#6D28D9", teal: "#0F766E", rose: "#BE123C", orange: "#C2410C", sky: "#0369A1", lime: "#4D7C0F" };

/** True on a dark surface (by brightness, so it works for every style). */
export function isDarkSurface(c: AppColors): boolean {
  const h = c.lightCream.replace("#", "").slice(0, 6);
  if (h.length < 6) return true;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** The icon colour and its soft tile background for a hue, in a black-and-white style; null for other styles. */
export function hueTile(hue: Hue, c: AppColors): { fg: string; bg: string } | null {
  if (!c.monochrome) return null;
  const dark = isDarkSurface(c);
  const fg = dark ? BRIGHT[hue] : DEEP[hue];
  return { fg, bg: `${fg}${dark ? "26" : "1A"}` };
}
