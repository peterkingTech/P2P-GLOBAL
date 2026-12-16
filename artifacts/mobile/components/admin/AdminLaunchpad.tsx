import React from "react";
import { View, Text, TouchableOpacity, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { withAlpha } from "@/lib/colorUtils";
import { ADMIN_SECTIONS, NAV_ITEMS } from "@/lib/adminNav";
import { useAdminNotificationSummary } from "@/lib/adminNotificationsApi";

// The dashboard's first view (owner 2026-12-16: "everything in order"): every Admin Centre page this person may open,
// in the SAME groups and order as the side menu (lib/adminNav), each tile with its live "needs attention" count from
// the shared admin summary. Pages with something waiting are listed first in a "Needs attention" row.
export default function AdminLaunchpad({ role }: { role: string }) {
  const router = useRouter();
  const { colors: c } = useTheme();
  const { width } = useWindowDimensions();
  const sum = useAdminNotificationSummary();
  const items = NAV_ITEMS.filter((i) => i.path !== "/admin" && (i.roles as readonly string[]).includes(role));
  const count = (path: string) => sum?.badges?.[path] ?? 0;
  const waiting = items.filter((i) => count(i.path) > 0).sort((a, b) => count(b.path) - count(a.path));
  const cols = width >= 1100 ? 4 : width >= 760 ? 3 : 2;

  const tile = (i: (typeof items)[number], key: string) => {
    const n = count(i.path);
    return (
      <TouchableOpacity key={key} onPress={() => router.push(i.path as any)} accessibilityRole="button" accessibilityLabel={`${i.label}${n ? `, ${n} need attention` : ""}`}
        style={{ width: `${100 / cols - 2}%` as any, minHeight: 76, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: n ? withAlpha(c.amber, 0.6) : c.borderBeige, backgroundColor: c.card, gap: 8, justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Ionicons name={i.icon as any} size={20} color={c.accentGreen} />
          {n ? <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: c.amber, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 11.5, color: "#1B1B1B", fontFamily: "Inter_700Bold" }}>{n > 99 ? "99+" : n}</Text>
          </View> : null}
        </View>
        <Text style={{ fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold" }} numberOfLines={2}>{i.label}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ gap: 18 }}>
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 13, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7 }}>Needs attention</Text>
        {waiting.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{waiting.map((i) => tile(i, `w-${i.path}`))}</View>
          : <Text style={{ fontSize: 13.5, color: c.textMid, fontFamily: "Inter_400Regular" }}>{sum ? "Nothing is waiting right now." : "Checking…"}</Text>}
      </View>
      {ADMIN_SECTIONS.filter((s) => s !== "Overview").map((section) => {
        const list = items.filter((i) => i.section === section);
        if (!list.length) return null;
        return (
          <View key={section} style={{ gap: 8 }}>
            <Text style={{ fontSize: 13, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7 }} accessibilityRole="header">{section}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{list.map((i) => tile(i, i.path))}</View>
          </View>
        );
      })}
    </View>
  );
}
