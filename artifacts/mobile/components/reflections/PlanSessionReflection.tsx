// A Learning Plan session's reflection (owner 2026-12-09): the session's reflection prompt, a place to write an answer
// (saved to the person's own Journal, private by default), and the writer's choice to share it with a group.
// Saving never completes the session and is never evaluated.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, TextInput } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton } from "@/components/ui";
import ReflectionShareChoice, { SavedReflectionShare } from "@/components/reflections/ReflectionShareChoice";
import { myPlanSessionReflection, savePlanSessionReflection, type Sharing } from "@/lib/reflectionSharingApi";

export default function PlanSessionReflection({ sessionId, prompt }: { sessionId: string; prompt: string }) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [saved, setSaved] = useState<{ id: string; content: string; savedAt: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [sharing, setSharingChoice] = useState<Sharing>({ audience: "private" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    myPlanSessionReflection(sessionId).then((r) => {
      setAvailable(r.available);
      if (r.reflection) { setSaved(r.reflection); setSharingChoice(r.reflection.sharing); }
    }, () => setAvailable(false));
  }, [sessionId]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!text.trim()) return;
    if (sharing.audience !== "private" && !sharing.groupId) { setMessage(t("reflShare.pickGroup", { defaultValue: "Choose which group to share with, or keep it to yourself." })); return; }
    setBusy(true); setMessage(null);
    try {
      const r = await savePlanSessionReflection(sessionId, text.trim(), sharing);
      setSaved({ id: r.id, content: text.trim(), savedAt: new Date().toISOString() }); setSharingChoice(r.sharing);
      setEditing(false); setText("");
      setMessage(t("planReflection.saved", { defaultValue: "Saved to your Journal." }));
    } catch (e) { setMessage((e as Error)?.message || t("planReflection.failed", { defaultValue: "We couldn't save your reflection." })); }
    finally { setBusy(false); }
  };

  return (
    <View style={s.card}>
      <Text style={s.label}>{t("p2pPlans.session.reflection", { defaultValue: "Reflection" })}</Text>
      <Text style={s.body}>{prompt}</Text>
      {available === false ? null : saved && !editing ? (
        <View style={{ gap: 6 }}>
          <View style={s.answer}><Text style={s.answerText}>{saved.content}</Text></View>
          <AppButton size="sm" variant="tertiary" icon="create-outline" label={t("planReflection.writeAgain", { defaultValue: "Write a new reflection" })}
            onPress={() => { setEditing(true); setText(saved.content); }} />
          {/* The writer's choice for this saved reflection — changes apply at once. */}
          <SavedReflectionShare key={saved.id} kind="journal" sourceId={saved.id} />
        </View>
      ) : available ? (
        <View style={{ gap: 8 }}>
          <TextInput value={text} onChangeText={setText} multiline maxLength={10000} style={s.input} textAlignVertical="top"
            placeholder={t("planReflection.placeholder", { defaultValue: "Write your reflection…" })} placeholderTextColor={c.textMuted}
            accessibilityLabel={t("planReflection.label", { defaultValue: "Your reflection" })} />
          <ReflectionShareChoice value={sharing} onChange={setSharingChoice} />
          <View style={s.row}>
            <AppButton size="sm" icon="checkmark" label={t("planReflection.save", { defaultValue: "Save reflection" })} disabled={!text.trim() || busy} loading={busy} onPress={save} />
            {saved ? <AppButton size="sm" variant="tertiary" label={t("common.cancel", { defaultValue: "Cancel" })} onPress={() => { setEditing(false); setText(""); }} /> : null}
          </View>
        </View>
      ) : null}
      {available !== false ? (
        <View style={s.noteRow}>
          <Ionicons name="lock-closed-outline" size={12} color={c.textMuted} />
          <Text style={s.small}>{t("planReflection.privacy", { defaultValue: "Private unless you choose to share it. It's never evaluated and doesn't complete the session." })}</Text>
        </View>
      ) : null}
      {message ? <Text style={s.notice} accessibilityLiveRegion="polite">{message}</Text> : null}
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    card: { padding: 14, gap: 8, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    label: { fontSize: 11.5, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4 },
    body: { fontSize: 14.5, color: c.textDark, fontFamily: "Inter_400Regular", lineHeight: 21 },
    small: { flex: 1, fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 16 },
    notice: { fontSize: 13, color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
    input: { minHeight: 110, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.lightCream, padding: 12, color: c.textDark, fontFamily: "Inter_400Regular", fontSize: 14.5 },
    answer: { padding: 12, borderRadius: 12, backgroundColor: c.cardBeige },
    answerText: { fontSize: 14.5, color: c.textDark, fontFamily: "Inter_400Regular", lineHeight: 21 },
    row: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
    noteRow: { flexDirection: "row", gap: 6, alignItems: "center" },
  });
}
