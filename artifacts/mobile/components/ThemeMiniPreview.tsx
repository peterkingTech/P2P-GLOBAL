// A miniature of the real app in one theme (owner brief 2026-12-10 Part 2): background, a card with primary and
// secondary text, the main button, the accent and the tab bar — so a theme is chosen by how the app will look, not
// by a colour dot. Drawn from the theme's own resolved colours; it never changes the current theme.
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { AppColors } from "@/constants/themes";

export default function ThemeMiniPreview({ c, height = 132 }: { c: AppColors; height?: number }) {
  return (
    <View style={[s.frame, { backgroundColor: c.background, borderColor: c.border, height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={s.body}>
        <Text style={[s.heading, { color: c.textPrimary }]} numberOfLines={1}>Good morning</Text>
        <View style={[s.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <View style={[s.icon, { backgroundColor: c.accentSurface }]}>
            <Ionicons name="book" size={9} color={c.accentText} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.title, { color: c.textPrimary }]} numberOfLines={1}>Kingdom School</Text>
            <Text style={[s.sub, { color: c.textSecondary }]} numberOfLines={1}>Lesson 4 · 12 min</Text>
          </View>
        </View>
        <View style={s.row}>
          <View style={[s.button, { backgroundColor: c.buttonPrimaryBackground }]}>
            <Text style={[s.buttonText, { color: c.buttonPrimaryText }]} numberOfLines={1}>Continue</Text>
          </View>
          <Text style={[s.link, { color: c.accentText }]} numberOfLines={1}>John 3:16</Text>
        </View>
      </View>
      <View style={[s.tabs, { backgroundColor: c.navigationBackground, borderTopColor: c.border }]}>
        {(["home", "school", "book", "chatbubble"] as const).map((icon, i) => (
          <Ionicons key={icon} name={i === 0 ? icon : (`${icon}-outline` as any)} size={11} color={i === 0 ? c.navigationActive : c.navigationInactive} />
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  frame: { borderRadius: 12, borderWidth: 1, overflow: "hidden", justifyContent: "space-between" },
  body: { padding: 8, gap: 6 },
  heading: { fontSize: 11, fontFamily: "Inter_700Bold" },
  card: { flexDirection: "row", alignItems: "center", gap: 6, padding: 6, borderRadius: 8, borderWidth: 1 },
  icon: { width: 18, height: 18, borderRadius: 5, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 9.5, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 8.5, fontFamily: "Inter_400Regular", marginTop: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  button: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  buttonText: { fontSize: 8.5, fontFamily: "Inter_700Bold" },
  link: { fontSize: 8.5, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
  tabs: { flexDirection: "row", justifyContent: "space-around", alignItems: "center", paddingVertical: 5, borderTopWidth: StyleSheet.hairlineWidth },
});
