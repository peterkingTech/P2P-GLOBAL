import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Modal, StyleSheet, Share, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { useSheetWidth } from "@/hooks/useLayout";
import type { QrSpec } from "@/lib/qrLinks";
import { AppButton, IconButton } from "@/components/ui";
import TC from "@/constants/colors";

interface Props {
  spec: QrSpec | null;
  visible: boolean;
  onClose(): void;
  /** Small picture in the middle of the code: the member's photo on "My QR code", the app logo on
   *  "Share P2P Global". Given the badge's size in points. With a badge the code uses the highest error
   *  correction (H, ~30% recoverable); the badge covers about 5% of it, so it still scans. */
  centerBadge?: (size: number) => React.ReactNode;
}

// One QR presentation for profiles, Circles and app sharing (lib/qrLinks.ts
// decides what goes in each code). The code is always black on white with a
// quiet zone; medium error correction, or high when a small centre badge
// (photo or logo) sits over the middle, so it scans in any theme. "Enlarge" fills the screen for scanning across a room.
// Copy and Share send the same link the code contains.
export function QrShareSheet({ spec, visible, onClose, centerBadge }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const insets = useSafeAreaInsets();
  const sheetWidth = useSheetWidth();
  const { width, height } = useWindowDimensions();
  const [enlarged, setEnlarged] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => { if (!visible) { setEnlarged(false); setCopied(false); } }, [visible]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  if (!spec) return null;
  const size = enlarged ? Math.min(width - 48, height - 260, 420) : Math.min(width - 120, 240);
  const badge = Math.round(size * 0.2);

  async function copy() {
    if (!spec) return;
    try { await Clipboard.setStringAsync(spec.url); setCopied(true); } catch { /* clipboard unavailable */ }
  }
  async function share() {
    if (!spec) return;
    try { await Share.share({ title: spec.title, message: spec.shareMessage }); } catch { /* dismissed */ }
  }

  const code = (
    <View style={styles.qrCard} accessible accessibilityRole="image" accessibilityLabel={`QR code. ${spec.caption}`}>
      <QRCode value={spec.url} size={size} color="#000000" backgroundColor="#FFFFFF" ecl={centerBadge ? "H" : "M"} quietZone={12} />
      {centerBadge ? (
        <View style={styles.badgeLayer} pointerEvents="none">
          <View style={[styles.badge, { width: badge + 8, height: badge + 8, borderRadius: (badge + 8) / 2 }]}>{centerBadge(badge)}</View>
        </View>
      ) : null}
    </View>
  );

  return (
    <Modal visible={visible} transparent={!enlarged} animationType="slide" onRequestClose={enlarged ? () => setEnlarged(false) : onClose}>
      {enlarged ? (
        <View style={[styles.full, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}>
          <Text style={styles.fullTitle} numberOfLines={2}>{spec.title}</Text>
          <Text style={styles.caption}>{spec.caption}</Text>
          <View style={styles.fullCode}>{code}</View>
          <AppButton label="Done" onPress={() => setEnlarged(false)} icon="contract-outline" accessibilityLabel="Make the QR code smaller" style={{ minWidth: 160 }} />
        </View>
      ) : (
        <View style={styles.overlay}>
          <View style={[styles.sheet, sheetWidth, { paddingBottom: insets.bottom + 16 }]}>
            <View style={styles.header}>
              <Text style={styles.title} numberOfLines={1}>{spec.title}</Text>
              <IconButton icon="close" accessibilityLabel="Close" onPress={onClose} color={colors.textMuted} />
            </View>

            <TouchableOpacity onPress={() => setEnlarged(true)} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel="Enlarge QR code" accessibilityHint="Shows the code full screen for easier scanning">
              {code}
            </TouchableOpacity>
            <Text style={styles.caption}>{spec.caption}</Text>
            <Text style={styles.note}>{spec.note}</Text>
            <Text style={styles.link} numberOfLines={2} selectable>{spec.url}</Text>

            <View style={styles.actions}>
              <AppButton label="Enlarge" onPress={() => setEnlarged(true)} variant="outline" icon="expand-outline" accessibilityLabel="Enlarge QR code" style={{ flex: 1 }} />
              <AppButton label={copied ? "Copied" : "Copy link"} onPress={copy} variant="outline" icon={copied ? "checkmark" : "copy-outline"} accessibilityLabel={copied ? "Link copied" : "Copy link"} style={{ flex: 1 }} />
              <AppButton label="Share" onPress={share} icon="share-outline" accessibilityLabel="Share link" style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      )}
    </Modal>
  );
}

export default QrShareSheet;

const makeStyles = (c: AppColors) =>
  StyleSheet.create({
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
    sheet: { backgroundColor: c.lightCream, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 12, alignItems: "center", width: "100%", alignSelf: "center" },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", marginBottom: 12 },
    title: { flex: 1, fontSize: 17, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    qrCard: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 12, borderWidth: 1, borderColor: c.borderBeige, alignItems: "center" },
    badgeLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
    badge: { backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", overflow: "hidden" },
    caption: { fontSize: 15, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold", marginTop: 14, textAlign: "center" },
    note: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 6, textAlign: "center", lineHeight: 17, paddingHorizontal: 8 },
    link: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 10, textAlign: "center" },
    actions: { flexDirection: "row", gap: 8, marginTop: 16, width: "100%" },
    full: { flex: 1, backgroundColor: c.lightCream, alignItems: "center", paddingHorizontal: 16 },
    fullTitle: { fontSize: 20, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", textAlign: "center" },
    fullCode: { flex: 1, alignItems: "center", justifyContent: "center" },
  });
