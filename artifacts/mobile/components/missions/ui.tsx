import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, TextInput, type TextInputProps, type ViewStyle, type StyleProp } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";

// Small shared pieces for the Missions screens (theme colours only — works in every theme, Light and Dark).

export function useMissionStyles() {
  const { colors } = useTheme();
  return { colors, s: makeStyles(colors) };
}

export function MHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, s } = useMissionStyles();
  return (
    <View style={[s.header, { paddingTop: insets.top + 8 }]}>
      <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace(MISSIONS_ROUTE as any))} hitSlop={10} style={s.headerBtn} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={22} color={colors.textDark} />
      </TouchableOpacity>
      <Text style={s.headerTitle} numberOfLines={1} accessibilityRole="header">{title}</Text>
      <View style={s.headerBtn}>{right}</View>
    </View>
  );
}

export function MField({ label, help, ...props }: TextInputProps & { label: string; help?: string }) {
  const { colors, s } = useMissionStyles();
  return (
    <View style={{ gap: 6, marginTop: 16 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput {...props} style={[s.input, props.multiline && { minHeight: 110, textAlignVertical: "top" }, props.style]} placeholderTextColor={colors.textMuted} accessibilityLabel={label} />
      {help ? <Text style={s.help}>{help}</Text> : null}
    </View>
  );
}

export function MChoice<T extends string>({ label, value, options, onChange, style }: { label?: string; value: T | null; options: { value: T; label: string; help?: string; icon?: string }[]; onChange: (v: T) => void; style?: StyleProp<ViewStyle> }) {
  const { colors, s } = useMissionStyles();
  return (
    <View style={[{ gap: 8, marginTop: 16 }, style]} accessibilityRole="radiogroup">
      {label ? <Text style={s.label}>{label}</Text> : null}
      {options.map((o) => {
        const on = value === o.value;
        return (
          <TouchableOpacity key={o.value} onPress={() => onChange(o.value)} style={[s.option, on && s.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${o.label}${o.help ? `. ${o.help}` : ""}`}>
            {o.icon ? <Ionicons name={o.icon as any} size={20} color={on ? colors.accentGreen : colors.textMuted} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={[s.optionLabel, on && { color: colors.accentText ?? colors.accentGreen }]}>{o.label}</Text>
              {o.help ? <Text style={s.help}>{o.help}</Text> : null}
            </View>
            <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={on ? colors.accentGreen : colors.textMuted} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function MChips<T extends string>({ value, options, onChange }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T | null) => void }) {
  const { s } = useMissionStyles();
  return (
    <View style={s.chips}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <TouchableOpacity key={o.value} onPress={() => onChange(on ? null : o.value)} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function MSection({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) {
  const { s } = useMissionStyles();
  return (
    <View style={{ marginTop: 22 }}>
      <View style={s.sectionHead}><Text style={s.section} accessibilityRole="header">{title}</Text>{right}</View>
      {children}
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    content: { padding: 16, paddingBottom: 60, width: "100%", maxWidth: 720, alignSelf: "center" },
    header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.borderBeige, backgroundColor: c.lightCream },
    headerBtn: { width: 44, height: 40, alignItems: "center", justifyContent: "center" },
    headerTitle: { flex: 1, textAlign: "center", fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold" },
    label: { fontSize: 13, color: c.textDark, fontFamily: "Inter_700Bold" },
    help: { fontSize: 12.5, lineHeight: 17, color: c.textMuted, fontFamily: "Inter_400Regular" },
    input: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, color: c.textDark, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, fontFamily: "Inter_400Regular" },
    option: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    optionOn: { borderColor: c.accentGreen, backgroundColor: withAlpha(c.accentGreen, 0.08) },
    optionLabel: { fontSize: 15, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, justifyContent: "center" },
    chipOn: { borderColor: c.accentGreen, backgroundColor: withAlpha(c.accentGreen, 0.1) },
    chipText: { fontSize: 13, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    chipTextOn: { color: c.accentText ?? c.accentGreen },
    sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
    section: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7 },
    card: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, gap: 6 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    title: { fontSize: 22, lineHeight: 28, color: c.textDark, fontFamily: "Inter_700Bold" },
    text: { fontSize: 14.5, lineHeight: 21, color: c.textMid, fontFamily: "Inter_400Regular" },
    strong: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    muted: { fontSize: 13, lineHeight: 18, color: c.textMuted, fontFamily: "Inter_400Regular" },
    error: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold", marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: withAlpha(c.amber, 0.15) },
    ok: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold", marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: withAlpha(c.accentGreen, 0.12) },
    badge: { alignSelf: "flex-start", fontSize: 11.5, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: withAlpha(c.accentGreen, 0.1) },
    tabRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  });
}
