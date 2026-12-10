import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import FamilyIcon from "./FamilyIcon";
import { colors, radii, spacing, type, MIN_TOUCH_TARGET } from "@/lib/togetherTheme";
import { themedStyles } from "@/lib/themedStyles";

interface Props {
  name: string;
  isGuide: boolean;
  speaking: boolean;
  muted: boolean;
  praying: boolean;
  handUp: boolean;
  canModerate: boolean;
  onLongPress?: () => void;
  onHandUpPress?: () => void;
}

// One person in the Gathering — a soft, rounded card (not a thin
// avatar-only rail entry). "Speaking" is a subtle border tint, not an
// animated ring/wave, per this feature's own long-standing rule against
// copying another product's speaking indicator.
export default function CompanionCard({ name, isGuide, speaking, muted, praying, handUp, canModerate, onLongPress, onHandUpPress }: Props) {
  const initial = name.charAt(0).toUpperCase();
  const statusParts = [isGuide ? "Guide (Host)" : null, praying ? "Praying" : null, muted ? "Microphone muted" : null, handUp ? "Hand raised" : null].filter(Boolean);

  return (
    <TouchableOpacity
      style={[styles.card, speaking && styles.cardSpeaking]}
      onLongPress={onLongPress}
      activeOpacity={canModerate ? 0.7 : 1}
      accessibilityRole="text"
      accessibilityLabel={`${name}${statusParts.length ? `, ${statusParts.join(", ")}` : ""}`}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initial}</Text>
      </View>
      <Text style={styles.name} numberOfLines={1}>{name}{isGuide ? " · Guide (Host)" : ""}</Text>
      <View style={styles.badges}>
        {praying && <FamilyIcon name="prayer" size={12} active color={colors.light} />}
        {muted && <Ionicons name="mic-off" size={11} color={colors.textTertiary} />}
        {handUp && (
          <TouchableOpacity
            onPress={onHandUpPress}
            disabled={!onHandUpPress}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={onHandUpPress ? `Respond to ${name}'s raised hand` : undefined}
          >
            <FamilyIcon name="raiseHand" size={13} active color={colors.light} />
          </TouchableOpacity>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  card: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.surfaceInset, borderRadius: radii.pill,
    paddingHorizontal: spacing.sm, minHeight: MIN_TOUCH_TARGET - 8, maxWidth: 160, borderWidth: 1.5, borderColor: "transparent",
  },
  cardSpeaking: { borderColor: colors.growth },
  avatar: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.growthSoft, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.growth, fontSize: 12, fontFamily: "Inter_700Bold" },
  name: { color: colors.textSecondary, ...type.caption, flexShrink: 1 },
  badges: { flexDirection: "row", alignItems: "center", gap: 4 },
}));
