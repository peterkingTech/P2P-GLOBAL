import React, { useRef, useEffect } from "react";
import { View, Text, StyleSheet, Modal, TouchableOpacity, TextInput, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { MessageContext, SharedMediaProvider, WorshipMessage, WorshipScripture } from "@/lib/familyApi";
import { formatScriptureReference } from "@/lib/familyApi";
import FamilyIcon, { type FamilyIconName } from "./FamilyIcon";

import { useSheetWidth } from "@/hooks/useLayout";
import { formatTimeOfDay } from "@/lib/timeFormat";
import { useMessagePlaceholder } from "@/lib/messagePrivacy";
import TC from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";
const CHIP_ICON = "rgba(255,255,255,0.7)";

interface Props {
  visible: boolean;
  onClose: () => void;
  messages: WorshipMessage[];
  myUserId: string | undefined;
  draft: string;
  onChangeDraft: (v: string) => void;
  onSend: () => void;
  // P2P Together Phase 7 — Conversation's Scripture/media/question
  // references. currentScripture/currentMedia are what the Gathering is
  // showing RIGHT NOW — non-null enables that attach chip; pendingContext
  // is cleared by the caller once the message is sent.
  currentScripture: WorshipScripture | null;
  currentMedia: { mediaProvider: SharedMediaProvider; mediaId: string; positionMs: number } | null;
  pendingContext: MessageContext | null;
  /** The group's PERMANENT chat (Family / Church) — this panel is the live session's chat. */
  groupChat?: { label: string; onOpen: () => void } | null;
  onSetPendingContext: (c: MessageContext | null) => void;
  // Desktop composition's "optional conversation panel" — docks to the
  // right edge as a tall panel instead of sliding up from the bottom.
  dockRight?: boolean;
}

function contextIcon(c: MessageContext): FamilyIconName {
  if (c.type === "scripture") return "scripture";
  if (c.type === "media") return "moment";
  return "question";
}

function contextText(c: MessageContext): string {
  if (c.type === "scripture") return formatScriptureReference(c);
  if (c.type === "media") return "This moment";
  return "Question";
}

// A message's Scripture / media-moment / question reference: icon + text.
function ContextTag({ context, textStyle, color }: { context: MessageContext; textStyle: object; color: string }) {
  return (
    <View style={styles.contextRow}>
      <FamilyIcon name={contextIcon(context)} size={12} color={color} />
      <Text style={textStyle}>{contextText(context)}</Text>
    </View>
  );
}


// Together's own chat surface — plain bubbles, P2P's existing accent
// colors, not styled after any messaging app's chrome.
export default function ChatPanel({
  visible, onClose, messages, myUserId, draft, onChangeDraft, onSend,
  currentScripture, currentMedia, pendingContext, onSetPendingContext, dockRight, groupChat,
}: Props) {
  const privacyPlaceholder = useMessagePlaceholder(); // privacy reminder in the empty composer (lib/messagePrivacy)
  const sheetWidth = useSheetWidth();
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (visible) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 50);
  }, [visible, messages.length]);

  return (
    <Modal visible={visible} transparent animationType={dockRight ? "fade" : "slide"} onRequestClose={onClose}>
      <KeyboardAvoidingView style={[styles.overlay, dockRight && styles.overlayDockRight]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={[styles.sheet, sheetWidth, dockRight && styles.sheetDockRight]}>
          <View style={styles.header}>
            <Text style={styles.title}>CHAT</Text>
            {groupChat ? (
              <TouchableOpacity onPress={groupChat.onOpen} accessibilityRole="button" accessibilityLabel={`Open the ${groupChat.label} — the ongoing conversation outside this Gathering`} style={{ marginLeft: "auto", marginRight: 12, minHeight: 32, justifyContent: "center" }}>
                <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 13, fontFamily: "Inter_600SemiBold" }}>{groupChat.label} ›</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close Chat">
              <Ionicons name="close" size={22} color="#fff" />
            </TouchableOpacity>
          </View>

          <ScrollView ref={scrollRef} style={styles.messagesScroll} contentContainerStyle={styles.messagesContent}>
            {messages.length === 0 ? (
              <Text style={styles.emptyText}>No messages yet. Say hello!</Text>
            ) : (
              messages.map((m) => {
                const mine = m.userId === myUserId;
                return (
                  <View key={m.id} style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
                    <View style={[styles.bubble, mine && styles.bubbleMine]}>
                      {!mine && <Text style={styles.authorName}>{m.authorName}</Text>}
                      {m.context && <ContextTag context={m.context} textStyle={styles.contextTag} color={TC.warning!} />}
                      <Text style={styles.bubbleText}>{m.content}</Text>
                      <Text style={styles.bubbleTime}>{formatTimeOfDay(m.createdAt)}</Text>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>

          {pendingContext && (
            <View style={styles.pendingRow}>
              <ContextTag context={pendingContext} textStyle={styles.pendingText} color={TC.warning!} />
              <TouchableOpacity onPress={() => onSetPendingContext(null)} accessibilityRole="button" accessibilityLabel="Remove attachment" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={16} color={TC.textSecondary} />
              </TouchableOpacity>
            </View>
          )}
          {!pendingContext && (
            <View style={styles.attachRow}>
              {currentScripture && (
                <TouchableOpacity style={styles.attachChip} onPress={() => onSetPendingContext({ type: "scripture", ...currentScripture })} accessibilityRole="button" accessibilityLabel="Attach the current passage">
                  <FamilyIcon name="scripture" size={14} color={CHIP_ICON} />
                  <Text style={styles.attachChipText}>Passage</Text>
                </TouchableOpacity>
              )}
              {currentMedia && (
                <TouchableOpacity style={styles.attachChip} onPress={() => onSetPendingContext({ type: "media", ...currentMedia })} accessibilityRole="button" accessibilityLabel="Attach this moment in Media">
                  <FamilyIcon name="moment" size={14} color={CHIP_ICON} />
                  <Text style={styles.attachChipText}>Moment</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.attachChip} onPress={() => onSetPendingContext({ type: "question" })} accessibilityRole="button" accessibilityLabel="Tag this message as a question">
                <FamilyIcon name="question" size={14} color={CHIP_ICON} />
                <Text style={styles.attachChipText}>Question</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              placeholder={privacyPlaceholder}
              placeholderTextColor={TC.inputPlaceholder}
              value={draft}
              onChangeText={onChangeDraft}
              multiline
              maxLength={2000}
            />
            <TouchableOpacity hitSlop={10} style={styles.sendBtn} onPress={onSend} disabled={!draft.trim()} accessibilityRole="button" accessibilityLabel="Send message">
              <Ionicons name="send" size={16} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  overlayDockRight: { flexDirection: "row", justifyContent: "flex-end", alignItems: "stretch" },
  sheet: { backgroundColor: TC.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, height: "70%", width: "100%", alignSelf: "center" },
  sheetDockRight: { borderTopLeftRadius: 20, borderTopRightRadius: 0, borderBottomLeftRadius: 20, width: 360, height: "100%" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 20, paddingBottom: 10 },
  title: { color: TC.textPrimary, fontSize: 15, fontWeight: "700", fontFamily: "Inter_700Bold", letterSpacing: 0.6 },

  messagesScroll: { flex: 1, paddingHorizontal: 16 },
  messagesContent: { gap: 10, paddingBottom: 10 },
  emptyText: { color: TC.textMuted, fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 20 },

  bubbleRow: { flexDirection: "row", justifyContent: "flex-start" },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubble: { maxWidth: "80%", backgroundColor: TC.surfaceElevated, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleMine: { backgroundColor: "rgba(29,158,117,0.25)" },
  authorName: { color: TC.accentText, fontSize: 10, fontWeight: "700", fontFamily: "Inter_700Bold", marginBottom: 2 },
  contextRow: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 3 },
  contextTag: { color: TC.warning!, fontSize: 10, fontWeight: "700", fontFamily: "Inter_700Bold" },
  bubbleText: { color: TC.textPrimary, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  bubbleTime: { color: TC.textMuted, fontSize: 9, fontFamily: "Inter_400Regular", marginTop: 3, alignSelf: "flex-end" },

  attachRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  attachChip: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: TC.surfaceElevated, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  attachChipText: { color: TC.textSecondary, fontSize: 11, fontFamily: "Inter_500Medium" },
  pendingRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    marginHorizontal: 16, marginBottom: 8, backgroundColor: "rgba(184,134,11,0.15)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
  },
  pendingText: { color: TC.warning!, fontSize: 11, fontWeight: "700", fontFamily: "Inter_700Bold" },

  inputRow: {
    flexDirection: "row", alignItems: "flex-end", gap: 8, padding: 16,
    borderTopWidth: 1, borderTopColor: TC.border,
  },
  input: {
    flex: 1, backgroundColor: TC.surfaceElevated, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10,
    color: TC.textPrimary, fontSize: 13, fontFamily: "Inter_400Regular", maxHeight: 100,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: TC.primaryGreen, alignItems: "center", justifyContent: "center" },
}));