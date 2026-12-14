import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity, TextInput, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { FEEDBACK_CATEGORIES, LEVEL_LABEL, sendFeedback } from "@/lib/contentReviewApi";

// Content Review feedback form (brief 2026-12-14 §12–13). Points at a category, plan/course, module, lesson or one
// lesson section; the reviewer can paste the exact passage. Only the category is pre-set — every text field is
// optional, but at least one must say something. Saving never changes the lesson.

export interface FeedbackTarget { level: "category" | "curriculum" | "module" | "lesson"; id: string; title: string; lessonId?: string | null }

export default function FeedbackSheet({ visible, reviewId, target, sections, onClose, onSaved }: {
  visible: boolean; reviewId: string; target: FeedbackTarget | null;
  /** Lesson sections the reviewer can point at (lesson feedback only). */
  sections?: { id: string; title: string | null; content?: string | null }[];
  onClose: () => void; onSaved?: () => void;
}) {
  const { colors } = useTheme();
  const s = makeStyles(colors);
  const insets = useSafeAreaInsets();
  const [category, setCategory] = useState("other");
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [quoted, setQuoted] = useState("");
  const [description, setDescription] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [comments, setComments] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (visible) { setCategory("other"); setSectionId(null); setQuoted(""); setDescription(""); setSuggestion(""); setComments(""); setError(null); } }, [visible, target?.id]);
  if (!target) return null;
  const canSave = !!(description.trim() || suggestion.trim() || comments.trim()) && !busy;

  const save = async () => {
    if (!canSave) { setError("Write what you noticed, or suggest a correction."); return; }
    setBusy(true); setError(null);
    try {
      await sendFeedback(reviewId, {
        level: target.level, targetId: target.id, lessonId: target.level === "lesson" ? target.lessonId ?? target.id : null,
        sectionId, quotedText: quoted.trim() || undefined, category,
        description: description.trim() || undefined, suggestion: suggestion.trim() || undefined, comments: comments.trim() || undefined,
      });
      onSaved?.(); onClose();
    } catch (e: any) { setError(e?.message || "The feedback couldn't be saved."); }
    finally { setBusy(false); }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close feedback" />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 14 }]}>
        <View style={s.head}>
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>Feedback on this {LEVEL_LABEL[target.level]?.toLowerCase() ?? "item"}</Text>
            <Text style={s.title} numberOfLines={2}>{target.title}</Text>
          </View>
          <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={22} color={colors.textDark} /></TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
          <Text style={s.label}>Type of feedback</Text>
          <View style={s.wrap}>
            {FEEDBACK_CATEGORIES.map((c) => (
              <TouchableOpacity key={c.key} onPress={() => setCategory(c.key)} style={[s.chip, category === c.key && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: category === c.key }}>
                <Text style={[s.chipText, category === c.key && s.chipTextOn]}>{c.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {target.level === "lesson" && sections?.length ? (
            <>
              <Text style={s.label}>Which part? (optional)</Text>
              <View style={s.wrap}>
                <TouchableOpacity onPress={() => setSectionId(null)} style={[s.chip, !sectionId && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: !sectionId }}><Text style={[s.chipText, !sectionId && s.chipTextOn]}>Whole lesson</Text></TouchableOpacity>
                {sections.map((sec, i) => (
                  <TouchableOpacity key={sec.id} onPress={() => setSectionId(sec.id)} style={[s.chip, sectionId === sec.id && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: sectionId === sec.id }}>
                    <Text style={[s.chipText, sectionId === sec.id && s.chipTextOn]} numberOfLines={1}>{sec.title || `Section ${i + 1}`}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          ) : null}
          <Field s={s} colors={colors} label="The exact words (optional)" value={quoted} onChange={setQuoted} placeholder="Paste or type the passage you mean" />
          <Field s={s} colors={colors} label="What's the issue?" value={description} onChange={setDescription} placeholder="Describe what needs attention" multiline />
          <Field s={s} colors={colors} label="Suggested correction (optional)" value={suggestion} onChange={setSuggestion} placeholder="How it could read instead" multiline />
          <Field s={s} colors={colors} label="Anything else (optional)" value={comments} onChange={setComments} placeholder="Other comments" multiline />
          <Text style={s.help}>Your feedback goes to P2P's content team. It never changes the lesson — they decide what to update.</Text>
          {error ? <Text style={s.error}>{error}</Text> : null}
        </ScrollView>
        <TouchableOpacity onPress={save} disabled={busy} style={[s.primary, !canSave && { opacity: 0.55 }]} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>Send feedback</Text>}
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

function Field({ s, colors, label, value, onChange, placeholder, multiline }: { s: ReturnType<typeof makeStyles>; colors: AppColors; label: string; value: string; onChange: (v: string) => void; placeholder: string; multiline?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.textMuted} multiline={multiline} maxLength={4000}
        style={[s.input, multiline && { minHeight: 84, textAlignVertical: "top" }]} accessibilityLabel={label} />
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" },
    sheet: { position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "90%", padding: 16, gap: 12, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: c.card, alignSelf: "center", width: "100%", maxWidth: 720 },
    head: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
    kicker: { fontSize: 11.5, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6 },
    title: { fontSize: 17, color: c.textDark, fontFamily: "Inter_700Bold", marginTop: 2 },
    label: { fontSize: 13, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    help: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 18 },
    error: { fontSize: 13, color: c.error ?? "#D14343", fontFamily: "Inter_600SemiBold" },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    chip: { minHeight: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: c.borderBeige, justifyContent: "center", maxWidth: "100%" },
    chipOn: { borderColor: c.accentGreen, backgroundColor: withAlpha(c.accentGreen, 0.12) },
    chipText: { fontSize: 13, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    chipTextOn: { color: c.accentText ?? c.accentGreen },
    input: { borderWidth: 1, borderColor: c.borderBeige, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: c.textDark, backgroundColor: c.lightCream, fontFamily: "Inter_400Regular" },
    primary: { minHeight: 48, borderRadius: 12, backgroundColor: c.accentGreen, alignItems: "center", justifyContent: "center" },
    primaryText: { color: "#FFFFFF", fontSize: 15.5, fontFamily: "Inter_700Bold" },
  });
}
