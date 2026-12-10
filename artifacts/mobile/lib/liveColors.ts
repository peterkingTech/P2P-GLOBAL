// The selected theme's colours, readable OUTSIDE React (owner brief 2026-12-09: the whole app follows the theme).
// ThemeProvider sets it whenever the theme changes; constants/colors.ts and lib/themedStyles.ts read it, so screens
// that still import the old fixed palette get the selected theme instead. `version` changes with every theme change.
import type { AppColors } from "@/constants/themes";
import { THEMES } from "@/constants/themes";
import { completeColors } from "@/constants/themeTokens";

let current: AppColors = completeColors(THEMES.dark); // the default style until the saved one is known
let version = 0;
export const liveColors = () => current;
export const liveVersion = () => version;
export function setLiveColors(c: AppColors) {
  if (c === current) return;
  current = c; version++;
}
