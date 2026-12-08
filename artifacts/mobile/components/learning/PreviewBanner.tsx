// The "Preview" banner on learner screens showing an unpublished plan or curriculum (lib/contentPreview),
// and the screen shown instead to anyone who can't edit content.
import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import { statusLabel } from "@/lib/contentPreview";

export function PreviewBanner({ status, what, recordsNothing = true }: { status: string | null; what: "plan" | "curriculum" | "module" | "lesson"; recordsNothing?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[s.banner, { borderColor: colors.amber, backgroundColor: `${colors.amber}1F` }]} accessibilityRole="summary"
      accessibilityLabel={`Preview. ${statusLabel(status)}. Learners can't see this ${what} yet.${recordsNothing ? " Nothing you do here is saved." : ""}`}>
      <Ionicons name="eye-outline" size={18} color={colors.amber} />
      <View style={{ flex: 1 }}>
        <Text style={[s.title, { color: colors.textDark }]}>Preview · {statusLabel(status)}</Text>
        <Text style={[s.body, { color: colors.textMid }]}>
          Learners can't see this {what} yet — it appears exactly as they will see it once it's published.
          {recordsNothing ? " Answers, progress and sharing are switched off while previewing." : ""}
        </Text>
      </View>
    </View>
  );
}

/**
 * Leader Preview (owner brief 2026-12-08 §1): a leader reading the complete plan their community uses. Read-only,
 * every lesson open, nothing recorded — clearly different from content editing (Admin) and from taking part.
 */
export function LeaderPreviewBanner({ what, communities }: { what: "plan" | "curriculum" | "lesson"; communities?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[s.banner, { borderColor: colors.accentGreen, backgroundColor: `${colors.accentGreen}14` }]} accessibilityRole="summary"
      accessibilityLabel={`Leader Preview. Read only. You're reading this ${what} as a leader${communities ? ` of ${communities}` : ""}. Nothing is recorded as your progress and nothing can be changed.`}>
      <Ionicons name="book-outline" size={18} color={colors.accentGreen} />
      <View style={{ flex: 1 }}>
        <Text style={[s.title, { color: colors.textDark }]}>Leader Preview · Read only</Text>
        <Text style={[s.body, { color: colors.textMid }]}>
          You're reading the complete {what}{communities ? ` used by ${communities}` : ""} to prepare. Every lesson is open.
          Nothing here counts as your own progress, and the content can't be changed.
        </Text>
      </View>
    </View>
  );
}

/** Instead of the content, for someone who can't edit content (a draft reached by a link). */
export function NotAvailableYet({ onBack, topInset = 0 }: { onBack: () => void; topInset?: number }) {
  const { colors } = useTheme();
  return (
    <View style={[s.blocked, { paddingTop: topInset, backgroundColor: colors.lightCream }]}>
      <Ionicons name="time-outline" size={40} color={colors.textMuted} />
      <Text style={[s.blockedTitle, { color: colors.textDark }]}>Not available yet</Text>
      <Text style={[s.blockedBody, { color: colors.textMuted }]}>This is still being prepared. It will appear here once it's published.</Text>
      <TouchableOpacity accessibilityRole="button" onPress={onBack} style={[s.backBtn, { borderColor: colors.borderBeige }]}>
        <Text style={[s.backText, { color: colors.textDark }]}>Go back</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  banner: { flexDirection: "row", gap: 10, alignItems: "flex-start", borderWidth: 1, borderRadius: 12, padding: 12, marginHorizontal: 16, marginTop: 10 },
  title: { fontSize: 14, fontFamily: "Inter_700Bold", marginBottom: 2 },
  body: { fontSize: 12.5, lineHeight: 18, fontFamily: "Inter_400Regular" },
  blocked: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 10 },
  blockedTitle: { fontSize: 17, fontFamily: "Inter_700Bold", textAlign: "center" },
  blockedBody: { fontSize: 13.5, lineHeight: 19, fontFamily: "Inter_400Regular", textAlign: "center" },
  backBtn: { marginTop: 8, borderWidth: 1, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 8 },
  backText: { fontSize: 13.5, fontFamily: "Inter_600SemiBold" },
});
