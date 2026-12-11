import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Modal, TouchableOpacity, Pressable, ActivityIndicator, Animated } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { useSheetWidth } from "@/hooks/useLayout";
import { removalCopy, type ChatRemovalMode } from "@/lib/chatRemovalRules";

// Chat options (owner 2026-12-11 "Delete Chat like modern WhatsApp"): one sheet for every platform — long press or
// swipe → "More" on phones, the ⋯ button on web and tablets. Delete and Clear always ask first, inside the same sheet,
// with the owner's wording; nothing happens until "Delete Chat" / "Clear Chat" is pressed.

export interface ChatOption { key: string; label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }

export function ChatOptionsSheet({
  visible, title, isGroup, options, canRemove, initialConfirm, onRemove, onClose,
}: {
  visible: boolean;
  title: string;
  isGroup: boolean;
  /** Ordinary options (pin, favourite, group info…), shown above Clear/Delete. */
  options: ChatOption[];
  /** false until the server supports Delete/Clear chat (migration 271), or for support threads. */
  canRemove: boolean;
  /** Open straight on a confirmation (the swipe "Delete" button). */
  initialConfirm?: ChatRemovalMode | null;
  /** Runs the removal; returns an error message or null. */
  onRemove: (mode: ChatRemovalMode) => Promise<string | null>;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const s = makeStyles(colors);
  const sheetWidth = useSheetWidth();
  const [confirm, setConfirm] = useState<ChatRemovalMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (visible) { setConfirm(initialConfirm ?? null); setError(null); setBusy(false); } }, [visible, initialConfirm]);

  const copy = confirm ? removalCopy(confirm, isGroup) : null;
  const run = async () => {
    if (!confirm) return;
    setBusy(true); setError(null);
    const err = await onRemove(confirm);
    setBusy(false);
    if (err) setError(err); else onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={busy ? undefined : onClose} accessibilityLabel="Close" accessibilityRole="button">
        <Pressable style={[s.sheet, sheetWidth]} onPress={() => {}} accessible={false}>
          {copy ? (
            <View style={s.confirmBox} accessibilityViewIsModal>
              <View style={s.confirmIcon}><Ionicons name={confirm === "delete" ? "trash-outline" : "remove-circle-outline"} size={22} color={colors.error ?? "#C62828"} /></View>
              <Text style={s.confirmTitle} accessibilityRole="header">{copy.title}</Text>
              <Text style={s.confirmText}>{copy.message}</Text>
              {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
              <View style={s.confirmRow}>
                <TouchableOpacity style={[s.btn, s.btnCancel]} onPress={() => (initialConfirm ? onClose() : setConfirm(null))} disabled={busy}
                  accessibilityRole="button" accessibilityLabel="Cancel">
                  <Text style={s.btnCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.btn, s.btnDanger, busy && { opacity: 0.7 }]} onPress={run} disabled={busy}
                  accessibilityRole="button" accessibilityLabel={copy.confirm}>
                  {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnDangerText}>{copy.confirm}</Text>}
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View>
              <Text style={s.title} numberOfLines={1}>{title}</Text>
              {options.map((o) => (
                <TouchableOpacity key={o.key} style={s.item} onPress={() => { onClose(); o.onPress(); }} accessibilityRole="button" accessibilityLabel={o.label}>
                  <Ionicons name={o.icon} size={20} color={colors.textDark} />
                  <Text style={s.itemText}>{o.label}</Text>
                </TouchableOpacity>
              ))}
              {canRemove ? (<>
                <TouchableOpacity style={s.item} onPress={() => setConfirm("clear")} accessibilityRole="button" accessibilityLabel="Clear chat"
                  accessibilityHint="Removes the messages from your view only; the chat stays in your list">
                  <Ionicons name="remove-circle-outline" size={20} color={colors.textDark} />
                  <Text style={s.itemText}>Clear chat</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.item} onPress={() => setConfirm("delete")} accessibilityRole="button" accessibilityLabel="Delete chat"
                  accessibilityHint={isGroup ? "Removes the group chat from your list; you stay in the group" : "Removes the chat from your list only"}>
                  <Ionicons name="trash-outline" size={20} color={colors.error ?? "#C62828"} />
                  <Text style={[s.itemText, s.danger]}>Delete chat</Text>
                </TouchableOpacity>
              </>) : null}
              {isGroup ? <Text style={s.note}>Deleting the chat keeps you in the group. To leave the group, open Group info.</Text> : null}
              <TouchableOpacity style={[s.item, s.cancelItem]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel">
                <Text style={[s.itemText, s.cancelText]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A short confirmation at the bottom of the screen ("Chat deleted"). */
export function ChatToast({ message, onHide }: { message: string | null; onHide: () => void }) {
  const { colors } = useTheme();
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!message) return;
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    const t = setTimeout(() => Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(onHide), 2400);
    return () => clearTimeout(t);
  }, [message, opacity, onHide]);
  if (!message) return null;
  return (
    <Animated.View pointerEvents="none" style={[toastStyles.wrap, { opacity }]} accessibilityLiveRegion="polite">
      <View style={[toastStyles.toast, { backgroundColor: colors.textDark }]}>
        <Ionicons name="checkmark-circle" size={18} color={colors.lightCream} />
        <Text style={[toastStyles.text, { color: colors.lightCream }]} accessibilityRole="alert">{message}</Text>
      </View>
    </Animated.View>
  );
}

const toastStyles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 110, alignItems: "center" },
  toast: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 22 },
  text: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
});

function makeStyles(c: AppColors) {
  const danger = c.error ?? "#C62828";
  // The filled Delete button carries white text: a deep red that keeps it readable (≥ 4.5:1) in every theme.
  const dangerFill = "#B42318";
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end", alignItems: "center" },
    sheet: { width: "100%", alignSelf: "center", backgroundColor: c.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, paddingBottom: 26, paddingHorizontal: 8 },
    title: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_600SemiBold", textAlign: "center", paddingVertical: 10, paddingHorizontal: 16 },
    item: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 16, borderRadius: 12 },
    itemText: { fontSize: 16, color: c.textDark, fontFamily: "Inter_500Medium" },
    danger: { color: danger, fontFamily: "Inter_600SemiBold" },
    note: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", paddingHorizontal: 16, paddingVertical: 6, lineHeight: 18 },
    cancelItem: { justifyContent: "center", marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderBeige, borderRadius: 0 },
    cancelText: { color: c.textMid, fontFamily: "Inter_600SemiBold" },
    confirmBox: { paddingHorizontal: 18, paddingTop: 12, gap: 10, alignItems: "center" },
    confirmIcon: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: c.lightCream },
    confirmTitle: { fontSize: 18, color: c.textDark, fontFamily: "Inter_700Bold", textAlign: "center" },
    confirmText: { fontSize: 14.5, color: c.textMid, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 21 },
    error: { fontSize: 13, color: danger, fontFamily: "Inter_500Medium", textAlign: "center" },
    confirmRow: { flexDirection: "row", gap: 10, marginTop: 8, alignSelf: "stretch" },
    btn: { flex: 1, minHeight: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
    btnCancel: { backgroundColor: c.lightCream, borderWidth: 1, borderColor: c.borderBeige },
    btnCancelText: { fontSize: 15, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    btnDanger: { backgroundColor: dangerFill },
    btnDangerText: { fontSize: 15, color: "#fff", fontFamily: "Inter_700Bold" },
  });
}
