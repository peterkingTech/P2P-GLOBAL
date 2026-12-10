import React from "react";
import { View, Text, StyleSheet, Modal, TouchableOpacity, ScrollView, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { AppStyle, resolveAppStyleColors } from "@/constants/appStyles";
import { heroPalette } from "@/constants/themeTokens";
import { useTheme } from "@/contexts/ThemeContext";

// Theme preview before applying (owner brief 2026-12-10 Part 2): a realistic mini screen in the tapped theme's own
// colours — header, the Daily Word welcome card, cards, a form field, buttons, messages and the tab bar. It never
// changes the current theme; only "Apply Theme" does. The active theme says so instead of offering to apply.
export default function StylePreviewModal({
  style, visible, onCancel, onApply, isActive = false,
}: { style: AppStyle | null; visible: boolean; onCancel: () => void; onApply: () => void; isActive?: boolean }) {
  const { resolvedMode } = useTheme();
  const { height } = useWindowDimensions();
  if (!style) return null;
  const c = resolveAppStyleColors(style, resolvedMode);
  const hero = heroPalette(c, "morning");

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { backgroundColor: c.background, borderColor: c.border, maxHeight: height - 48 }]}
          accessibilityViewIsModal accessibilityLabel={`${style.name} theme preview`}>
          <ScrollView contentContainerStyle={{ gap: 12, padding: 18 }} showsVerticalScrollIndicator={false}>
            <View style={styles.titleRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: c.textPrimary }]} accessibilityRole="header">{style.name}</Text>
                <Text style={[styles.personality, { color: c.textSecondary }]}>{style.description}</Text>
              </View>
              {isActive ? (
                <View style={[styles.activePill, { backgroundColor: c.accentSurface }]}>
                  <Ionicons name="checkmark-circle" size={14} color={c.accentText} />
                  <Text style={[styles.activeText, { color: c.accentText }]}>Active</Text>
                </View>
              ) : null}
            </View>

            {/* Daily Word welcome card */}
            <LinearGradient colors={hero.gradient} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={styles.hero}>
              <Text style={styles.heroGreeting}>Good morning, <Text style={{ fontFamily: "Inter_700Bold" }}>Grace</Text></Text>
              <Text style={[styles.heroLabel, { color: hero.highlight }]}>DAILY WORD</Text>
              <Text style={styles.heroVerse}>"The Lord is my shepherd; I shall not want."</Text>
              <Text style={[styles.heroRef, { color: hero.highlight }]}>— Psalm 23:1</Text>
            </LinearGradient>

            {/* Cards */}
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <View style={[styles.cardBadge, { backgroundColor: c.accentSurface }]}>
                <Ionicons name="school-outline" size={16} color={c.accentText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: c.textPrimary }]}>Kingdom School</Text>
                <Text style={[styles.cardSub, { color: c.textSecondary }]}>Module 2 · Lesson 4</Text>
                <View style={[styles.track, { backgroundColor: c.progressTrack }]}>
                  <View style={[styles.fill, { backgroundColor: c.progressFill }]} />
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color={c.textMuted} />
            </View>
            <View style={[styles.card, { backgroundColor: c.surfaceElevated, borderColor: c.border }]}>
              <View style={[styles.cardBadge, { backgroundColor: c.accentSurface }]}>
                <Ionicons name="chatbubbles-outline" size={16} color={c.accentText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: c.textPrimary }]}>Lydia</Text>
                <Text style={[styles.cardSub, { color: c.textSecondary }]} numberOfLines={1}>Praying for you today 🙏</Text>
              </View>
              <Text style={[styles.time, { color: c.textMuted }]}>9:41</Text>
            </View>

            {/* Form field */}
            <View style={[styles.input, { backgroundColor: c.inputBackground, borderColor: c.inputBorder }]}>
              <Ionicons name="search" size={14} color={c.inputPlaceholder} />
              <Text style={{ color: c.inputPlaceholder, fontSize: 13, fontFamily: "Inter_400Regular" }}>Search the Bible…</Text>
            </View>

            {/* Messages */}
            <View style={styles.row}>
              <View style={[styles.badge, { borderColor: c.success }]}><Text style={[styles.badgeText, { color: c.success }]}>Saved</Text></View>
              <View style={[styles.badge, { borderColor: c.warning }]}><Text style={[styles.badgeText, { color: c.warning }]}>Waiting</Text></View>
              <View style={[styles.badge, { borderColor: c.error }]}><Text style={[styles.badgeText, { color: c.error }]}>Failed</Text></View>
            </View>

            {/* Buttons */}
            <View style={styles.row}>
              <View style={[styles.mockBtn, { backgroundColor: c.buttonPrimaryBackground }]}>
                <Text style={[styles.mockBtnText, { color: c.buttonPrimaryText }]}>Continue</Text>
              </View>
              <View style={[styles.mockBtn, { backgroundColor: c.buttonSecondaryBackground }]}>
                <Text style={[styles.mockBtnText, { color: c.buttonSecondaryText }]}>Later</Text>
              </View>
            </View>

            {/* Tab bar */}
            <View style={[styles.navMock, { backgroundColor: c.navigationBackground, borderColor: c.border }]}>
              {[
                { icon: "home" as const, label: "Home", active: true },
                { icon: "school-outline" as const, label: "Learning", active: false },
                { icon: "book-outline" as const, label: "Bible", active: false },
                { icon: "chatbubbles-outline" as const, label: "Messages", active: false },
              ].map((t) => (
                <View key={t.label} style={styles.navItem}>
                  <Ionicons name={t.icon} size={16} color={t.active ? c.navigationActive : c.navigationInactive} />
                  <Text style={[styles.navLabel, { color: t.active ? c.navigationActive : c.navigationInactive }]} numberOfLines={1}>{t.label}</Text>
                </View>
              ))}
            </View>
          </ScrollView>

          <View style={[styles.actions, { borderTopColor: c.border }]}>
            <TouchableOpacity style={[styles.actionBtn, styles.cancelBtn, { borderColor: c.border }]} onPress={onCancel} accessibilityRole="button" accessibilityLabel={isActive ? "Close" : "Cancel"}>
              <Text style={[styles.cancelText, { color: c.textPrimary }]}>{isActive ? "Close" : "Cancel"}</Text>
            </TouchableOpacity>
            {isActive ? (
              <View style={[styles.actionBtn, { backgroundColor: c.accentSurface }]} accessibilityRole="text">
                <Text style={[styles.applyText, { color: c.accentText }]}>Already active</Text>
              </View>
            ) : (
              <TouchableOpacity style={[styles.actionBtn, { backgroundColor: c.buttonPrimaryBackground }]} onPress={onApply} accessibilityRole="button" accessibilityLabel={`Apply ${style.name} theme`}>
                <Text style={[styles.applyText, { color: c.buttonPrimaryText }]}>Apply Theme</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: 16 },
  sheet: { width: "100%", maxWidth: 400, borderRadius: 22, borderWidth: 1, overflow: "hidden" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontSize: 20, fontFamily: "Inter_700Bold" },
  personality: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  activePill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  activeText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  hero: { borderRadius: 16, padding: 14, gap: 4 },
  heroGreeting: { color: "#FFFFFF", fontSize: 15, fontFamily: "Inter_500Medium", marginBottom: 6 },
  heroLabel: { fontSize: 10, letterSpacing: 0.8, fontFamily: "Inter_700Bold" },
  heroVerse: { color: "rgba(255,255,255,0.92)", fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular" },
  heroRef: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  card: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1, padding: 12 },
  cardBadge: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  cardSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  time: { fontSize: 11, fontFamily: "Inter_400Regular" },
  track: { height: 5, borderRadius: 3, marginTop: 7, overflow: "hidden" },
  fill: { width: "62%", height: 5, borderRadius: 3 },
  input: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, height: 42 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  mockBtn: { flex: 1, height: 42, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  mockBtnText: { fontSize: 14, fontFamily: "Inter_700Bold" },
  navMock: { flexDirection: "row", borderRadius: 14, borderWidth: 1, paddingVertical: 8, justifyContent: "space-around" },
  navItem: { alignItems: "center", gap: 3, flex: 1 },
  navLabel: { fontSize: 10, fontFamily: "Inter_500Medium" },
  actions: { flexDirection: "row", gap: 10, padding: 14, borderTopWidth: 1 },
  actionBtn: { flex: 1, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  cancelBtn: { borderWidth: 1, backgroundColor: "transparent" },
  cancelText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  applyText: { fontSize: 14, fontFamily: "Inter_700Bold" },
});
