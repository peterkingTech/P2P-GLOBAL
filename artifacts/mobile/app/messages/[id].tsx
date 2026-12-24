import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Platform,
  KeyboardAvoidingView,
  ActivityIndicator,
  Alert,
  Share,
  Keyboard,
  Modal,
  AppState,
  type ViewToken,
} from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter, router as appRouter } from "expo-router";
import { storyIdInMessage } from "@/lib/storyShare";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { readableSendError } from "@/lib/safeguardMessage";
import { Swipeable } from "react-native-gesture-handler";
import EmojiPicker, { type EmojiType } from "rn-emoji-keyboard";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import type { OfficialAccountType } from "@/contexts/AuthContext";
import { VerificationBadge } from "@/components/VerificationBadge";
import { OfficialBadge } from "@/components/OfficialBadge";
import * as Clipboard from "expo-clipboard";
import AudioRecorder from "@/components/AudioRecorder";
import { VoiceMessageBubble } from "@/components/VoiceMessageBubble";
import { Avatar } from "@/components/Avatar";
import colors from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";
import { getApiUrl } from "@/lib/apiUrl";
import { apiFetch } from "@/lib/apiClient";
import { useActivityStatus, activityLabel } from "@/lib/presence";
import { MessageTicks } from "@/components/MessageTicks";
import { MessageInfoSheet } from "@/components/MessageInfoSheet";
import {
  applyReceipts, deriveOutgoingStatus, isReceiptEligible, newMessageId, receiptFromRow, selectDeliveryCandidates,
  selectReadCandidates, type ConversationMember, type OutgoingStatus, type ReceiptIndex,
} from "@/lib/messageReceipts";
import {
  acknowledgeMessages, fetchConversationMembers, fetchConversationReceipts, receiptsAvailable,
} from "@/lib/messageReceiptsApi";
import { deliveryAcker } from "@/lib/receiptSession";
import { clearConversationNotifications, dismissConversationNotifications } from "@/lib/conversationNotifications";
import { setOpenConversation } from "@/lib/push";
import { AppButton, IconButton } from "@/components/ui";
import { showAlert, confirmAction } from "@/lib/alerts";
import { useMessagePlaceholder } from "@/lib/messagePrivacy";

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  body: string | null;
  created_at: string;
  senderName?: string;
  senderPhotoUrl?: string | null;
  senderUsername?: string | null;
  message_type?: string;
  is_pinned?: boolean;
  pinned_label?: string | null;
  is_official_response?: boolean;
  crisis_context?: string | null;
  media_url?: string | null;
  media_duration_seconds?: number | null;
  call_log_id?: string | null;
  replyToMessageId?: string | null;
  deletedAt?: string | null;
  /** Client-only send state for the user's own message (absent once persisted). */
  localStatus?: "sending" | "failed";
}

// Shared row -> Message normalization — used by BOTH the initial historical
// SELECT (which embeds p2p_profiles, so senderName/senderPhotoUrl/
// senderUsername are populated directly from the join) and the realtime
// INSERT handler below (whose payload.new is the raw table row with no
// joined data at all — see mapRealtimeMessage, which fills in the sender
// fields it can from already-known component state before falling back to
// this same shape). Keeping ONE function for the field mapping means a
// historical message and a live one can never silently diverge in shape.
function mapMessageRow(m: any): Message {
  return {
    id: m.id,
    conversation_id: m.conversation_id,
    sender_id: m.sender_id,
    body: m.body,
    message_type: m.message_type,
    created_at: m.created_at,
    senderName: m.p2p_profiles?.full_name,
    senderPhotoUrl: m.p2p_profiles?.photo_url ?? null,
    senderUsername: m.p2p_profiles?.username ?? null,
    is_pinned: m.is_pinned,
    pinned_label: m.pinned_label,
    is_official_response: m.is_official_response,
    crisis_context: m.crisis_context,
    media_url: m.media_url,
    media_duration_seconds: m.media_duration_seconds,
    call_log_id: m.call_log_id,
    replyToMessageId: m.reply_to_message_id ?? null,
    deletedAt: m.deleted_at ?? null,
  };
}

// Call History / Call Information — the fields a call_summary message's
// card needs, joined from p2p_call_logs (already has everything: no new
// columns on p2p_messages). RLS on p2p_call_logs ("Users see own call
// logs") already restricts this to a real participant.
interface CallLogInfo {
  call_type: string;
  duration_seconds: number | null;
  status: string;
  participants: string[];
}

function formatCallDuration(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds}s`;
  return `${Math.round(totalSeconds / 60)} min`;
}

// Mirrors call/history.tsx's existing "today = time, else short date"
// convention rather than inventing a new one.
function formatCallTimestamp(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

type CrisisThreadType = "watchtower" | "help_request" | "pastoral_checkin" | "support";

const CRISIS_BANNER_CONFIG: Record<CrisisThreadType, { icon: string; label: string; color: string; description: string }> = {
  watchtower: { icon: "🛡️", label: "CRISIS RESPONSE", color: "#C0392B", description: "Response to your Watchtower alert" },
  help_request: { icon: "🆘", label: "HELP REQUEST RESPONSE", color: "#B8860B", description: "Response to your help request" },
  pastoral_checkin: { icon: "🙏", label: "PASTORAL CHECK-IN", color: "#1D4E2B", description: "A support team member is following up" },
  support: { icon: "ℹ️", label: "SUPPORT MESSAGE", color: colors.accentText!, description: "Official message from P2P Global Support" },
};

function CrisisThreadBanner({ crisisType, submittedAt }: { crisisType: CrisisThreadType; submittedAt: string | null }) {
  const config = CRISIS_BANNER_CONFIG[crisisType];
  return (
    <View style={[bannerStyles.banner, { backgroundColor: `${config.color}20`, borderLeftColor: config.color }]}>
      <Text style={[bannerStyles.label, { color: config.color }]}>{config.icon} {config.label}</Text>
      <Text style={bannerStyles.description}>{config.description}</Text>
      {submittedAt && (
        <Text style={bannerStyles.submitted}>Submitted: {new Date(submittedAt).toLocaleDateString()}</Text>
      )}
    </View>
  );
}

const bannerStyles = themedStyles(() => StyleSheet.create({
  banner: { borderLeftWidth: 4, padding: 12, marginHorizontal: 16, marginTop: 12, borderRadius: 8 },
  label: { fontWeight: "700", fontSize: 12, fontFamily: "Inter_700Bold" },
  description: { color: colors.textDark, fontSize: 13, marginTop: 2, fontFamily: "Inter_400Regular" },
  submitted: { color: colors.textMuted, fontSize: 11, marginTop: 2, fontFamily: "Inter_400Regular" },
}));

const MENTION_PATTERN = /@[a-zA-Z][a-zA-Z0-9._]{2,19}/g;

// Splits a message body on @username mentions and renders each as a
// tappable link to that user's public profile — doesn't verify the
// username actually exists (would mean an extra lookup per rendered
// message), so a mistyped/invalid mention just 404s harmlessly on tap,
// same as any other broken deep link.
function MentionText({ body, style, linkStyle }: { body: string; style: any; linkStyle: any }) {
  const router = useRouter();
  const parts = body.split(MENTION_PATTERN);
  const mentions = body.match(MENTION_PATTERN) ?? [];
  const nodes: React.ReactNode[] = [];
  parts.forEach((part, i) => {
    if (part) nodes.push(<Text key={`t${i}`}>{part}</Text>);
    if (mentions[i]) {
      const username = mentions[i].slice(1);
      nodes.push(
        <Text key={`m${i}`} style={linkStyle} onPress={() => router.push(`/profile/${username}` as any)}>
          {mentions[i]}
        </Text>
      );
    }
  });
  return <Text style={style}>{nodes}</Text>;
}

function replySnippet(target: Message | undefined): { label: string; text: string } {
  if (!target) return { label: "Message", text: "Original message unavailable" };
  if (target.deletedAt) return { label: target.senderName ?? "Message", text: "This message was deleted" };
  if (target.message_type === "voice") return { label: target.senderName ?? "Message", text: "🎤 Voice message" };
  return { label: target.senderName ?? "Message", text: target.body ?? "" };
}

// Strips every emoji-related code point (pictographs, ZWJ joiners,
// variation selectors, skin-tone modifiers, regional-indicator flag pairs,
// keycap combiners) plus plain whitespace; if nothing but that is left, the
// message is emoji-only. Handles single emoji, multiple emoji, skin tones,
// compound/ZWJ sequences (family emoji), and flags correctly, and does NOT
// flag ordinary text that merely contains an emoji.
const EMOJI_STRIP_REGEX = /([0-9#*](?=️?⃣)|\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|‍|️|⃣|\s)/gu;
function isEmojiOnlyMessage(body: string): boolean {
  if (!body || !body.trim()) return false;
  if (body.replace(EMOJI_STRIP_REGEX, "").length > 0) return false;
  const pictographCount = (body.match(/\p{Extended_Pictographic}/gu) ?? []).length;
  const keycapCount = (body.match(/[0-9#*]️?⃣/gu) ?? []).length;
  const flagCount = (body.match(/\p{Regional_Indicator}{2}/gu) ?? []).length;
  const emojiCount = pictographCount + keycapCount + flagCount;
  return emojiCount > 0 && emojiCount <= 8;
}

const SUGGESTED_REACTIONS = ["❤️", "🙏", "👍", "😂", "🔥", "😮", "🎉"];

// Extracted so the swipe-to-reply gesture can own a per-row Swipeable ref
// via a real hook — FlatList's renderItem is a plain callback, not a
// component instance, so hooks can't live there directly.
function MessageBubbleRow({
  item, mine, otherUserOfficialType, replyPreviewTarget, reactions, currentUserId,
  onLongPress, onOpenProfile, onSwipeReply, onScrollToReply, onToggleReaction,
  status, onPressStatus,
}: {
  item: Message;
  mine: boolean;
  /** Receipt status — only for the user's own, non-deleted messages. */
  status?: OutgoingStatus;
  onPressStatus?: () => void;
  otherUserOfficialType: OfficialAccountType | null;
  replyPreviewTarget: Message | undefined;
  reactions: { emoji: string; userId: string }[];
  currentUserId: string | undefined;
  onLongPress: () => void;
  onOpenProfile: () => void;
  onSwipeReply: () => void;
  onScrollToReply: () => void;
  onToggleReaction: (emoji: string) => void;
}) {
  const swipeRef = useRef<Swipeable>(null);
  const preview = item.replyToMessageId ? replySnippet(replyPreviewTarget) : null;
  const emojiOnly = !item.deletedAt && item.message_type !== "voice" && isEmojiOnlyMessage(item.body ?? "");

  const reactionCounts = new Map<string, number>();
  let myReaction: string | null = null;
  for (const r of reactions) {
    reactionCounts.set(r.emoji, (reactionCounts.get(r.emoji) ?? 0) + 1);
    if (r.userId === currentUserId) myReaction = r.emoji;
  }

  return (
    <Swipeable
      ref={swipeRef}
      renderLeftActions={() => (
        <View style={styles.swipeReplyIconWrap}>
          <Ionicons name="arrow-undo" size={18} color={colors.accentGreen} />
        </View>
      )}
      overshootLeft={false}
      leftThreshold={40}
      friction={2}
      onSwipeableWillOpen={() => {
        swipeRef.current?.close();
        onSwipeReply();
      }}
    >
      <View style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
        {!mine && (
          <TouchableOpacity accessibilityRole="button" onPress={onOpenProfile} disabled={!item.senderUsername} style={styles.bubbleAvatar}>
            <Avatar photoUrl={item.senderPhotoUrl} name={item.senderName} size={28} />
          </TouchableOpacity>
        )}
        <View style={styles.bubbleStack}>
          {item.is_official_response && (
            <View style={styles.officialResponseRow}>
              {otherUserOfficialType && <OfficialBadge accountType={otherUserOfficialType} size="small" />}
              <Text style={styles.officialResponseLabel} numberOfLines={1}>
                {item.crisis_context ?? "Official Response"}
              </Text>
            </View>
          )}
          <TouchableOpacity
            activeOpacity={0.7}
            onLongPress={onLongPress}
            style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs, emojiOnly && styles.bubbleEmojiOnly]}
          >
            {!mine && item.senderName ? <Text style={styles.senderName}>{item.senderName}</Text> : null}
            {preview && (
              <TouchableOpacity accessibilityRole="button" onPress={onScrollToReply} style={[styles.replyQuote, mine && styles.replyQuoteMine]}>
                <Text style={[styles.replyQuoteName, mine && styles.bubbleTextMine]} numberOfLines={1}>{preview.label}</Text>
                <Text style={[styles.replyQuoteText, mine && styles.bubbleTextMine]} numberOfLines={1}>{preview.text}</Text>
              </TouchableOpacity>
            )}
            {item.deletedAt ? (
              <Text style={[styles.deletedText, mine && styles.bubbleTextMine]}>🚫 This message was deleted</Text>
            ) : item.message_type === "voice" && item.media_url ? (
              <VoiceMessageBubble
                mediaUrl={item.media_url}
                durationSeconds={item.media_duration_seconds ?? null}
                mine={mine}
              />
            ) : emojiOnly ? (
              // Large, chrome-free presentation for emoji-only content
              // (WhatsApp/Instagram convention) — the stored message body
              // is untouched, this only changes how it's rendered.
              <Text style={styles.emojiOnlyText} accessibilityLabel={item.body ?? undefined}>{item.body}</Text>
            ) : (
              <MentionText
                body={item.body ?? ""}
                style={[styles.bubbleText, mine && styles.bubbleTextMine]}
                linkStyle={styles.mentionLink}
              />
            )}
            {/* A shared Kingdom Story opens in the app (the link itself stays plain text). */}
            {!item.deletedAt && storyIdInMessage(item.body) ? (
              <TouchableOpacity style={[styles.storyChip, mine && styles.storyChipMine]} onPress={() => appRouter.push(`/kingdom-stories/${storyIdInMessage(item.body)}` as any)}
                accessibilityRole="button" accessibilityLabel="Open this Kingdom Story">
                <Ionicons name="book-outline" size={14} color={mine ? "#fff" : colors.accentGreen} />
                <Text style={[styles.storyChipText, mine && { color: "#fff" }]}>Open story</Text>
              </TouchableOpacity>
            ) : null}
            {item.is_pinned && <Ionicons name="pin" size={11} color={mine ? "rgba(255,255,255,0.8)" : colors.textMuted} style={styles.pinIcon} />}
            {mine && status && !item.deletedAt && (
              <MessageTicks status={status} timeLabel={formatCallTimestamp(item.created_at)} onPress={onPressStatus} onLight={emojiOnly} />
            )}
          </TouchableOpacity>
          {reactionCounts.size > 0 && (
            <View style={[styles.reactionRow, mine && styles.reactionRowMine]}>
              {Array.from(reactionCounts.entries()).map(([emoji, count]) => (
                <TouchableOpacity accessibilityRole="button"
                  key={emoji}
                  style={[styles.reactionPill, myReaction === emoji && styles.reactionPillMine]}
                  onPress={() => onToggleReaction(emoji)}
                >
                  <Text style={styles.reactionPillText}>{emoji} {count > 1 ? count : ""}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </View>
    </Swipeable>
  );
}

export default function ChatScreen() {
  const privacyPlaceholder = useMessagePlaceholder(); // privacy reminder in the empty composer (lib/messagePrivacy)
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { supabase, user, profile } = useAuth();
  const { reportContent, pinMessage, unpinMessage, setActiveConversationId, refreshUnreadNotificationCount } = useData();
  const [messages, setMessages] = useState<Message[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<Message[]>([]);
  const [hiddenForMeIds, setHiddenForMeIds] = useState<Set<string>>(new Set());
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  // Set only when the emoji picker was opened from the reaction picker's
  // "+" (custom emoji) button, so the shared picker's onEmojiSelected knows
  // whether to insert into the composer or react to a message.
  const pendingReactionTargetRef = useRef<string | null>(null);
  const [reactionsByMessage, setReactionsByMessage] = useState<Record<string, { emoji: string; userId: string }[]>>({});
  const messagesById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const visibleMessages = useMemo(() => messages.filter((m) => !hiddenForMeIds.has(m.id)), [messages, hiddenForMeIds]);
  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [title, setTitle] = useState("Conversation");
  const [isDirect, setIsDirect] = useState(false);
  const [otherUserId, setOtherUserId] = useState<string | null>(null);
  const [isPrivateGroup, setIsPrivateGroup] = useState(false);
  const [groupPhotoUrl, setGroupPhotoUrl] = useState<string | null>(null);
  const [otherUserPhotoUrl, setOtherUserPhotoUrl] = useState<string | null>(null);
  const [otherUserUsername, setOtherUserUsername] = useState<string | null>(null);
  const [otherUserVerified, setOtherUserVerified] = useState(false);
  const [otherUserOfficialType, setOtherUserOfficialType] = useState<OfficialAccountType | null>(null);
  const [crisisType, setCrisisType] = useState<CrisisThreadType | null>(null);
  const [crisisSubmittedAt, setCrisisSubmittedAt] = useState<string | null>(null);
  const [helpRequestId, setHelpRequestId] = useState<string | null>(null);
  const [showFeedbackPrompt, setShowFeedbackPrompt] = useState(false);
  const [callingType, setCallingType] = useState<"audio" | "video" | null>(null);
  const otherActivity = useActivityStatus([otherUserOfficialType ? null : otherUserId]);
  const otherActivityLabel = otherUserId ? activityLabel(otherActivity[otherUserId]) : null;
  const [recordingActive, setRecordingActive] = useState(false);
  const [text, setText] = useState("");
  const [mentionResults, setMentionResults] = useState<{ username: string; fullName: string | null }[]>([]);
  const mentionDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [startersVisible, setStartersVisible] = useState(true);
  const [loading, setLoading] = useState(true);
  // Message-restoration repair — a failed messages SELECT must render as a
  // distinct, explicit error state with Retry, never as an empty chat
  // (previously indistinguishable from "no history"). Pinned-message load
  // failures are tracked separately since they must never block or hide
  // normal chat history.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pinnedLoadError, setPinnedLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList>(null);

  // ── Message receipts (migration 179) ──────────────────────────────────────
  // members/receipts drive the ticks on the user's own messages; read
  // acknowledgements are sent only for incoming messages that are actually
  // on screen while this conversation is focused and the app is foreground.
  const [members, setMembers] = useState<ConversationMember[]>([]);
  const [receipts, setReceipts] = useState<ReceiptIndex>({});
  const [receiptsOk, setReceiptsOk] = useState(receiptsAvailable());
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const viewableIdsRef = useRef<Set<string>>(new Set());
  const readAckedRef = useRef<Set<string>>(new Set());
  const focusedRef = useRef(false);
  const appActiveRef = useRef(AppState.currentState === "active");
  const readTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesByIdRef = useRef(messagesById);
  messagesByIdRef.current = messagesById;

  const refreshReceipts = useCallback(async () => {
    if (!id) return;
    const [m, r] = await Promise.all([fetchConversationMembers(supabase, id), fetchConversationReceipts(supabase, id)]);
    if (m) setMembers(m);
    if (r) setReceipts((prev) => applyReceipts(prev, r));
    setReceiptsOk(receiptsAvailable());
  }, [id, supabase]);

  const flushReadAcks = useCallback(() => {
    if (readTimerRef.current) clearTimeout(readTimerRef.current);
    readTimerRef.current = setTimeout(async () => {
      readTimerRef.current = null;
      const ids = selectReadCandidates({
        viewableIds: viewableIdsRef.current,
        messagesById: messagesByIdRef.current,
        currentUserId: user?.id,
        alreadyRead: readAckedRef.current,
        isActive: focusedRef.current && appActiveRef.current,
      });
      if (!ids.length) return;
      ids.forEach((mid) => readAckedRef.current.add(mid)); // no duplicate in-flight acks
      const res = await acknowledgeMessages(supabase, ids, true);
      if (res === null) {
        // Retry when visible/foreground again, and on a timer in case the
        // user keeps reading without scrolling (visibility is re-checked).
        ids.forEach((mid) => readAckedRef.current.delete(mid));
        if (!readRetryRef.current) {
          readRetryRef.current = setTimeout(() => { readRetryRef.current = null; flushReadAcksRef.current(); }, 5_000);
        }
      } else ids.forEach((mid) => deliveryAcker.acknowledged.add(mid)); // read implies delivered
      setReceiptsOk(receiptsAvailable());
    }, 300);
  }, [supabase, user?.id]);
  // Rows re-render when anything that changes a tick changes.
  const receiptRenderKey = useMemo(() => ({ receipts, members, receiptsOk }), [receipts, members, receiptsOk]);
  const flushReadAcksRef = useRef(flushReadAcks);
  flushReadAcksRef.current = flushReadAcks;

  // FlatList requires these two to keep the same identity for its lifetime.
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60, minimumViewTime: 250 }).current;
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    viewableIdsRef.current = new Set(
      viewableItems.filter((v) => v.isViewable && v.item).map((v) => (v.item as Message).id)
    );
    flushReadAcksRef.current();
  }).current;

  // New conversation: start from a clean slate (no carry-over between threads).
  useEffect(() => {
    setReceipts({});
    setMembers([]);
    readAckedRef.current = new Set();
    viewableIdsRef.current = new Set();
  }, [id]);

  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    flushReadAcks();
    return () => { focusedRef.current = false; };
  }, [flushReadAcks]));

  // Foreground: reconcile against the server and retry anything missed.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      appActiveRef.current = state === "active";
      if (state === "active") {
        void refreshReceipts();
        void deliveryAcker.flushNow();
        flushReadAcks();
      }
    });
    return () => sub.remove();
  }, [refreshReceipts, flushReadAcks]);

  useEffect(() => () => {
    if (readTimerRef.current) clearTimeout(readTimerRef.current);
    if (readRetryRef.current) clearTimeout(readRetryRef.current);
  }, []);

  // Live receipts for this conversation (RLS: only receipts on this user's own
  // messages, plus their own). Re-subscription after a dropped connection
  // triggers a full reconcile, since events may have been missed meanwhile.
  useEffect(() => {
    if (!id) return;
    let subscribedOnce = false;
    const channel = supabase
      .channel(`p2p_message_receipts_${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "p2p_message_receipts", filter: `conversation_id=eq.${id}` },
        (payload) => {
          const r = receiptFromRow(payload.new as Record<string, unknown>);
          if (r) setReceipts((prev) => applyReceipts(prev, [r]));
        }
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (subscribedOnce) void refreshReceipts();
        subscribedOnce = true;
      });
    return () => { supabase.removeChannel(channel); };
  }, [id, supabase, refreshReceipts]);
  const [callLogsById, setCallLogsById] = useState<Record<string, CallLogInfo>>({});

  const fetchCallLogs = useCallback(async (callLogIds: string[]) => {
    const missing = callLogIds.filter((cid) => !!cid);
    if (!missing.length) return;
    const { data, error } = await supabase
      .from("p2p_call_logs")
      .select("id, call_type, duration_seconds, status, participants")
      .in("id", missing);
    if (error || !data) return;
    setCallLogsById((prev) => {
      const next = { ...prev };
      for (const row of data as any[]) {
        next[row.id] = {
          call_type: row.call_type, duration_seconds: row.duration_seconds,
          status: row.status, participants: (row.participants as string[]) ?? [],
        };
      }
      return next;
    });
  }, [supabase]);

  const load = useCallback(async () => {
    if (!id || !user) return;
    setLoading(true);
    const { data: conv } = await supabase
      .from("p2p_conversations")
      .select("id, type, name, crisis_type, crisis_submitted_at, help_request_id, feedback_requested, feedback_submitted")
      .eq("id", id)
      .maybeSingle();
    setCrisisType((conv?.crisis_type as CrisisThreadType | null) ?? null);
    setCrisisSubmittedAt((conv?.crisis_submitted_at as string | null) ?? null);
    setHelpRequestId((conv?.help_request_id as string | null) ?? null);
    setShowFeedbackPrompt(!!conv?.feedback_requested && !conv?.feedback_submitted);
    if (conv?.type === "direct") {
      setIsDirect(true);
      const { data: members } = await supabase
        .from("p2p_conversation_members")
        .select("user_id, p2p_profiles(full_name, is_verified, official_account_type, photo_url, username)")
        .eq("conversation_id", id)
        .neq("user_id", user.id)
        .maybeSingle();
      setOtherUserId((members as any)?.user_id ?? null);
      setTitle((members as any)?.p2p_profiles?.full_name ?? "Direct message");
      setOtherUserVerified((members as any)?.p2p_profiles?.is_verified ?? false);
      setOtherUserPhotoUrl((members as any)?.p2p_profiles?.photo_url ?? null);
      setOtherUserUsername((members as any)?.p2p_profiles?.username ?? null);
      setOtherUserOfficialType((members as any)?.p2p_profiles?.official_account_type ?? null);
    } else {
      setIsDirect(false);
      setTitle(conv?.name ?? "Group chat");
      setOtherUserOfficialType(null);
      // Separate, error-tolerant read so the chat still loads where the column isn't readable.
      const { data: kind } = await supabase.from("p2p_conversations").select("conversation_type, photo_url").eq("id", id).maybeSingle();
      setIsPrivateGroup((kind as any)?.conversation_type === "private_group");
      setGroupPhotoUrl((kind as any)?.photo_url ?? null);
    }

    // Clear chat / Delete chat for me (migration 271): messages from before that moment aren't shown to me again —
    // the other people still have them. Until the migration is applied the column doesn't exist: full history, as before.
    let clearedAt: string | null = null;
    {
      const { data: st, error: stErr } = await supabase.from("p2p_conversation_settings").select("cleared_at")
        .eq("user_id", user.id).eq("conversation_id", id).maybeSingle();
      if (!stErr) clearedAt = ((st as any)?.cleared_at as string | null) ?? null;
    }
    const since = clearedAt ?? "1970-01-01T00:00:00Z";
    const [{ data: msgs, error: msgsErr }, { data: pinned, error: pinnedErr }] = await Promise.all([
      supabase
        .from("p2p_messages")
        // p2p_messages now has two FKs into p2p_profiles (sender_id and
        // pinned_by, migration 068) — the bare `p2p_profiles(...)` embed
        // syntax is ambiguous once there's more than one, and PostgREST
        // errors instead of guessing, which was silently emptying this
        // entire query (data came back null, and the result was never
        // checked for .error). Disambiguating by FK constraint name is the
        // same pattern already used elsewhere in this codebase, e.g.
        // DataContext's getModerationQueue.
        //
        // Message-restoration forensic note: this hint (p2p_messages_
        // sender_id_fkey) matches the constraint Postgres auto-generates
        // for sender_id's unnamed REFERENCES clause in migration 012, and
        // no tracked migration ever renames or recreates it — so per the
        // repair's explicit instruction not to invent a constraint name
        // without live evidence it's wrong, this hint is left unchanged.
        .select("id, conversation_id, sender_id, body, created_at, message_type, is_pinned, pinned_label, is_official_response, crisis_context, media_url, media_duration_seconds, call_log_id, reply_to_message_id, deleted_at, p2p_profiles!p2p_messages_sender_id_fkey(full_name, photo_url, username)")
        .eq("conversation_id", id)
        .gt("created_at", since)
        .order("created_at", { ascending: true }),
      supabase
        .from("p2p_messages")
        .select("id, conversation_id, sender_id, body, created_at, pinned_label, p2p_profiles!p2p_messages_sender_id_fkey(full_name)")
        .eq("conversation_id", id)
        .eq("is_pinned", true)
        .gt("created_at", since)
        .order("pinned_at", { ascending: false }),
    ]);

    // Message-restoration repair — a failed messages SELECT must NEVER be
    // treated as "this conversation has no history." Previously this fell
    // straight through to setMessages(msgs ?? []), which is indistinguishable
    // from a genuinely empty chat. Now: log full structured diagnostics, set
    // an explicit error the UI renders as a distinct state with Retry, leave
    // whatever messages are already in state untouched, and stop before
    // touching delete-for-me/reactions/last-read (which all depend on a
    // successful load) rather than running them against stale/empty data.
    if (msgsErr) {
      console.error("Failed to load messages", {
        conversationId: id, code: msgsErr.code, message: msgsErr.message, details: msgsErr.details, hint: msgsErr.hint,
      });
      setLoadError(msgsErr.message || "Couldn't load messages.");
      setLoading(false);
      return;
    }
    setLoadError(null);

    // Pinned-message failures are tracked and surfaced separately — they
    // must never block or clear normal chat history (item 3 of the repair).
    if (pinnedErr) {
      console.error("Failed to load pinned messages", {
        conversationId: id, code: pinnedErr.code, message: pinnedErr.message, details: pinnedErr.details, hint: pinnedErr.hint,
      });
      setPinnedLoadError(pinnedErr.message || "Couldn't load pinned messages.");
    } else {
      setPinnedLoadError(null);
      setPinnedMessages((pinned ?? []).map(mapMessageRow));
    }

    const mappedMsgs = (msgs ?? []).map(mapMessageRow);
    // Keep unsent (sending/failed) local messages across reloads — e.g. the
    // load() that follows a pin/unpin — unless the server now has them.
    const loadedIds = new Set(mappedMsgs.map((m) => m.id));
    setMessages((prev) => [...mappedMsgs, ...prev.filter((m) => m.localStatus && !loadedIds.has(m.id))]);
    setLoading(false);

    // Message receipts: these incoming messages have reached this device
    // (delivered); ticks for the user's own messages need members + receipts.
    deliveryAcker.enqueue(selectDeliveryCandidates(mappedMsgs, user.id, deliveryAcker.acknowledged));
    void refreshReceipts();

    // Delete-for-me is a per-viewer hide, not a security boundary (the
    // sender/other members still see the message) — filtered client-side
    // against messagesById rather than baked into the messages_select RLS
    // policy, since nothing here is unauthorized to read, just hidden by
    // this viewer's own choice.
    const { data: hidden } = await supabase
      .from("p2p_message_deletions")
      .select("message_id")
      .eq("user_id", user.id)
      .in("message_id", mappedMsgs.map((m) => m.id));
    setHiddenForMeIds(new Set((hidden ?? []).map((h: any) => h.message_id as string)));
    void fetchCallLogs(mappedMsgs.filter((m) => m.message_type === "call_summary" && m.call_log_id).map((m) => m.call_log_id as string));

    const { data: reactions, error: reactionsErr } = await supabase
      .from("p2p_message_reactions")
      .select("message_id, user_id, emoji")
      .in("message_id", mappedMsgs.map((m) => m.id));
    if (reactionsErr) {
      // Missing-table is expected until migration 163 has been applied —
      // fail soft (no reactions shown) rather than breaking the whole thread.
      console.warn("Failed to load reactions (migration 163 applied?)", reactionsErr.message);
    } else {
      const grouped: Record<string, { emoji: string; userId: string }[]> = {};
      for (const r of reactions ?? []) {
        const key = (r as any).message_id as string;
        (grouped[key] ??= []).push({ emoji: (r as any).emoji, userId: (r as any).user_id });
      }
      setReactionsByMessage(grouped);
    }

    await supabase
      .from("p2p_conversation_members")
      .update({ last_read_at: new Date().toISOString() })
      .eq("conversation_id", id)
      .eq("user_id", user.id);
    // The chat opened: clear THIS chat's message notifications (tray + the
    // Notification Center rows) — never other chats or other types.
    void clearConversationNotifications(id, () => { void refreshUnreadNotificationCount(); });
  }, [id, supabase, user, fetchCallLogs, refreshReceipts, refreshUnreadNotificationCount]);

  // While this chat is open and on screen, messages that arrive are read:
  // keep last_read_at current (debounced) so unread counts and the app badge
  // don't climb for the chat being read, and clear any tray entry for it.
  const openReadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markOpenChatRead = useCallback(() => {
    if (!id || !user || AppState.currentState !== "active" || !focusedRef.current) return;
    if (openReadTimerRef.current) clearTimeout(openReadTimerRef.current);
    openReadTimerRef.current = setTimeout(() => {
      openReadTimerRef.current = null;
      void supabase.from("p2p_conversation_members").update({ last_read_at: new Date().toISOString() })
        .eq("conversation_id", id).eq("user_id", user.id).then(() => {});
      void dismissConversationNotifications(id);
    }, 1500);
  }, [id, user, supabase]);
  useEffect(() => () => { if (openReadTimerRef.current) clearTimeout(openReadTimerRef.current); }, []);
  // The realtime subscription below lives across renders: call the latest.
  const markOpenChatReadRef = useRef(markOpenChatRead);
  markOpenChatReadRef.current = markOpenChatRead;

  useEffect(() => {
    load();
  }, [load]);

  // Suppresses the global MessageBanner for whichever conversation is
  // currently open (see setActiveConversationId in DataContext).
  useEffect(() => {
    if (!id) return;
    setActiveConversationId(id);
    setOpenConversation(id);
    return () => { setActiveConversationId(null); setOpenConversation(null); };
  }, [id, setActiveConversationId]);

  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`p2p_messages_${id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "p2p_messages", filter: `conversation_id=eq.${id}` },
        (payload) => {
          const raw = payload.new as any;
          // Message-restoration repair — realtime payloads are the raw table
          // row (Postgres changefeeds never include joined data), so this
          // previously pushed an object with a different shape than a
          // historical message (missing senderName/senderPhotoUrl/
          // senderUsername/replyToMessageId, snake_case fields left as-is).
          // Run it through the SAME mapMessageRow the initial SELECT uses for
          // shape consistency, then fill in the sender fields it can from
          // already-known component state (no extra fetch needed for the two
          // participants a direct conversation ever has) rather than leaving
          // them blank.
          const mapped = mapMessageRow(raw);
          if (raw.sender_id === user?.id) {
            mapped.senderName = profile?.displayName ?? mapped.senderName;
            mapped.senderPhotoUrl = profile?.avatarUrl ?? mapped.senderPhotoUrl;
            mapped.senderUsername = profile?.username ?? mapped.senderUsername;
          } else if (isDirect && raw.sender_id === otherUserId) {
            mapped.senderName = title ?? mapped.senderName;
            mapped.senderPhotoUrl = otherUserPhotoUrl ?? mapped.senderPhotoUrl;
            mapped.senderUsername = otherUserUsername ?? mapped.senderUsername;
          }
          setMessages((prev) => {
            const idx = prev.findIndex((p) => p.id === mapped.id);
            if (idx === -1) return [...prev, mapped];
            // The user's own optimistic message: the row now exists, so it is
            // persisted (Sent) even if the insert response itself was lost.
            if (!prev[idx].localStatus) return prev;
            const next = prev.slice();
            next[idx] = { ...prev[idx], localStatus: undefined, created_at: mapped.created_at };
            return next;
          });
          if (mapped.message_type === "call_summary" && mapped.call_log_id) void fetchCallLogs([mapped.call_log_id]);
          // Message receipts — received live by this device: delivered.
          if (raw.sender_id && raw.sender_id !== user?.id && raw.message_type !== "call_summary") {
            deliveryAcker.enqueue([raw.id as string]);
            markOpenChatReadRef.current();
          }
        }
      )
      // Message-restoration repair — pin/unpin and delete-for-everyone
      // (which sets deleted_at, migration 161) both go through an UPDATE on
      // this same row, previously never reflected live in an open thread.
      // senderName/senderPhotoUrl/senderUsername are kept from the existing
      // in-state message rather than the raw payload (which has no joined
      // profile data) — only the fields an UPDATE can legitimately change
      // (pin state, deleted_at, body/media if ever edited) are refreshed.
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "p2p_messages", filter: `conversation_id=eq.${id}` },
        (payload) => {
          const mapped = mapMessageRow(payload.new as any);
          setMessages((prev) => prev.map((p) => (
            p.id === mapped.id
              ? { ...p, ...mapped, senderName: p.senderName, senderPhotoUrl: p.senderPhotoUrl, senderUsername: p.senderUsername }
              : p
          )));
        }
      )
      // Defensive only — this app tombstones messages via deleted_at
      // (an UPDATE, handled above), never a real row DELETE, so this should
      // not normally fire. Included so an open thread can't be left showing
      // a stale row if one ever does happen, without introducing any new
      // deletion path of its own.
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "p2p_messages", filter: `conversation_id=eq.${id}` },
        (payload) => {
          const removedId = (payload.old as any)?.id;
          if (removedId) setMessages((prev) => prev.filter((p) => p.id !== removedId));
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, supabase, fetchCallLogs, user?.id, profile, isDirect, otherUserId, title, otherUserPhotoUrl, otherUserUsername]);

  // p2p_message_reactions has no conversation_id column, so there's no
  // server-side filter to scope this subscription to just this thread (RLS
  // still restricts it to conversations this user is actually a member of —
  // see migration 163 — this filter is about not touching state for other
  // open conversations' reactions, not authorization). messageIdsRef avoids
  // a stale closure over `messages` inside the long-lived .on() callback.
  const messageIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    messageIdsRef.current = new Set(messages.map((m) => m.id));
  }, [messages]);

  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`p2p_message_reactions_${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "p2p_message_reactions" }, (payload) => {
        const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as any;
        if (!row?.message_id || !messageIdsRef.current.has(row.message_id)) return;
        setReactionsByMessage((prev) => {
          const existing = (prev[row.message_id] ?? []).filter((r) => r.userId !== row.user_id);
          const next = payload.eventType === "DELETE" ? existing : [...existing, { emoji: row.emoji, userId: row.user_id }];
          return { ...prev, [row.message_id]: next };
        });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, supabase]);

  async function initiateCall(callType: "audio" | "video") {
    if (!user || !otherUserId || !id || callingType) return;
    console.log("CALL START TRACE", {
      source: "messages_call_button", currentUserId: user.id, otherUserId, callType, timestamp: new Date().toISOString(),
    });
    setCallingType(callType);
    try {
      const apiUrl = getApiUrl();
      const channelRes = await fetch(`${apiUrl}/calls/peer-channel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentUserId: user.id, otherUserId }),
      });
      const channelData = await channelRes.json();
      if (!channelRes.ok) throw new Error(channelData.error || "Failed to start call");
      const channelName = channelData.channelName as string;

      // Call-log/incoming-call creation goes through the server — neither
      // table has an INSERT policy for the anon key (see calls.ts), by
      // design: who's allowed to start a call and log it server-side, not
      // client-spoofable.
      const startRes = await apiFetch("/calls/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelName, callType, recipientId: otherUserId, conversationId: id }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) throw new Error(startData.error || "Failed to start call");

      console.log("CALL START TRACE: succeeded", {
        source: "messages_call_button", currentUserId: user.id, otherUserId, channelName,
        callLogId: startData.callLogId, incomingCallId: startData.incomingCallId, timestamp: new Date().toISOString(),
      });
      router.push({
        pathname: callType === "video" ? "/call/video" : "/call/audio",
        params: {
          channelName,
          otherUserId,
          otherUserName: title,
          otherUserAvatarUrl: otherUserPhotoUrl ?? "",
          callType,
          isInitiator: "true",
          callId: startData.incomingCallId,
          conversationId: id,
          callLogId: startData.callLogId,
        },
      } as any);
    } catch (e: any) {
      showAlert("Couldn't start call", e.message ?? "Please try again.");
    } finally {
      setCallingType(null);
    }
  }

  // Reuses the app-wide /profile/[username] route (same one MentionText and
  // the profile screen's own navigation already use) rather than inventing
  // a second profile view for chat.
  function openProfile(username?: string | null) {
    if (!username) return;
    router.push(`/profile/${username}` as any);
  }

  // Indexes against visibleMessages (what the FlatList actually renders),
  // not the raw messages array — a hidden-for-me message would otherwise
  // throw the index off by however many hidden rows precede it.
  function scrollToMessage(messageId: string) {
    const idx = visibleMessages.findIndex((m) => m.id === messageId);
    if (idx >= 0) listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.3 });
  }

  // p2p_delete_message_for_everyone (migration 161) clears body/media_url
  // and stamps deleted_at server-side — SECURITY DEFINER, verifies the
  // caller is the sender, so there's no client-only authorization here to
  // bypass. Optimistic local update mirrors what the RPC actually did
  // rather than re-fetching the whole thread.
  async function handleDeleteForEveryone(messageId: string) {
    const { error } = await supabase.rpc("p2p_delete_message_for_everyone", { p_message_id: messageId });
    if (error) {
      showAlert("Couldn't delete message", error.message);
      return;
    }
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, body: null, media_url: null, media_duration_seconds: null, deletedAt: new Date().toISOString() } : m)));
  }

  // p2p_delete_message_for_me (migration 161) only ever writes a row keyed
  // to auth.uid() — never touches the shared message row, so the sender and
  // every other member still see it exactly as before.
  async function handleDeleteForMe(messageId: string) {
    const { error } = await supabase.rpc("p2p_delete_message_for_me", { p_message_id: messageId });
    if (error) {
      showAlert("Couldn't hide message", error.message);
      return;
    }
    setHiddenForMeIds((prev) => new Set(prev).add(messageId));
  }

  // One reaction per user per message (migration 163's PRIMARY KEY enforces
  // this server-side too) — tapping the emoji you already reacted with
  // removes it, tapping a different one replaces it, matching WhatsApp/
  // Instagram. Optimistic local update; the realtime subscription above
  // reconciles it (including for the other party) without a full reload.
  async function handleToggleReaction(messageId: string, emoji: string) {
    if (!user) return;
    if (messagesById.get(messageId)?.localStatus) return; // not persisted yet
    const mine = (reactionsByMessage[messageId] ?? []).find((r) => r.userId === user.id);
    setReactionPickerFor(null);
    if (mine && mine.emoji === emoji) {
      setReactionsByMessage((prev) => ({ ...prev, [messageId]: (prev[messageId] ?? []).filter((r) => r.userId !== user.id) }));
      const { error } = await supabase.from("p2p_message_reactions").delete().eq("message_id", messageId).eq("user_id", user.id);
      if (error) load();
    } else {
      setReactionsByMessage((prev) => ({
        ...prev,
        [messageId]: [...(prev[messageId] ?? []).filter((r) => r.userId !== user.id), { emoji, userId: user.id }],
      }));
      const { error } = await supabase
        .from("p2p_message_reactions")
        .upsert({ message_id: messageId, user_id: user.id, emoji }, { onConflict: "message_id,user_id" });
      if (error) {
        showAlert("Couldn't react", error.message);
        load();
      }
    }
  }

  function handleLongPressMessage(item: Message) {
    if (item.message_type === "call_summary" || !item.sender_id) return;
    // Not persisted yet: only send-related actions make sense.
    if (item.localStatus) {
      if (item.localStatus === "failed") {
        Alert.alert("Message not sent", undefined, [
          { text: "Retry", onPress: () => handleRetry(item) },
          { text: "Delete", style: "destructive", onPress: () => handleDiscardFailed(item.id) },
          { text: "Cancel", style: "cancel" },
        ]);
      }
      return;
    }
    const senderId = item.sender_id;
    const mine = senderId === user?.id;
    const canPin = isDirect || true; // either DM party, or a group/circle leader — enforced server-side by p2p_can_pin_message

    const options: { text: string; style?: "default" | "cancel" | "destructive"; onPress?: () => void }[] = [];

    if (item.deletedAt) {
      // A tombstoned message has no body/media left to act on — only let
      // the viewer hide their own copy of it.
      options.push({
        text: "Delete for Me",
        style: "destructive",
        onPress: () => handleDeleteForMe(item.id),
      });
      options.push({ text: "Cancel", style: "cancel" });
      Alert.alert("Message options", undefined, options);
      return;
    }

    options.push({
      text: "😀 React",
      onPress: () => setReactionPickerFor(item.id),
    });

    options.push({
      text: "↩️ Reply",
      onPress: () => setReplyTarget(item),
    });

    if (mine && receiptsOk && isReceiptEligible(item)) {
      options.push({
        text: "ℹ️ Message Info",
        onPress: () => setInfoMessageId(item.id),
      });
    }

    if (item.message_type !== "voice" && item.body) {
      options.push({
        text: "📋 Copy Text",
        onPress: () => { Clipboard.setStringAsync(item.body ?? ""); },
      });
    }

    if (item.is_pinned) {
      options.push({
        text: "Unpin Message",
        onPress: async () => {
          const err = await unpinMessage(item.id);
          if (err) showAlert("Couldn't unpin message", err);
          else load();
        },
      });
    } else if (canPin) {
      options.push({
        text: "📌 Pin Message",
        onPress: () => promptPinLabel(item.id),
      });
    }

    options.push({
      text: "↗️ Share",
      onPress: () => { Share.share({ message: item.body ?? "" }); },
    });

    if (!mine) {
      options.push({
        text: "Report message",
        onPress: async () => {
          const err = await reportContent("message", item.id, "Reported from conversation");
          showAlert(err ? "Couldn't send report" : "Reported", err || "A moderator will review this.");
        },
      });
      options.push({
        text: "Report profile",
        style: "destructive",
        onPress: async () => {
          const err = await reportContent("profile", senderId, "Reported from conversation");
          showAlert(err ? "Couldn't send report" : "Reported", err || "A moderator will review this.");
        },
      });
    }

    if (mine) {
      options.push({
        text: "🗑 Delete for Everyone",
        style: "destructive",
        onPress: () => {
          confirmAction("Delete for everyone?", "This will remove the message for everyone in this conversation.", () => handleDeleteForEveryone(item.id), { confirmLabel: "Delete", destructive: true });
        },
      });
    }
    options.push({
      text: "🗑 Delete for Me",
      style: "destructive",
      onPress: () => handleDeleteForMe(item.id),
    });

    options.push({ text: "Cancel", style: "cancel" });
    Alert.alert(item.senderName || "Message options", undefined, options);
  }

  function promptPinLabel(messageId: string) {
    const labels = ["No label", "Important", "Follow up", "Scripture reference", "Action item"];
    Alert.alert(
      "Pin this message",
      "Add a label (optional)",
      [
        ...labels.map((label) => ({
          text: label,
          onPress: async () => {
            const err = await pinMessage(messageId, label === "No label" ? undefined : label);
            if (err) showAlert("Couldn't pin message", err);
            else load();
          },
        })),
        { text: "Cancel", style: "cancel" as const },
      ]
    );
  }

  const STARTERS = [
    "👋 How are you doing?",
    "🙏 Praying for you!",
    "📖 What are you studying in the Word?",
    "✝️ Share a verse with me",
  ];

  // @mention autocomplete — only looks at a mention right at the end of the
  // current text (not wherever the cursor happens to be), since plain
  // RN TextInput doesn't expose cursor position without onSelectionChange
  // wiring; that covers the common "type @name while composing" case.
  function handleTextChange(v: string) {
    setText(v);
    if (mentionDebounceRef.current) clearTimeout(mentionDebounceRef.current);
    const match = /@([a-zA-Z0-9._]*)$/.exec(v);
    if (!match || match[1].length < 2) { setMentionResults([]); return; }
    const partial = match[1];
    mentionDebounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`${getApiUrl()}/profiles/search?q=${encodeURIComponent(partial)}`);
        const data = await res.json();
        setMentionResults(Array.isArray(data) ? data.slice(0, 5).map((r: any) => ({ username: r.username, fullName: r.fullName })) : []);
      } catch {
        setMentionResults([]);
      }
    }, 250);
  }

  function selectMention(username: string) {
    setText((prev) => prev.replace(/@([a-zA-Z0-9._]*)$/, `@${username} `));
    setMentionResults([]);
  }

  async function handleSend() {
    const body = text.trim();
    if (!body || !id || !user) return;
    const replyingTo = replyTarget?.id ?? null;
    setStartersVisible(false);
    setText("");
    setMentionResults([]);
    setReplyTarget(null);
    // Shown immediately as "Sending"; becomes Sent only once the insert (or
    // its realtime echo) confirms the row exists. A failure stays visible as
    // "Not sent · Retry" instead of silently disappearing.
    const optimistic: Message = {
      id: newMessageId(),
      conversation_id: id,
      sender_id: user.id,
      body,
      created_at: new Date().toISOString(),
      message_type: "text",
      replyToMessageId: replyingTo,
      senderName: profile?.displayName,
      senderPhotoUrl: profile?.avatarUrl ?? null,
      senderUsername: profile?.username ?? null,
      localStatus: "sending",
    };
    setMessages((prev) => [...prev, optimistic]);
    await submitMessage(optimistic);
  }

  function markPersisted(messageId: string, createdAt: string | null | undefined) {
    setMessages((prev) => prev.map((m) => (
      m.id === messageId ? { ...m, localStatus: undefined, created_at: createdAt ?? m.created_at } : m
    )));
  }

  // Persists a text message under its client-generated id. Retry-safe: if a
  // previous attempt actually reached the server (lost response), the retry
  // hits the primary key, and the existing row is verified to be this user's
  // own message in this conversation before it is treated as sent.
  async function submitMessage(msg: Message) {
    if (!user) return;
    setSending(true);
    const { data, error } = await supabase
      .from("p2p_messages")
      .insert({
        id: msg.id, conversation_id: msg.conversation_id, sender_id: user.id,
        body: msg.body, reply_to_message_id: msg.replyToMessageId ?? null,
      })
      .select("id, created_at, flagged_self_harm")
      .single();
    setSending(false);
    if (error) {
      if (error.code === "23505") {
        const { data: existing } = await supabase
          .from("p2p_messages")
          .select("id, created_at")
          .eq("id", msg.id)
          .eq("conversation_id", msg.conversation_id)
          .eq("sender_id", user.id)
          .maybeSingle();
        if (existing) { markPersisted(msg.id, existing.created_at as string); return; }
        // Id taken by an unrelated row (practically impossible): retry later under a new id.
        const freshId = newMessageId();
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, id: freshId, localStatus: "failed" } : m)));
      } else {
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, localStatus: "failed" } : m)));
      }
      showAlert("Message not sent", readableSendError(error.message));
      return;
    }
    markPersisted(msg.id, data?.created_at as string | undefined);
    if (data?.flagged_self_harm) {
      showAlert("Help is on the way", "A crisis responder from our team has been notified and will reach out to you directly.");
    }
  }

  function handleRetry(item: Message) {
    if (item.localStatus !== "failed") return;
    setMessages((prev) => prev.map((m) => (m.id === item.id ? { ...m, localStatus: "sending" } : m)));
    void submitMessage({ ...item, localStatus: "sending" });
  }

  function handleDiscardFailed(messageId: string) {
    setMessages((prev) => prev.filter((m) => !(m.id === messageId && m.localStatus === "failed")));
  }

  // Mirrors DataContext's uploadSubmissionMedia (same fetch→arrayBuffer→
  // storage.upload shape) but against the public 'voice-messages' bucket
  // (migration 070) instead of the signed-URL 'submissions' bucket, since a
  // voice note needs to render inline as soon as the message list refreshes
  // rather than requiring a signed-URL round trip per bubble.
  async function handleSendVoice(localUri: string, durationSeconds: number) {
    if (!id || !user) return;
    const replyingTo = replyTarget?.id ?? null;
    try {
      // On web, localUri is a blob: URL with no dot-extension at all, so a
      // plain split(".").pop() returns the ENTIRE URL (including "/" and ":"
      // characters) as "ext" — safe here against a wrong Content-Type (fixed
      // below) but it would still pollute the storage path with extra
      // segments. Validate before trusting it, same guard as mediaUpload.ts.
      const rawExt = localUri.split(".").pop()?.toLowerCase();
      const ext = rawExt && /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "m4a";
      const path = `${user.id}/${id}/${Date.now()}.${ext}`;
      const response = await fetch(localUri);
      const arrayBuffer = await response.arrayBuffer();
      const { error: uploadError } = await supabase.storage
        .from("voice-messages")
        .upload(path, arrayBuffer, { contentType: "audio/m4a", upsert: false });
      if (uploadError) {
        showAlert("Voice message not sent", uploadError.message);
        return;
      }
      const { data: { publicUrl } } = supabase.storage.from("voice-messages").getPublicUrl(path);

      const { data, error } = await supabase
        .from("p2p_messages")
        .insert({
          conversation_id: id, sender_id: user.id, message_type: "voice",
          media_url: publicUrl, media_duration_seconds: durationSeconds,
          reply_to_message_id: replyingTo,
        })
        .select("id, flagged_self_harm")
        .single();
      if (error) {
        showAlert("Voice message not sent", readableSendError(error.message));
        return;
      }
      setReplyTarget(null);
      if (data?.flagged_self_harm) {
        showAlert("Help is on the way", "A crisis responder from our team has been notified and will reach out to you directly.");
      }
    } catch (e: any) {
      showAlert("Voice message not sent", e?.message ?? "Please try again.");
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 10 : 0}
    >
      <View style={[styles.container, { paddingTop: insets.top + (Platform.OS === "web" ? 67 : 0) }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.header}>
          <TouchableOpacity accessibilityLabel="Back" accessibilityRole="button" hitSlop={10} onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.textDark} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}
            disabled={isPrivateGroup ? false : !isDirect || !otherUserUsername}
            onPress={() => (isPrivateGroup && !isDirect ? router.push(`/groups/${id}` as any) : openProfile(otherUserUsername))}
            accessibilityLabel={isPrivateGroup && !isDirect ? `${title} — group profile` : undefined}
          >
            {isDirect && <Avatar photoUrl={otherUserPhotoUrl} name={title} size={32} />}
            {/* Group picture (owner 2026-12-12) — tapping it (or the name) opens the group's profile. */}
            {!isDirect && isPrivateGroup && <Avatar photoUrl={groupPhotoUrl} name={title} size={32} fallbackIcon="people" />}
            <View style={{ flexShrink: 1 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
                {isDirect && <VerificationBadge isVerified={otherUserVerified} username={title} size="small" />}
                {isDirect && otherUserOfficialType && <OfficialBadge accountType={otherUserOfficialType} size="small" />}
              </View>
              {isDirect && otherActivityLabel && (
                <View style={styles.headerActivityRow}>
                  {otherActivity[otherUserId as string] === "online" && <View style={styles.onlineDot} />}
                  <Text style={styles.headerActivityText} numberOfLines={1}>{otherActivityLabel}</Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
          {isDirect && otherUserId && !otherUserOfficialType && (
            <View style={styles.headerCallBtns}>
              {/* P2P Mail with this person — only for P2P Global administration (owner 2026-12-22: members write P2P Mail
                  to the P2P Global team only; members talk to each other here in the chat). */}
              {["super_admin", "admin_supervisor", "admin_help"].includes(String((profile as any)?.role ?? "")) ? (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`P2P Mail with ${title}`}
                  onPress={() => router.push({ pathname: "/mail", params: { with: otherUserId, name: title } } as any)} style={styles.headerIconBtn}>
                  <Ionicons name="mail-outline" size={21} color={colors.accentGreen} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity accessibilityRole="button" onPress={() => initiateCall("audio")} disabled={!!callingType} style={styles.headerIconBtn}>
                {callingType === "audio" ? <ActivityIndicator size="small" color={colors.accentGreen} /> : <Ionicons name="call-outline" size={20} color={colors.accentGreen} />}
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" onPress={() => initiateCall("video")} disabled={!!callingType} style={styles.headerIconBtn}>
                {callingType === "video" ? <ActivityIndicator size="small" color={colors.accentGreen} /> : <Ionicons name="videocam-outline" size={22} color={colors.accentGreen} />}
              </TouchableOpacity>
            </View>
          )}
          {!isDirect && isPrivateGroup && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Group info" onPress={() => router.push(`/groups/${id}` as any)} style={styles.headerIconBtn}>
              <Ionicons name="information-circle-outline" size={22} color={colors.accentGreen} />
            </TouchableOpacity>
          )}
        </View>

        {/* Help request responses now flow through the P2P email system
            instead of a permanent in-chat banner (crisis_type is a
            conversation-level flag, not a stored message, so this is a
            presentation-only exclusion — the underlying data/email workflow
            is untouched). Other crisis banner types are unaffected. */}
        {crisisType && crisisType !== "help_request" && <CrisisThreadBanner crisisType={crisisType} submittedAt={crisisSubmittedAt} />}

        {showFeedbackPrompt && (
          <TouchableOpacity accessibilityRole="button"
            style={styles.feedbackPrompt}
            onPress={() => {
              setShowFeedbackPrompt(false);
              router.push({
                pathname: "/feedback/admin-interaction",
                params: { conversationId: id, helpRequestId: helpRequestId ?? "", adminUserId: otherUserId ?? "" },
              } as any);
            }}
          >
            <Text style={styles.feedbackPromptText}>How was your support experience? Tap to share feedback.</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.accentGreen} />
          </TouchableOpacity>
        )}

        {/* Message-restoration repair — a pinned-load failure is distinct
            from "no pinned messages" (which renders nothing at all here),
            and must never block or clear normal chat history above. */}
        {pinnedLoadError && pinnedMessages.length === 0 && (
          <TouchableOpacity accessibilityRole="button" style={styles.pinnedErrorRow} onPress={() => load()} activeOpacity={0.7}>
            <Ionicons name="warning-outline" size={14} color={colors.textMuted} />
            <Text style={styles.pinnedErrorText}>Couldn't load pinned messages · Tap to retry</Text>
          </TouchableOpacity>
        )}

        {pinnedMessages.length > 0 && (
          <View style={styles.pinnedBar}>
            <TouchableOpacity accessibilityRole="button" style={styles.pinnedBarHeader} onPress={() => setPinnedExpanded((v) => !v)}>
              <Text style={styles.pinnedBarTitle}>
                📌 {pinnedMessages.length} pinned message{pinnedMessages.length === 1 ? "" : "s"}
              </Text>
              <Ionicons name={pinnedExpanded ? "chevron-up" : "chevron-down"} size={16} color={colors.textMuted} />
            </TouchableOpacity>
            {pinnedExpanded && pinnedMessages.map((pm) => (
              <TouchableOpacity accessibilityRole="button"
                key={pm.id}
                style={styles.pinnedItem}
                onPress={() => scrollToMessage(pm.id)}
              >
                <Text style={styles.pinnedItemMeta}>{pm.senderName ?? "Someone"} · {new Date(pm.created_at).toLocaleDateString()}</Text>
                <Text style={styles.pinnedItemBody} numberOfLines={2}>{pm.body}</Text>
                {pm.pinned_label && <Text style={styles.pinnedItemLabel}>{pm.pinned_label}</Text>}
              </TouchableOpacity>
            ))}
          </View>
        )}

        {loading ? (
          <View style={styles.centerFill}>
            <ActivityIndicator color={colors.accentGreen} />
          </View>
        ) : loadError ? (
          // Message-restoration repair — a failed SELECT is now a distinct,
          // explicit state (never silently rendered as an empty chat).
          <View style={styles.centerFill}>
            <Ionicons name="warning-outline" size={32} color={colors.textMuted} />
            <Text style={styles.loadErrorText}>Couldn't load this conversation.</Text>
            <Text style={styles.loadErrorSub}>{loadError}</Text>
            <AppButton label="Retry" onPress={() => load()} style={{ marginTop: 14 }} />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={visibleMessages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: 16, gap: 8 }}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            onScrollToIndexFailed={() => {}}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            extraData={receiptRenderKey}
            renderItem={({ item }) => {
              if (item.message_type === "call_summary") {
                // sender_id is the real call initiator (calls.ts /calls/end)
                // — reusing the exact same direction rule as an ordinary
                // message, per spec, rather than a centered system notice.
                const callMine = item.sender_id === user?.id;
                const callLog = item.call_log_id ? callLogsById[item.call_log_id] : undefined;
                const isVideo = callLog?.call_type === "video";
                const isGroup = (callLog?.participants?.length ?? 0) > 2;
                const iconName = isGroup ? "people" : isVideo ? "videocam" : "call";
                // An incoming call that was never answered is "missed" from
                // this user's side — label it the way they'd expect.
                const missedIncoming = !!callLog && !callMine && callLog.status !== "ended";
                const callTitle = isGroup
                  ? "Group call"
                  : missedIncoming ? (isVideo ? "Missed video call" : "Missed voice call")
                  : isVideo ? "Video call" : "Voice call";
                let statusText = "Call";
                if (callLog) {
                  if (callLog.status === "ended") {
                    statusText = callLog.duration_seconds ? formatCallDuration(callLog.duration_seconds) : "Ended";
                  } else if (callLog.status === "declined") statusText = "Declined";
                  else if (callLog.status === "cancelled") statusText = "Cancelled";
                  else statusText = "No answer";
                }
                // Missed-call callback: an unanswered 1:1 call (either
                // direction) taps through to a fresh call of the same type,
                // via the same initiateCall the header buttons use. Answered
                // calls stay non-tappable so scrolling past history can't
                // place a call by accident.
                const canCallBack = !!callLog && !isGroup && callLog.status !== "ended"
                  && isDirect && !!otherUserId && !otherUserOfficialType;
                const CallCardWrapper = canCallBack ? TouchableOpacity : View;
                const callCardWrapperProps = canCallBack
                  ? {
                      onPress: () => initiateCall(isVideo ? "video" : "audio"),
                      disabled: !!callingType,
                      activeOpacity: 0.8,
                      accessibilityRole: "button" as const,
                      accessibilityLabel: `Call back with ${isVideo ? "video" : "voice"}`,
                    }
                  : {};
                return (
                  <View style={[styles.bubbleRow, callMine && styles.bubbleRowMine]}>
                    <CallCardWrapper style={[styles.callCard, callMine ? styles.bubbleMine : styles.bubbleTheirs]} {...callCardWrapperProps}>
                      <Ionicons name={iconName as any} size={18} color={missedIncoming ? "#B91C1C" : callMine ? "#fff" : colors.accentGreen} />
                      <View style={styles.callCardBody}>
                        <Text style={[styles.callCardTitle, callMine && styles.bubbleTextMine]}>{callTitle}</Text>
                        <View style={styles.callCardStatusRow}>
                          <Text style={[styles.callCardStatus, callMine && styles.callCardStatusMine]} numberOfLines={1}>
                            {callLog ? statusText : item.body}
                          </Text>
                          <Text style={[styles.callCardTime, callMine && styles.callCardStatusMine]}>
                            {formatCallTimestamp(item.created_at)}
                          </Text>
                        </View>
                        {canCallBack && (
                          <Text style={[styles.callCardStatus, callMine && styles.callCardStatusMine, { marginTop: 2 }]}>
                            Tap to call back
                          </Text>
                        )}
                      </View>
                    </CallCardWrapper>
                  </View>
                );
              }
              const mine = item.sender_id === user?.id;
              const status = mine && isReceiptEligible(item)
                ? deriveOutgoingStatus(item, members, receipts[item.id], receiptsOk)
                : undefined;
              return (
                <MessageBubbleRow
                  item={item}
                  mine={mine}
                  status={status}
                  onPressStatus={
                    item.localStatus === "failed" ? () => handleRetry(item)
                      : !item.localStatus && receiptsOk ? () => setInfoMessageId(item.id)
                      : undefined
                  }
                  otherUserOfficialType={otherUserOfficialType}
                  replyPreviewTarget={item.replyToMessageId ? messagesById.get(item.replyToMessageId) : undefined}
                  reactions={reactionsByMessage[item.id] ?? []}
                  currentUserId={user?.id}
                  onLongPress={() => handleLongPressMessage(item)}
                  onOpenProfile={() => openProfile(item.senderUsername)}
                  onSwipeReply={() => { if (!item.deletedAt && !item.localStatus) setReplyTarget(item); }}
                  onScrollToReply={() => { if (item.replyToMessageId) scrollToMessage(item.replyToMessageId); }}
                  onToggleReaction={(emoji) => handleToggleReaction(item.id, emoji)}
                />
              );
            }}
          />
        )}

        {!loading && !loadError && messages.length === 0 && startersVisible && (
          <View style={styles.startersRow}>
            {STARTERS.map((chip) => (
              <AppButton label={`${chip}`} onPress={() => { setText(chip); setStartersVisible(false); }} variant="secondary" size="sm" key={chip} />
            ))}
          </View>
        )}

        {mentionResults.length > 0 && (
          <View style={styles.mentionDropdown}>
            {mentionResults.map((r) => (
              <TouchableOpacity accessibilityRole="button"
                key={r.username}
                style={styles.mentionRow}
                onPress={() => selectMention(r.username)}
              >
                <Text style={styles.mentionRowUsername}>@{r.username}</Text>
                {r.fullName ? <Text style={styles.mentionRowName}>{r.fullName}</Text> : null}
              </TouchableOpacity>
            ))}
          </View>
        )}

        {replyTarget && (
          <View style={styles.replyPreviewBar}>
            <View style={styles.replyPreviewBarAccent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.replyPreviewBarName} numberOfLines={1}>
                Replying to {replyTarget.sender_id === user?.id ? "yourself" : (replyTarget.senderName ?? "message")}
              </Text>
              <Text style={styles.replyPreviewBarText} numberOfLines={1}>
                {replyTarget.message_type === "voice" ? "🎤 Voice message" : (replyTarget.body ?? "")}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close" accessibilityRole="button" onPress={() => setReplyTarget(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        )}

        <View style={[styles.inputRow, { paddingBottom: insets.bottom + 10 }]}>
          {!recordingActive && (
            <IconButton icon="happy-outline" accessibilityLabel="Open emoji picker" onPress={() => { Keyboard.dismiss(); pendingReactionTargetRef.current = null; setEmojiPickerOpen(true); }} size="sm" color={colors.textMuted} />
          )}
          {!recordingActive && (
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={handleTextChange}
              placeholder={privacyPlaceholder}
              placeholderTextColor={colors.textMuted}
              multiline
            />
          )}
          {!recordingActive && text.trim() ? (
            <TouchableOpacity accessibilityLabel="Send" accessibilityRole="button" hitSlop={10} style={styles.sendBtn} onPress={handleSend} disabled={sending}>
              <Ionicons name="send" size={18} color="#fff" />
            </TouchableOpacity>
          ) : (
            // Single stable instance — must stay mounted at this same JSX
            // position across the whole recording lifecycle (recordingActive
            // flips true mid-flight while text stays empty, so this branch
            // never swaps away underneath it). Two separate mount points for
            // this component would unmount/remount it mid-recording and
            // orphan the in-progress Audio.Recording object.
            <AudioRecorder onSubmit={handleSendVoice} onActiveChange={setRecordingActive} />
          )}
        </View>

        <EmojiPicker
          open={emojiPickerOpen}
          onClose={() => setEmojiPickerOpen(false)}
          onEmojiSelected={(e: EmojiType) => {
            if (pendingReactionTargetRef.current) {
              handleToggleReaction(pendingReactionTargetRef.current, e.emoji);
              pendingReactionTargetRef.current = null;
            } else {
              setText((prev) => prev + e.emoji);
            }
          }}
          enableSearchBar
          enableRecentlyUsed
          categoryPosition="top"
          theme={{
            backdrop: "rgba(0,0,0,0.4)",
            knob: colors.borderBeige,
            container: colors.card,
            header: colors.textDark,
            skinTonesContainer: colors.cardBeige,
            category: {
              icon: colors.textMuted, iconActive: colors.accentGreen,
              container: "transparent", containerActive: `${colors.accentGreen}1f`,
            },
            search: { background: colors.cardBeige, text: colors.textDark, placeholder: colors.textMuted, icon: colors.textMuted },
          }}
        />

        <Modal visible={!!reactionPickerFor} transparent animationType="fade" onRequestClose={() => setReactionPickerFor(null)}>
          <TouchableOpacity accessibilityRole="button" style={styles.reactionModalBackdrop} activeOpacity={1} onPress={() => setReactionPickerFor(null)}>
            <View style={styles.reactionModalCard}>
              {SUGGESTED_REACTIONS.map((emoji) => (
                <TouchableOpacity
                  key={emoji}
                  style={styles.reactionModalEmojiBtn}
                  onPress={() => { if (reactionPickerFor) handleToggleReaction(reactionPickerFor, emoji); }}
                  accessibilityRole="button"
                  accessibilityLabel={`React with ${emoji}`}
                >
                  <Text style={styles.reactionModalEmoji}>{emoji}</Text>
                </TouchableOpacity>
              ))}
              <IconButton icon="add-circle-outline" accessibilityLabel="Choose a different emoji reaction" onPress={() => {
                  pendingReactionTargetRef.current = reactionPickerFor;
                  setReactionPickerFor(null);
                  setEmojiPickerOpen(true);
                }} color={colors.textMuted} />
            </View>
          </TouchableOpacity>
        </Modal>

        <MessageInfoSheet
          supabase={supabase}
          messageId={infoMessageId}
          sentAt={infoMessageId ? messagesById.get(infoMessageId)?.created_at ?? null : null}
          onClose={() => setInfoMessageId(null)}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.lightCream },
  header: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.borderBeige,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: "700", color: colors.textDark, fontFamily: "Inter_700Bold" },
  headerActivityRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1 },
  headerActivityText: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accentGreen },
  headerCallBtns: { flexDirection: "row", gap: 4 },
  headerIconBtn: { padding: 6, width: 34, alignItems: "center" },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  loadErrorText: { fontSize: 15, fontWeight: "600", color: colors.textDark, fontFamily: "Inter_600SemiBold", marginTop: 10 },
  loadErrorSub: { fontSize: 13, color: colors.textMuted, fontFamily: "Inter_400Regular", marginTop: 4, textAlign: "center", paddingHorizontal: 40 },
  callCard: {
    flexDirection: "row", alignItems: "center", gap: 10,
    borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, minWidth: 170,
  },
  callCardBody: { flex: 1 },
  callCardTitle: { fontSize: 14, fontWeight: "600", color: colors.textDark, fontFamily: "Inter_600SemiBold" },
  callCardStatusRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 2, gap: 8 },
  callCardStatus: { flex: 1, fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  callCardStatusMine: { color: "rgba(255,255,255,0.85)" },
  callCardTime: { fontSize: 11, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  bubbleRow: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubbleAvatar: { marginBottom: 2 },
  bubbleStack: { maxWidth: "78%" },
  bubble: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleTheirs: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige },
  bubbleMine: { backgroundColor: colors.accentGreen },
  senderName: { fontSize: 11, fontWeight: "600", color: colors.accentText!, marginBottom: 2, fontFamily: "Inter_600SemiBold" },
  bubbleText: { fontSize: 14, color: colors.textDark, fontFamily: "Inter_400Regular" },
  officialResponseRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 4 },
  officialResponseLabel: { fontSize: 11, color: colors.textMuted, fontFamily: "Inter_400Regular", flexShrink: 1 },
  feedbackPrompt: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    marginHorizontal: 16, marginTop: 10, padding: 12,
    backgroundColor: `${colors.accentGreen}14`, borderWidth: 1, borderColor: `${colors.accentGreen}4d`, borderRadius: 10,
  },
  feedbackPromptText: { fontSize: 13, color: colors.textDark, fontFamily: "Inter_500Medium", flex: 1, marginRight: 8 },
  pinIcon: { position: "absolute", top: 4, right: 4 },
  pinnedErrorRow: {
    flexDirection: "row", alignItems: "center", gap: 6,
    marginHorizontal: 16, marginTop: 10, paddingVertical: 6,
  },
  pinnedErrorText: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  pinnedBar: {
    marginHorizontal: 16, marginTop: 10, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 10, overflow: "hidden",
  },
  pinnedBarHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 10 },
  pinnedBarTitle: { fontSize: 12, fontWeight: "600", color: colors.textDark, fontFamily: "Inter_600SemiBold" },
  pinnedItem: { padding: 10, borderTopWidth: 1, borderTopColor: colors.borderBeige },
  pinnedItemMeta: { fontSize: 10, color: colors.textMuted, fontFamily: "Inter_400Regular", marginBottom: 2 },
  pinnedItemBody: { fontSize: 13, color: colors.textDark, fontFamily: "Inter_400Regular" },
  pinnedItemLabel: {
    fontSize: 10, color: colors.accentText!, fontFamily: "Inter_600SemiBold", marginTop: 3,
    alignSelf: "flex-start", backgroundColor: `${colors.accentGreen}1a`, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2,
  },
  bubbleTextMine: { color: "#fff" },
  mentionLink: { color: "#3B82F6", fontFamily: "Inter_600SemiBold" },
  storyChip: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginTop: 6, paddingHorizontal: 10, minHeight: 32, borderRadius: 16, borderWidth: 1, borderColor: colors.accentGreen },
  storyChipMine: { borderColor: "rgba(255,255,255,0.7)" },
  storyChipText: { fontSize: 13, color: colors.accentText!, fontFamily: "Inter_600SemiBold" },
  deletedText: { fontSize: 13, fontStyle: "italic", color: colors.textMuted, fontFamily: "Inter_400Regular" },
  swipeReplyIconWrap: { width: 56, alignItems: "center", justifyContent: "center" },
  replyQuote: {
    borderLeftWidth: 3, borderLeftColor: colors.accentGreen, backgroundColor: `${colors.accentGreen}14`,
    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 4,
  },
  replyQuoteMine: { backgroundColor: "rgba(255,255,255,0.15)", borderLeftColor: "#fff" },
  replyQuoteName: { fontSize: 11, fontWeight: "600", color: colors.accentText!, fontFamily: "Inter_600SemiBold" },
  replyQuoteText: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  replyPreviewBar: {
    flexDirection: "row", alignItems: "center", gap: 8,
    marginHorizontal: 16, marginTop: 8, padding: 8,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 10,
  },
  replyPreviewBarAccent: { width: 3, alignSelf: "stretch", backgroundColor: colors.accentGreen, borderRadius: 2 },
  replyPreviewBarName: { fontSize: 12, fontWeight: "600", color: colors.accentText!, fontFamily: "Inter_600SemiBold" },
  replyPreviewBarText: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  mentionDropdown: {
    marginHorizontal: 16, marginBottom: 4,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige,
    borderRadius: 10, overflow: "hidden",
  },
  mentionRow: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 12, paddingVertical: 9,
    borderBottomWidth: 1, borderBottomColor: colors.borderBeige,
  },
  mentionRowUsername: { fontSize: 13, fontWeight: "600", color: colors.accentText!, fontFamily: "Inter_600SemiBold" },
  mentionRowName: { fontSize: 12, color: colors.textMuted, fontFamily: "Inter_400Regular" },
  startersRow: {
    flexDirection: "row", flexWrap: "wrap", gap: 8,
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4,
    borderTopWidth: 1, borderTopColor: colors.borderBeige,
  },
  starterChip: {
    backgroundColor: `${colors.accentGreen}14`,
    borderWidth: 1, borderColor: `${colors.accentGreen}4d`,
    borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8,
  },
  starterChipText: { fontSize: 13, color: colors.accentText!, fontFamily: "Inter_500Medium" },
  inputRow: {
    flexDirection: "row", alignItems: "flex-end", gap: 8,
    paddingHorizontal: 16, paddingTop: 10,
    borderTopWidth: 1, borderTopColor: colors.borderBeige,
  },
  input: {
    flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.borderBeige,
    borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10,
    maxHeight: 100, color: colors.textDark, fontSize: 14, fontFamily: "Inter_400Regular",
  },
  sendBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: colors.accentGreen, alignItems: "center", justifyContent: "center",
  },
  bubbleEmojiOnly: { backgroundColor: "transparent", borderWidth: 0, paddingHorizontal: 0, paddingVertical: 2 },
  emojiOnlyText: { fontSize: 42, lineHeight: 50 },
  reactionRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 3 },
  reactionRowMine: { justifyContent: "flex-end" },
  reactionPill: {
    flexDirection: "row", alignItems: "center", backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.borderBeige, borderRadius: 12,
    paddingHorizontal: 7, paddingVertical: 2, minHeight: 24,
  },
  reactionPillMine: { borderColor: colors.accentGreen, backgroundColor: `${colors.accentGreen}1a` },
  reactionPillText: { fontSize: 12, fontFamily: "Inter_500Medium", color: colors.textDark },
  reactionModalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.3)", alignItems: "center", justifyContent: "center" },
  reactionModalCard: {
    flexDirection: "row", flexWrap: "wrap", gap: 6, maxWidth: 280,
    backgroundColor: colors.card, borderRadius: 20, padding: 14,
    borderWidth: 1, borderColor: colors.borderBeige,
  },
  reactionModalEmojiBtn: {
    width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
  },
  reactionModalEmoji: { fontSize: 26 },
}));
