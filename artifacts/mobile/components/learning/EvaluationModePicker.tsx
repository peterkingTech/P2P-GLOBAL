// Who evaluates participants' work in a learning community (owner brief 2026-12-08 §2) — one component for
// Families, Churches and Circles. Leaders choose (and can change it later); members see which arrangement applies,
// so everyone knows who can evaluate them. The server enforces it (groupLearning / circles routes, migration 262).
import React, { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";

export type EvaluationMode = "leader" | "peer";

export const EVALUATION_OPTIONS: { mode: EvaluationMode; title: string; body: (group: string) => string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { mode: "leader", title: "Leader-led evaluation", icon: "person-circle-outline",
    body: (group) => `The leader who created this ${group} (and the leaders they appoint) evaluates participants.` },
  { mode: "peer", title: "Peer-to-peer evaluation", icon: "people-circle-outline",
    body: (group) => `Members of this ${group} evaluate one another. No one evaluates their own work.` },
];

/** What a participant sees: who can evaluate their work here. */
export function evaluationSummary(mode: EvaluationMode, group: string): string {
  return mode === "peer"
    ? `In this ${group}, members evaluate one another's work (and the leaders can too). No one evaluates their own.`
    : `In this ${group}, the leader who created it (and the leaders they appoint) evaluates your work.`;
}

export function EvaluationModePicker({ mode, canChange, group, onChange }: {
  mode: EvaluationMode; canChange: boolean; group: "family" | "church" | "circle" | "group";
  /** Saves the choice; throw to show it didn't change. Omit while creating (the parent keeps the value). */
  onChange?: (mode: EvaluationMode) => Promise<void> | void;
}) {
  const { colors: c } = useTheme();
  const [busy, setBusy] = useState<EvaluationMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canChange) {
    return (
      <View style={[s.card, { backgroundColor: c.card, borderColor: c.borderBeige }]} accessibilityRole="summary">
        <View style={s.row}>
          <Ionicons name={mode === "peer" ? "people-circle-outline" : "person-circle-outline"} size={20} color={c.accentGreen} />
          <Text style={[s.heading, { color: c.textDark }]}>Who evaluates your work</Text>
        </View>
        <Text style={[s.body, { color: c.textMid }]}>{evaluationSummary(mode, group)}</Text>
      </View>
    );
  }

  return (
    <View style={[s.card, { backgroundColor: c.card, borderColor: c.borderBeige }]}>
      <Text style={[s.heading, { color: c.textDark }]}>Evaluation</Text>
      <Text style={[s.body, { color: c.textMuted, marginBottom: 6 }]}>Choose who evaluates work done in this {group}. It applies only to this {group}'s learning — personal learning is unchanged. You can change it later; earlier evaluations stay as they are.</Text>
      {EVALUATION_OPTIONS.map((o) => {
        const selected = o.mode === mode;
        return (
          <TouchableOpacity key={o.mode} accessibilityRole="radio" accessibilityState={{ checked: selected, busy: busy === o.mode }}
            accessibilityLabel={`${o.title}. ${o.body(group)}`}
            disabled={!!busy}
            onPress={async () => {
              if (selected || !onChange) { onChange?.(o.mode); return; }
              setBusy(o.mode); setError(null);
              try { await onChange(o.mode); } catch (e: any) { setError(e?.message ?? "Couldn't change it. Please try again."); } finally { setBusy(null); }
            }}
            style={[s.option, { borderColor: selected ? c.accentGreen : c.borderBeige, backgroundColor: selected ? `${c.accentGreen}12` : "transparent" }]}>
            <Ionicons name={o.icon} size={22} color={selected ? c.accentGreen : c.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={[s.optionTitle, { color: c.textDark }]}>{o.title}</Text>
              <Text style={[s.body, { color: c.textMid }]}>{o.body(group)}</Text>
            </View>
            {busy === o.mode ? <ActivityIndicator color={c.accentGreen} /> : <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20} color={selected ? c.accentGreen : c.textMuted} />}
          </TouchableOpacity>
        );
      })}
      {error ? <Text style={[s.body, { color: "#B42318" }]}>{error}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  heading: { fontSize: 15, fontFamily: "Inter_700Bold" },
  body: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_400Regular" },
  option: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 56 },
  optionTitle: { fontSize: 14, fontFamily: "Inter_700Bold", marginBottom: 2 },
});
