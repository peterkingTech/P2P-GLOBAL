// The P2P colour names, now LIVE (owner brief 2026-12-09: "when a user selects a theme, the entire application must
// change"). This file used to be a fixed cream palette that ~140 screens imported, so they ignored the selected theme.
// It now returns the selected theme's colours (lib/liveColors, set by ThemeProvider), keeping every name screens use.
// Screens read it at render time; module-level style sheets are wrapped in themedStyles() so they follow too.
// New code should use useTheme() — this exists so older screens follow the theme without a rewrite.
import type { AppColors } from "./themes";
import { liveColors } from "../lib/liveColors";

type LegacyLight = {
  text: string; tint: string; background: string; foreground: string; card: string; cardForeground: string;
  primary: string; primaryForeground: string; secondary: string; secondaryForeground: string; muted: string;
  mutedForeground: string; accent: string; accentForeground: string; destructive: string; destructiveForeground: string;
  border: string; input: string;
};
const legacyLight = (c: AppColors): LegacyLight => ({
  text: c.textDark, tint: c.primaryGreen, background: c.lightCream, foreground: c.textDark, card: c.card, cardForeground: c.textDark,
  primary: c.buttonPrimaryBackground ?? c.primaryGreen, primaryForeground: c.buttonPrimaryText ?? "#FFFFFF", secondary: c.cardBeige, secondaryForeground: c.textDark,
  muted: c.cardBeige, mutedForeground: c.textMuted, accent: c.accentGreen, accentForeground: "#FFFFFF",
  destructive: c.error ?? "#B91C1C", destructiveForeground: "#FFFFFF", border: c.borderBeige, input: c.inputBorder ?? c.borderBeige,
});

const colors = new Proxy({} as AppColors & { light: LegacyLight }, {
  get: (_t, p) => {
    const c = liveColors();
    if (p === "light") return legacyLight(c);
    return (c as unknown as Record<string | symbol, unknown>)[p];
  },
  has: (_t, p) => p === "light" || p in liveColors(),
  ownKeys: () => [...Reflect.ownKeys(liveColors()), "light"],
  getOwnPropertyDescriptor: (_t, p) => ({ configurable: true, enumerable: true, writable: false, value: p === "light" ? legacyLight(liveColors()) : (liveColors() as unknown as Record<string | symbol, unknown>)[p] }),
});

export default colors;
