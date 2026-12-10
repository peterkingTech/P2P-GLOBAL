// What the plan is about — several Scriptures and subjects as ONE learning objective (owner brief 2026-12-08 §2).
// Add passages (from the Bible reader or typed) and subjects (topics, people, doctrines, concepts) one after another;
// remove or edit any of them; the same passage or subject is never added twice. The builder keeps the list across
// steps and the organiser treats everything here together (never as separate plans).
import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton } from "@/components/ui";
import { parseReference, passageText } from "@/lib/studyPlansUi";
import { selectionKey, type Selection } from "@/lib/planOrganiserApi";

export const selectionText = (s: Selection) => (s.kind === "passage" ? passageText(s) : s.label);
export const sameSelection = (a: Selection, b: Selection) => selectionKey(a, passageText) === selectionKey(b, passageText);

export default function FocusSelections({ value, onChange, onPickPassage }: {
  value: Selection[]; onChange: (next: Selection[]) => void;
  /** Open the Bible reader to choose a passage: a new one (null) or to replace the one at this index. */
  onPickPassage: (index: number | null) => void;
}) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [ref, setRef] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const add = (x: Selection) => {
    if (value.some((y) => sameSelection(x, y))) { setMessage(t("plansSelections.duplicate", { defaultValue: "“{{item}}” is already in your plan.", item: selectionText(x) })); return false; }
    if (value.length >= 20) { setMessage(t("plansSelections.limit", { defaultValue: "A plan can hold up to 20 Scriptures and subjects." })); return false; }
    onChange([...value, x]); setMessage(null); return true;
  };
  const addPassage = () => {
    const p = parseReference(ref);
    if (!p) { setMessage(t("p2pPlans.builder.badReference")); return; }
    if (add({ kind: "passage", ...p })) setRef("");
  };
  const addSubject = () => {
    const label = subject.replace(/\s+/g, " ").trim().slice(0, 120);
    if (label.length < 2) return;
    if (add({ kind: "subject", label })) setSubject("");
  };
  const remove = (i: number) => { onChange(value.filter((_, k) => k !== i)); setMessage(null); };
  const edit = (i: number) => {
    const x = value[i];
    if (x.kind === "passage") { onPickPassage(i); return; }
    setSubject(x.label); remove(i); // back into the box to change it; Add puts it back
  };

  const passages = value.map((x, i) => ({ x, i })).filter((e) => e.x.kind === "passage");
  const subjects = value.map((x, i) => ({ x, i })).filter((e) => e.x.kind === "subject");
  const Item = ({ x, i }: { x: Selection; i: number }) => (
    <View style={s.item}>
      <Ionicons name={x.kind === "passage" ? "book-outline" : "bulb-outline"} size={16} color={x.kind === "passage" ? c.accentGreen : c.amber} />
      <Text style={s.itemText} numberOfLines={2}>{selectionText(x)}</Text>
      <TouchableOpacity onPress={() => edit(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("plansSelections.edit", { defaultValue: "Change {{item}}", item: selectionText(x) })} style={s.iconHit}>
        <Ionicons name="create-outline" size={18} color={c.textMid} />
      </TouchableOpacity>
      <TouchableOpacity onPress={() => remove(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("plansSelections.remove", { defaultValue: "Remove {{item}}", item: selectionText(x) })} style={s.iconHit}>
        <Ionicons name="close-circle" size={20} color={c.textMuted} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={s.box}>
      <Text style={s.label}>{t("plansSelections.title", { defaultValue: "Scriptures and subjects (optional)" })}</Text>
      <Text style={s.hint}>{t("plansSelections.hint", { defaultValue: "Add as many as you like — they're studied together as one plan." })}</Text>

      {passages.length ? (
        <View style={{ gap: 6 }}>
          <Text style={s.group}>{t("plansSelections.scriptures", { defaultValue: "Scriptures" })} · {passages.length}</Text>
          {passages.map((e) => <Item key={`p${e.i}`} x={e.x} i={e.i} />)}
        </View>
      ) : null}
      {subjects.length ? (
        <View style={{ gap: 6 }}>
          <Text style={s.group}>{t("plansSelections.subjects", { defaultValue: "Subjects" })} · {subjects.length}</Text>
          {subjects.map((e) => <Item key={`s${e.i}`} x={e.x} i={e.i} />)}
        </View>
      ) : null}

      <View style={s.row}>
        <TextInput value={ref} onChangeText={(v) => { setRef(v); setMessage(null); }} onSubmitEditing={addPassage} placeholder={t("plansSelections.passagePlaceholder", { defaultValue: "A passage, e.g. Romans 14:17" })}
          placeholderTextColor={c.textMuted} style={[s.input, { flex: 1 }]} accessibilityLabel={t("p2pPlans.builder.typeReference")} returnKeyType="done" />
        <AppButton size="sm" variant="secondary" icon="add" label={t("p2pPlans.builder.add")} onPress={addPassage} disabled={!ref.trim()} />
      </View>
      <AppButton size="sm" variant="tertiary" icon="book-outline" label={t("plansSelections.fromBible", { defaultValue: "Choose a passage in the Bible" })} onPress={() => onPickPassage(null)} />
      <View style={s.row}>
        <TextInput value={subject} onChangeText={(v) => { setSubject(v.slice(0, 120)); setMessage(null); }} onSubmitEditing={addSubject} placeholder={t("plansSelections.subjectPlaceholder", { defaultValue: "A subject, person or doctrine, e.g. The image of God" })}
          placeholderTextColor={c.textMuted} style={[s.input, { flex: 1 }]} accessibilityLabel={t("plansSelections.subjectLabel", { defaultValue: "Add a subject" })} returnKeyType="done" />
        <AppButton size="sm" variant="secondary" icon="add" label={t("p2pPlans.builder.add")} onPress={addSubject} disabled={subject.trim().length < 2} />
      </View>
      {message ? <Text style={s.message} accessibilityLiveRegion="polite">{message}</Text> : null}
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    box: { gap: 8 },
    label: { fontSize: 11.5, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 6 },
    hint: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
    group: { fontSize: 12, color: c.textMid, fontFamily: "Inter_700Bold", marginTop: 2 },
    item: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, minHeight: 44 },
    itemText: { flex: 1, fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    iconHit: { minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" },
    row: { flexDirection: "row", gap: 8, alignItems: "center" },
    input: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, paddingHorizontal: 12, color: c.textDark, fontFamily: "Inter_400Regular", fontSize: 14 },
    message: { fontSize: 13, color: c.amber, fontFamily: "Inter_600SemiBold" },
  });
}
