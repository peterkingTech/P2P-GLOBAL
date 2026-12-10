import React, { useState } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { AppColors } from "@/constants/themes";
import { hueTile, type Hue } from "@/lib/iconColors";

// "Explore Learning" on the Learning tab: a launcher of the learning experiences — an icon,
// a short label and, where there is one, where you are. Every tile opens that experience's own
// existing screen; nothing here is a copy. The tab passes each status line from data it has
// already loaded (no requests here).
//   • Bible has its own main tab, so it isn't repeated here.
//   • Study Together (owner 2026-11-14) has its own tile: the existing hub (/study-together) is the
//     one place every shared study lives — stories, lessons, plans, and Family / Church studies.
//     Studies are still started from the resources themselves.
//   • "My Learning" is the Learning Centre (same screen, which holds the learning dashboard),
//     so it is one tile.
export const LEARNING_DESTINATIONS = [
  { key: "school", icon: "school", title: "Kingdom School", route: "/kingdom-school", tint: "green", hue: "green" },
  { key: "stories", icon: "library", title: "Kingdom Stories", route: "/kingdom-stories", tint: "amber", hue: "gold" },
  // P2P Plans (2026-11-14): one plan system organising Bible, Kingdom School, Kingdom Stories and Deep Study.
  { key: "plans", icon: "calendar", title: "P2P Plans", route: "/plans", tint: "green", hue: "blue" },
  { key: "together", icon: "people", title: "Study Together", route: "/study-together", tint: "amber", hue: "purple" },
  { key: "centre", icon: "clipboard", title: "Learning Centre", route: "/learning", tint: "earth", hue: "teal" },
  { key: "evaluations", icon: "checkmark-done-circle", title: "My Evaluations", route: "/evaluation", tint: "gold", hue: "rose" },
  // My Growth (owner 2026-12-09): the growth journey, forest, tree, discipleship, relationships, lineage and progress.
  { key: "growth", icon: "leaf", title: "My Growth", route: "/growth", tint: "green", hue: "lime" },
] as const;

// "My Growth" on the Learning tab (owner 2026-12-09): everything from Profile → My growth, in one place beside the
// learning it grows from. The same screens — nothing copied. (Profile keeps its list too.)
export const GROWTH_DESTINATIONS = [
  { key: "journey", icon: "leaf", title: "Growth journey", route: "/stages", tint: "green", hue: "green" },
  { key: "forest", icon: "git-network", title: "Generational Forest", route: "/forest", tint: "green", hue: "teal" },
  { key: "tree", icon: "flower", title: "My Living Tree", route: "/living-tree", tint: "amber", hue: "lime" },
  { key: "discipleship", icon: "people-circle", title: "My Discipleship", route: "/my-discipleship", tint: "amber", hue: "purple" },
  { key: "relationships", icon: "people", title: "My relationships", route: "/relationships", tint: "earth", hue: "rose" },
  { key: "lineage", icon: "git-branch", title: "Discipleship lineage", route: "/lineage", tint: "earth", hue: "sky" },
  { key: "progress", icon: "stats-chart", title: "My Progress", route: "/progress", tint: "gold", hue: "gold" },
] as const;

type Destination = { key: string; icon: string; title: string; route: string; tint: "green" | "amber" | "gold" | "earth"; hue?: Hue };
export type LearningDestinationKey = (typeof LEARNING_DESTINATIONS)[number]["key"];
export type LearningHubDetails = Partial<Record<LearningDestinationKey, { status?: string | null }>>;

// Restrained tints from the P2P palette (alpha over the card colour, so both themes work).
function tintOf(tint: Destination["tint"], c: AppColors, hue?: Hue): { bg: string; fg: string } {
  // Black-and-white styles: each feature's icon in its own colour (lib/iconColors), on a soft tile of that colour.
  if (c.monochrome) return (hue && hueTile(hue, c)) || { bg: `${c.textDark}14`, fg: c.textDark };
  if (tint === "green") return { bg: "rgba(29,158,117,0.14)", fg: c.primaryGreen };
  if (tint === "amber") return { bg: "rgba(186,117,23,0.15)", fg: c.amber };
  if (tint === "gold") return { bg: "rgba(247,201,72,0.24)", fg: c.textDark };
  return { bg: "rgba(107,92,61,0.13)", fg: c.textMid };
}

export default function LearningHub({ colors, details = {}, columns = 2, destinations = LEARNING_DESTINATIONS, compact = false }: {
  colors: AppColors; details?: Partial<Record<string, { status?: string | null }>>; columns?: 2 | 3 | 4;
  /** Which tiles (default: the learning experiences). */ destinations?: readonly Destination[];
  /** Smaller, single-line tiles (icon beside the label) — for longer lists such as My Growth. */ compact?: boolean;
}) {
  const router = useRouter();
  // Exact tile widths from the grid's own width, so rows line up with the cards below.
  const [width, setWidth] = useState(0);
  const tileWidth = width ? Math.floor((width - GAP * (columns - 1)) / columns) : undefined;
  return (
    <View style={s.grid} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {destinations.map((d) => {
        const status = details[d.key]?.status ?? null;
        const t = tintOf(d.tint, colors, (d as Destination).hue);
        return (
          <Pressable key={d.key} onPress={() => router.push(d.route as any)}
            style={({ pressed }) => [s.tile, compact && s.compactTile, tileWidth ? { width: tileWidth } : columns === 4 ? s.quarter : columns === 3 ? s.third : s.half, { backgroundColor: colors.card, borderColor: colors.borderBeige }, pressed && s.pressed]}
            accessibilityRole="button" accessibilityLabel={`${d.title}${status ? `. ${status}` : ""}`}>
            <View style={[s.icon, compact && s.compactIcon, { backgroundColor: t.bg }]}>
              <Ionicons name={d.icon as keyof typeof Ionicons.glyphMap} size={compact ? 20 : 28} color={t.fg} />
            </View>
            <Text style={[s.label, compact && s.compactLabel, { color: colors.textDark }]} numberOfLines={2}>{d.title}</Text>
            {status ? <Text style={[s.status, { color: colors.textMuted }]} numberOfLines={2}>{status}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const GAP = 12;
const s = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  // Two per row on phones, four on tablets (these widths only apply before the grid is measured).
  half: { width: "47.9%" },
  third: { width: "31.6%" },
  quarter: { width: "23.5%" },
  tile: { minHeight: 128, padding: 14, borderRadius: 18, borderWidth: 1, gap: 8 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  icon: { width: 52, height: 52, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 15, lineHeight: 20, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  status: { fontSize: 12, lineHeight: 16, fontFamily: "Inter_500Medium" },
  compactTile: { minHeight: 64, flexDirection: "row", alignItems: "center", paddingVertical: 10, paddingHorizontal: 12, gap: 10, borderRadius: 14 },
  compactIcon: { width: 38, height: 38, borderRadius: 11 },
  compactLabel: { flex: 1, fontSize: 14, lineHeight: 18 },
});
