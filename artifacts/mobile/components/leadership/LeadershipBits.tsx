// Small shared pieces of the unified leadership system (owner brief 2026-12-09 §8, §12): the title badges shown beside
// a member's name in every community's member list, and the one "Leadership" entry each community screen links to.
import React, { useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import type { CommunityKind } from "@/lib/leadershipApi";

/** A member's leadership titles (one row per person, all their titles). Nothing when they hold none. */
export function TitleBadges({ titles }: { titles?: string[] | null }) {
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  if (!titles?.length) return null;
  return (
    <View style={s.badges} accessibilityLabel={titles.join(", ")}>
      {titles.map((t) => (
        <View key={t} style={s.badge}>
          <Ionicons name="ribbon" size={11} color={c.amber} />
          <Text style={s.badgeText} numberOfLines={1}>{t}</Text>
        </View>
      ))}
    </View>
  );
}

/** Opens the community's Leadership screen (who leads it; managers assign titles and permissions there). */
export function LeadershipLink({ kind, id, name, manage }: { kind: CommunityKind; id: string; name?: string | null; manage?: boolean }) {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  return (
    <TouchableOpacity style={s.link} accessibilityRole="button"
      onPress={() => router.push({ pathname: "/leadership/[type]/[id]", params: { type: kind, id, ...(name ? { name } : {}) } } as never)}>
      <View style={s.icon}><Ionicons name="ribbon-outline" size={18} color={c.primaryGreen} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{t("leadership.heading", { defaultValue: "Leadership" })}</Text>
        <Text style={s.small}>{manage
          ? t("leadership.linkManage", { defaultValue: "Titles, responsibilities and permissions" })
          : t("leadership.linkView", { defaultValue: "Who leads and supports this community" })}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
    </TouchableOpacity>
  );
}

/** Opens the reflections members CHOSE to share with this group (owner 2026-12-09). Members and leaders alike. */
export function SharedReflectionsLink({ kind, id, name }: { kind: "family" | "church" | "circle" | "private_group"; id: string; name?: string | null }) {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  return (
    <TouchableOpacity style={s.link} accessibilityRole="button"
      onPress={() => router.push({ pathname: "/reflections/shared/[type]/[id]", params: { type: kind, id, ...(name ? { name } : {}) } } as never)}>
      <View style={s.icon}><Ionicons name="chatbubbles-outline" size={18} color={c.primaryGreen} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{t("sharedRefl.title", { defaultValue: "Shared reflections" })}</Text>
        <Text style={s.small}>{t("sharedRefl.link", { defaultValue: "Reflections members chose to share here" })}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
    </TouchableOpacity>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    badges: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 2 },
    badge: { flexDirection: "row", alignItems: "center", gap: 3, maxWidth: 220, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: `${c.amber}1A`, borderWidth: 1, borderColor: `${c.amber}4D` },
    badgeText: { fontSize: 11.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    link: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, minHeight: 60 },
    icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: `${c.primaryGreen}14` },
    title: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular" },
  });
}
