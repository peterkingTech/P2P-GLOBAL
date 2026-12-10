import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator, Modal, KeyboardAvoidingView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/lib/apiClient";
import colors from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";

import { useSheetWidth } from "@/hooks/useLayout";
import { AppButton } from "@/components/ui";
import { useMessagePlaceholder } from "@/lib/messagePrivacy";
import TC from "@/constants/colors";
interface PeerGuideRequestModalProps {
  visible: boolean;
  onClose: () => void;
  targetUserId: string;
  targetName: string;
  onSent?: () => void;
}

const MAX_MESSAGE_LENGTH = 500;

// "Choose Someone I Know as My Peer Guide" — a specific, direct ask (source:
// 'direct'), distinct from the algorithmic Smart Match flow
// (app/connect/smart-match.tsx), though both go through the same
// POST /discipleship/request endpoint and p2p_discipleship_links table.
export function PeerGuideRequestModal({ visible, onClose, targetUserId, targetName, onSent }: PeerGuideRequestModalProps) {
  const privacyPlaceholder = useMessagePlaceholder(); // privacy reminder in the empty composer (lib/messagePrivacy)
  const sheetWidth = useSheetWidth();
  const { profile } = useAuth();
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentOk, setSentOk] = useState(false);

  useEffect(() => {
    if (visible) { setMessage(""); setError(null); setSentOk(false); setSending(false); }
  }, [visible]);

  async function handleSend() {
    if (!profile?.id || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiFetch("/discipleship/request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learnerId: profile.id, peerGuideId: targetUserId,
          message: message.trim() || undefined, source: "direct",
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body?.error ?? "Couldn't send this request. Please try again.");
        return;
      }
      setSentOk(true);
      onSent?.();
    } catch {
      setError("Couldn't send this request. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <KeyboardAvoidingView style={[styles.sheet, sheetWidth]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          {sentOk ? (
            <View style={styles.confirmWrap}>
              <Ionicons name="checkmark-circle" size={44} color={colors.accentGreen} />
              <Text style={styles.confirmTitle}>Request sent</Text>
              <Text style={styles.confirmSub}>{targetName} will be notified that you'd like them to be your Peer Guide.</Text>
              <AppButton label="Done" onPress={onClose} style={{ flex: 1 }} />
            </View>
          ) : (
            <>
              <View style={styles.header}>
                <Text style={styles.title}>Ask {targetName} to Be Your Peer Guide?</Text>
                <TouchableOpacity accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close" size={22} color={colors.textDark} />
                </TouchableOpacity>
              </View>

              <Text style={styles.explainer}>
                A Peer Guide walks alongside you through your discipleship journey, encouraging you, helping you stay
                accountable, and growing together in Christ.
              </Text>

              <TextInput
                style={styles.input}
                value={message}
                onChangeText={(t) => setMessage(t.slice(0, MAX_MESSAGE_LENGTH))}
                placeholder={privacyPlaceholder}
                placeholderTextColor={colors.textMuted}
                multiline
              />
              <Text style={styles.charCount}>{message.length}/{MAX_MESSAGE_LENGTH}</Text>

              {error && <Text style={styles.errorText}>{error}</Text>}

              <View style={styles.actionsRow}>
                <AppButton label="Cancel" onPress={onClose} variant="outline" disabled={sending} style={{ flex: 1 }} />
                <AppButton label="Send Request" onPress={handleSend} disabled={sending} loading={sending} style={{ flex: 1 }} />
              </View>
            </>
          )}
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

export default PeerGuideRequestModal;

const styles = themedStyles(() => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.lightCream, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, width: "100%", alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 12 },
  title: { flex: 1, fontSize: 17, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold", lineHeight: 23 },
  explainer: { fontSize: 13, color: colors.textMid, lineHeight: 20, fontFamily: "Inter_400Regular", marginBottom: 16 },
  input: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: colors.textDark, fontFamily: "Inter_400Regular",
    minHeight: 90, textAlignVertical: "top",
  },
  charCount: { fontSize: 11, color: colors.textMuted, fontFamily: "Inter_400Regular", textAlign: "right", marginTop: 4 },
  errorText: { fontSize: 12, color: TC.error!, fontFamily: "Inter_500Medium", marginTop: 10 },
  actionsRow: { flexDirection: "row", gap: 10, marginTop: 18 },
  confirmWrap: { alignItems: "center", paddingVertical: 30, gap: 10 },
  confirmTitle: { fontSize: 17, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  confirmSub: { fontSize: 13, color: colors.textMid, textAlign: "center", fontFamily: "Inter_400Regular", paddingHorizontal: 20, marginBottom: 10 },
}));