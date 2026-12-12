import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/contexts/ThemeContext";
import { timeAgo } from "@/lib/timeFormat";
import type { PrayerRequestItem } from "@/lib/prayerRequestsApi";
import { prayerPalette, type PrayerPalette } from "./prayerPalette";

// One prayer request in Pray Together / My requests. Calm and plain: no counts for others to compare (the
// praying count is shown only to the person who asked), no rankings, no reactions beyond "I'm praying".

export const VIS_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  private: "lock-closed-outline", selected: "people-outline", global: "earth-outline", peer_group: "people-outline",
};

export function visibilityLabel(t: (k: string) => string, v: string) {
  return v === "private" ? t("prayer.v2.visPrivate") : v === "selected" ? t("prayer.v2.visSelected") : v === "peer_group" ? t("prayer.v2.visPeerLegacy") : t("prayer.v2.visGlobal");
}

export default function RequestCard({ item, onOpen, onTogglePraying, compact }: {
  item: PrayerRequestItem;
  onOpen: () => void;
  onTogglePraying?: () => void;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const p = prayerPalette(colors);
  const s = makeStyles(p);
  const { t } = useTranslation();
  const who = item.isMine ? t("prayer.v2.you") : item.authorName;
  const context = item.isMine
    ? visibilityLabel(t, item.visibility)
    : item.sharedGroups?.length ? t("prayer.v2.sharedWithGroup", { name: item.sharedGroups.join(", ") })
    : item.visibility === "selected" ? t("prayer.v2.sharedWithYou") : null;

  return (
    // The card is a plain container; the text opens the request and "I'm praying" is its own button beside it
    // (a button inside a button is not allowed on the web and confuses screen readers).
    <View style={[s.card, compact && s.compact]}>
    <TouchableOpacity onPress={onOpen} activeOpacity={0.85} accessibilityRole="button" style={s.open}
      accessibilityLabel={`${item.title ? item.title + ". " : ""}${item.body}. ${who}, ${timeAgo(item.createdAt, "ago")}. ${t("prayer.v2.openRequest")}`}>
      <View style={s.metaRow}>
        <Text style={s.meta} numberOfLines={1}>
          <Text style={s.who}>{who}</Text> · {timeAgo(item.createdAt, "ago")}
        </Text>
        {context ? (
          <View style={s.context}>
            <Ionicons name={VIS_ICON[item.visibility] ?? "earth-outline"} size={12} color={p.muted} />
            <Text style={s.contextText} numberOfLines={1}>{context}</Text>
          </View>
        ) : null}
      </View>
      {item.title ? <Text style={s.title} numberOfLines={2}>{item.title}</Text> : null}
      <Text style={s.body} numberOfLines={compact ? 2 : 5}>{item.body}</Text>
      {item.progressNote && !compact ? (
        <View style={s.update}>
          <Text style={s.updateLabel}>{t("prayer.v2.updateLabel")}</Text>
          <Text style={s.updateText} numberOfLines={3}>{item.progressNote}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
      <View style={s.actions}>
        {item.isMine ? (
          <Text style={s.mineCount}>
            {item.prayingCount ? t("prayer.v2.peoplePraying", { count: item.prayingCount }) : t("prayer.v2.noOnePrayingYet")}
          </Text>
        ) : onTogglePraying ? (
          <TouchableOpacity onPress={onTogglePraying} style={[s.prayBtn, item.iAmPraying && s.prayBtnOn]} hitSlop={6}
            accessibilityRole="button" accessibilityState={{ selected: item.iAmPraying }}
            accessibilityLabel={item.iAmPraying ? t("prayer.v2.prayingUndoA11y") : t("prayer.v2.imPraying")}>
            <Ionicons name={item.iAmPraying ? "checkmark" : "hand-left-outline"} size={14} color={item.iAmPraying ? p.onAccent : p.accent} />
            <Text style={[s.prayText, item.iAmPraying && s.prayTextOn]}>{item.iAmPraying ? t("prayer.v2.praying") : t("prayer.v2.imPraying")}</Text>
          </TouchableOpacity>
        ) : <View />}
        <TouchableOpacity style={s.encourage} onPress={onOpen} hitSlop={6} accessibilityRole="button"
          accessibilityLabel={item.commentCount ? t("prayer.v2.encouragements", { count: item.commentCount }) : t("prayer.v2.encourage")}>
          <Ionicons name="chatbubble-outline" size={14} color={p.muted} />
          <Text style={s.encourageText}>{item.commentCount ? t("prayer.v2.encouragements", { count: item.commentCount }) : t("prayer.v2.encourage")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function makeStyles(p: PrayerPalette) {
  return StyleSheet.create({
    card: { backgroundColor: p.card, borderWidth: 1, borderColor: p.border, borderRadius: 16, padding: 16, gap: 8 },
    compact: { padding: 14, gap: 6 },
    open: { gap: 8 },
    metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
    meta: { flexShrink: 1, fontSize: 12.5, color: p.muted, fontFamily: "Inter_400Regular" },
    who: { color: p.text, fontFamily: "Inter_600SemiBold" },
    context: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "50%" },
    contextText: { fontSize: 12, color: p.muted, fontFamily: "Inter_500Medium", flexShrink: 1 },
    title: { fontSize: 16, lineHeight: 22, color: p.text, fontFamily: "Inter_700Bold" },
    body: { fontSize: 14.5, lineHeight: 21, color: p.text, fontFamily: "Inter_400Regular" },
    update: { borderLeftWidth: 3, borderLeftColor: p.accentLine, paddingLeft: 10, gap: 2 },
    updateLabel: { fontSize: 11.5, color: p.accent, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },
    updateText: { fontSize: 13.5, lineHeight: 19, color: p.text, fontFamily: "Inter_400Regular" },
    actions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
    prayBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: p.accentLine, backgroundColor: p.accentSoft },
    prayBtnOn: { backgroundColor: p.accent, borderColor: p.accent },
    prayText: { fontSize: 13, color: p.accent, fontFamily: "Inter_600SemiBold" },
    prayTextOn: { color: p.onAccent },
    mineCount: { fontSize: 12.5, color: p.muted, fontFamily: "Inter_500Medium" },
    encourage: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36 },
    encourageText: { fontSize: 13, color: p.muted, fontFamily: "Inter_500Medium" },
  });
}
