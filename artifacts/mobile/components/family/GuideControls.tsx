import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { colors, radii, spacing, type } from "@/lib/togetherTheme";
import type { WorshipMode } from "@/lib/familyApi";
import FamilyIcon, { type FamilyIconName } from "./FamilyIcon";
import { themedStyles } from "@/lib/themedStyles";

interface Props {
  modes: { key: WorshipMode; label: string; icon: FamilyIconName }[];
  currentMode: WorshipMode;
  onChange: (mode: WorshipMode) => void;
}

// The Guide's mode switcher — moves the whole Gathering between Worship,
// Scripture, Prayer Space, Teaching, etc. Visible only to the Guide (the
// caller decides that), so this component only renders the row itself.
export default function GuideControls({ modes, currentMode, onChange }: Props) {
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {modes.map((m) => {
        const active = currentMode === m.key;
        return (
          <TouchableOpacity
            key={m.key}
            style={[styles.btn, active && styles.btnActive]}
            onPress={() => onChange(m.key)}
            accessibilityRole="tab"
            accessibilityLabel={`Switch the Gathering to ${m.label}`}
            accessibilityState={{ selected: active }}
          >
            <FamilyIcon name={m.icon} size={20} active={active} color={active ? colors.light : colors.textSecondary} />
            <Text style={[styles.label, active && styles.labelActive]}>{m.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-around", paddingHorizontal: spacing.sm, paddingTop: spacing.xs },
  btn: {
    alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: spacing.xs, paddingHorizontal: spacing.xs,
    borderRadius: radii.md, minWidth: 44, minHeight: 44,
  },
  btnActive: { backgroundColor: colors.lightSoft },
  label: { color: colors.textSecondary, ...type.micro },
  labelActive: { color: colors.light },
}));
