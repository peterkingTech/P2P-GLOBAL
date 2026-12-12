import { withAlpha } from "@/lib/colorUtils";
import type { AppColors } from "@/constants/themes";

// One palette for every Prayer screen (redesign 2026-12-12). It is built only from the theme's own prayer
// colours, which every P2P theme defines for both Light and Dark — so nothing here is a fixed white or black that
// could disappear in the opposite appearance.
export function prayerPalette(c: AppColors) {
  return {
    bg: c.upperRoomBg,
    card: c.upperRoomCard,
    border: c.upperRoomBorder,
    text: c.upperRoomCream,
    muted: c.upperRoomMuted,
    accent: c.upperRoomAmber,
    accentSoft: withAlpha(c.upperRoomAmber, 0.12),
    accentLine: withAlpha(c.upperRoomAmber, 0.35),
    onAccent: c.upperRoomOnAmber ?? c.upperRoomBg,
    input: c.inputBackground ?? c.upperRoomCard,
  };
}
export type PrayerPalette = ReturnType<typeof prayerPalette>;

/** Reading width for Scripture and long text on tablets and wide screens (no stretched lines). */
export const PRAYER_READING_WIDTH = 720;
