// Dev-time accessibility check for EVERY App Style (owner brief 2026-12-09: every theme must keep text readable) —
// WCAG AA on the text/background pairs each style actually renders, using the complete semantic tokens
// (constants/themeTokens.ts). Originals included. Run with: npx tsx scripts/checkStyleContrast.ts
import { APP_STYLES, isCatalogStyle, resolveAppStyleColors } from "../constants/appStyles";
import { contrastRatio } from "../constants/themeTokens";

// A "#RRGGBBAA" tint as it really looks over the background.
function overBg(tint: string, bg: string): string {
  if (tint.length !== 9) return tint.slice(0, 7);
  const a = parseInt(tint.slice(7, 9), 16) / 255;
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(ch(bg, i) + (ch(tint, i) - ch(bg, i)) * a).toString(16).padStart(2, "0")).join("");
}

let failures = 0, checks = 0;
for (const style of APP_STYLES) {
  // Originals and the 15 themes have one fixed look; the earlier paired styles have two.
  const modes: Array<"light" | "dark"> = style.isExisting || isCatalogStyle(style) ? ["dark"] : ["light", "dark"];
  for (const mode of modes) {
    const c = resolveAppStyleColors(style, mode);
    const pairs: Array<[string, string, string, number]> = [
      ["text on background", c.textPrimary!, c.background!, 4.5],
      ["text on card", c.textPrimary!, c.surface!, 4.5],
      ["text on elevated card", c.textPrimary!, c.surfaceElevated!, 4.5],
      ["secondary text on card", c.textSecondary!, c.surface!, 4.5],
      ["muted text on background", c.textMuted, c.background!, 4.5],
      ["muted text on card", c.textMuted, c.surface!, 4.5],
      ["placeholder on input", c.inputPlaceholder!, c.inputBackground!, 4.5],
      ["main button text", c.buttonPrimaryText!, c.buttonPrimaryBackground!, 4.5],
      ["accent on background", c.accent!, c.background!, 3],
      ["active tab on bar", c.navigationActive!, c.navigationBackground!, 3],
      ["inactive tab on bar", c.navigationInactive!, c.navigationBackground!, 3],
      ["prayer text on prayer card", c.upperRoomCream, c.upperRoomCard, 4.5],
      ["prayer muted on prayer card", c.upperRoomMuted, c.upperRoomCard, 4.5],
      ["error on background", c.error!, c.background!, 3],
      // Full brief list (2026-12-10): links / Bible references / badges, messages, selected states, forms, disabled.
      ["accent text on background", c.accentText!, c.background!, 4.5],
      ["accent text on card", c.accentText!, c.surface!, 4.5],
      ["accent text on elevated card", c.accentText!, c.surfaceElevated!, 4.5],
      ["accent text on accent tint", c.accentText!, overBg(c.accentSurface ?? c.background!, c.background!), 4.5],
      ["secondary text on background", c.textSecondary!, c.background!, 4.5],
      ["secondary text on elevated card", c.textSecondary!, c.surfaceElevated!, 4.5],
      ["muted text on elevated card", c.textMuted, c.surfaceElevated!, 4.5],
      ["text on selected card", c.textPrimary!, c.surfaceSelected!, 4.5],
      ["secondary button text", c.buttonSecondaryText!, c.buttonSecondaryBackground!, 4.5],
      ["white text on primary colour", "#FFFFFF", c.primaryGreen, 4.5],
      ["tab label (inactive) on bar", c.navigationInactive!, c.navigationBackground!, 4.5],
      ["success on card", c.success!, c.surface!, 3],
      ["warning on card", c.warning!, c.surface!, 3],
      ["error on card", c.error!, c.surface!, 3],
      ["disabled text distinguishable", c.textDisabled!.slice(0, 7), c.background!, 2],
    ];
    for (const [label, fg, bg, need] of pairs) {
      checks++;
      const fg6 = fg.length === 9 ? fg.slice(0, 7) : fg; // #RRGGBBAA: alpha ignored here (approximation)
      const ratio = contrastRatio(fg6, bg);
      if (ratio < need) { failures++; console.log(`FAIL  ${style.id} (${mode}) — ${label}: ${ratio.toFixed(2)}:1 (need >=${need})`); }
    }
  }
}
console.log(`
${checks} checks, ${failures} failing, ${APP_STYLES.length} styles.`);
if (failures > 0) process.exit(1);
