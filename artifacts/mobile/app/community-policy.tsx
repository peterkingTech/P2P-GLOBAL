import React from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { COMMUNITY_POLICY, COMMUNITY_POLICY_VERSION } from "@/lib/communityPolicy";

// The full P2P Global Community Policy (version 1), opened from group creation and every group's information
// screen. Read-only. (The wording is English until the policy text is translated and legally reviewed.)
export default function CommunityPolicyScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const s = makeStyles(colors);
  const P = COMMUNITY_POLICY;
  return (
    <View style={s.screen}>
      <View style={[s.top, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10} style={s.back} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={colors.textDark} />
        </TouchableOpacity>
        <Text style={s.topTitle} accessibilityRole="header">{P.title}</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={s.reading}>
          <Text style={s.p}>{P.intro}</Text>
          <Text style={s.h}>In every P2P group</Text>
          {P.rules.map((r, i) => (
            <View key={r} style={s.rule}>
              <Text style={s.num}>{i + 1}</Text>
              <Text style={s.ruleText}>{r}</Text>
            </View>
          ))}
          <Text style={s.h}>Money and fundraising</Text>
          <Text style={s.p}>{P.money}</Text>
          <Text style={s.h}>No advertising</Text>
          <Text style={s.p}>{P.ads}</Text>
          <Text style={s.h}>Reporting and enforcement</Text>
          <Text style={s.p}>{P.enforcement}</Text>
          <Text style={s.version}>Version {COMMUNITY_POLICY_VERSION}</Text>
        </View>
      </ScrollView>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    top: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    topTitle: { flex: 1, textAlign: "center", fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold" },
    content: { padding: 20 },
    reading: { width: "100%", maxWidth: 720, alignSelf: "center" },
    h: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7, marginTop: 24, marginBottom: 10 },
    p: { fontSize: 15.5, lineHeight: 24, color: c.textDark, fontFamily: "Inter_400Regular" },
    rule: { flexDirection: "row", gap: 12, paddingVertical: 7 },
    num: { width: 22, fontSize: 14, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold", textAlign: "right" },
    ruleText: { flex: 1, fontSize: 15, lineHeight: 22, color: c.textDark, fontFamily: "Inter_400Regular" },
    version: { marginTop: 28, fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_500Medium" },
  });
}
