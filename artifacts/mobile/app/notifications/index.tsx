import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { useAuth } from "@/contexts/AuthContext";
import { useData, AppNotification } from "@/contexts/DataContext";
import { getCurrentGroupStudy } from "@/lib/groupStudy";
import { getApiUrl } from "@/lib/apiUrl";
import { pathForNotification } from "@/lib/push";
import SettingsSubHeader from "@/components/SettingsSubHeader";
import { NotificationRow } from "@/components/notifications/NotificationRow";
import { NOTIFICATION_PAGE_SIZE } from "@/lib/notificationModel";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
import { getMyAnnouncements, type Broadcast } from "@/lib/broadcastsApi";


// Every Study Together notification type shares this prefix — one rule
// covers the whole lifecycle (invitation received/accepted/declined,
// leader transfer, removed, ended) without listing each type by name here,
// so a future addition to the family is categorized automatically.
function categoryFor(type: string | null): { emoji: string; label: string } | null {
  if (type?.startsWith("study_")) return { emoji: "📖", label: "Study Together" };
  return null;
}

// Types with a live destination worth checking before navigating — every
// other type (accepted/declined/removed) is informational-only, matching
// C7's original reasoning: there's no honest "current state" screen to send
// the user to for something that already fully happened.
const NAVIGABLE_TYPES = new Set(["study_leader_transfer", "study_invitation_received", "study_ended"]);

// Study Together C7 — minimal production Notification Center. No prior
// browsable inbox existed in the app (p2p_notifications previously drove
// only a single narrow realtime trigger for circle_session_start); this is
// the first general-purpose list/read UI for it, deliberately kept small
// per the spec's own anti-spam instruction rather than a full social feed.
export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { profile: viewer } = useAuth();
  const { getMyNotifications, markNotificationRead, markAllNotificationsRead } = useData();

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [navigatingId, setNavigatingId] = useState<string | null>(null);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  // Requests already responded to from this screen, keyed by requestId —
  // the notification row itself doesn't change, so this is how the Accept/
  // Decline buttons disappear immediately without waiting for a reload.
  const [respondedRequestIds, setRespondedRequestIds] = useState<Set<string>>(new Set());
  const hasUnread = notifications.some((n) => !n.isRead);
  // Filters + pinned official announcements (brief 2026-12-15 §3). One Notifications Centre — the Messages bell opens it.
  const [filter, setFilter] = useState<"all" | "unread" | "announcements">("all");
  const [pinned, setPinned] = useState<Broadcast[]>([]);
  useEffect(() => { getMyAnnouncements().then((r) => setPinned(r.announcements.filter((a) => a.pinned && a.status !== "withdrawn"))).catch(() => setPinned([])); }, []);
  const isAnnouncement = (t: string | null | undefined) => t === "p2p_announcement" || t === "p2p_service_notice";
  const shown = notifications.filter((n) => (filter === "unread" ? !n.isRead : filter === "announcements" ? isAnnouncement(n.notificationType) : true));

  async function handleConnectionRespond(n: AppNotification, response: "accepted" | "declined") {
    const requestId = n.data?.requestId as string | undefined;
    if (!requestId || !viewer?.id || respondingId) return;
    setRespondingId(n.id);
    try {
      const res = await fetch(`${getApiUrl()}/connections/${requestId}/respond`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ responderId: viewer.id, response }),
      });
      if (res.ok) {
        setRespondedRequestIds((prev) => new Set(prev).add(requestId));
        markOneRead(n);
      } else {
        const body = await res.json();
        showAlert("Couldn't respond", body.error ?? "This request may have already been handled.");
        setRespondedRequestIds((prev) => new Set(prev).add(requestId));
      }
    } catch {
      showAlert("Couldn't respond", "Please check your connection and try again.");
    } finally {
      setRespondingId(null);
    }
  }

  async function handleMarkAllRead() {
    setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })));
    await markAllNotificationsRead();
  }

  const load = useCallback(async () => {
    setLoading(true);
    const page = await getMyNotifications({ limit: NOTIFICATION_PAGE_SIZE });
    setNotifications(page);
    setHasMore(page.length === NOTIFICATION_PAGE_SIZE);
    setLoading(false);
  }, [getMyNotifications]);

  useEffect(() => { load(); }, [load]);

  async function loadMore() {
    const last = notifications[notifications.length - 1];
    if (!last || loadingMore) return;
    setLoadingMore(true);
    const page = await getMyNotifications({ limit: NOTIFICATION_PAGE_SIZE, before: last.createdAt });
    setNotifications((prev) => [...prev, ...page.filter((p) => !prev.some((x) => x.id === p.id))]);
    setHasMore(page.length === NOTIFICATION_PAGE_SIZE);
    setLoadingMore(false);
  }

  // Marks only this notification; the row turns read immediately and is
  // restored if the server refuses (the shared count reconciles itself).
  function markOneRead(n: AppNotification) {
    if (n.isRead) return;
    setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
    void markNotificationRead(n.id).then((r) => {
      if (r === "failed") setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: false } : x)));
    });
  }

  async function handlePress(n: AppNotification) {
    markOneRead(n);

    // Missed call — same destination as tapping its push (the thread's
    // missed-call card calls straight back).
    if (n.notificationType === "missed_call") {
      router.push(pathForNotification("missed_call", n.data) as any);
      return;
    }
    // Study Together shared study (migration 216) and shared Scripture
    // collections (220) — same destination as the push.
    if ((n.notificationType ?? "").startsWith("shared_study_") || n.notificationType === "scripture_collection_shared") {
      const path = pathForNotification(n.notificationType, n.data);
      if (path !== "/notifications") router.push(path as any);
      return;
    }
    // Family Circle join request / approval (invite links) — same
    // destination as tapping the push.
    if (n.notificationType === "family_join_request" || n.notificationType === "family_join_approved" || n.notificationType === "assignment_reviewed" || n.notificationType === "prayer_request_comment" || (n.notificationType ?? "").startsWith("mission_") || (n.notificationType ?? "").startsWith("content_review_") || isAnnouncement(n.notificationType)) {
      const path = pathForNotification(n.notificationType, n.data);
      if (path !== "/notifications") router.push(path as any);
      return;
    }

    // C7.6 — deep link, with an honest fallback if the session/call has
    // since ended rather than navigating into a broken/stale screen. Shared
    // across every navigable Study Together type (leader transfer, an
    // invitation worth reopening, or a just-ended session) since all three
    // resolve to the same "is this call still live" check and the same
    // call-screen destination.
    if (NAVIGABLE_TYPES.has(n.notificationType ?? "") && n.data?.callId) {
      setNavigatingId(n.id);
      try {
        const current = await getCurrentGroupStudy(n.data.callId as string);
        if (current.callEnded || !current.channelName) {
          showAlert("Session ended", "This study session is no longer active.");
        } else {
          router.push({
            pathname: current.callType === "video" ? "/call/video" : "/call/audio",
            params: {
              channelName: current.channelName, callLogId: n.data.callId as string,
              conversationId: current.conversationId ?? "", callType: current.callType ?? "audio",
              isInitiator: "false",
            },
          } as any);
        }
      } catch {
        showAlert("Couldn't open this", "This study session may no longer be available.");
      } finally {
        setNavigatingId(null);
      }
    }
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + (Platform.OS === "web" ? 67 : 0) }]}>
      <SettingsSubHeader title="Notifications" />
      {hasUnread && (
        <TouchableOpacity style={styles.markAllRow} onPress={handleMarkAllRead} accessibilityRole="button" accessibilityLabel="Mark all as read">
          <Text style={styles.markAllText}>Mark all as read</Text>
        </TouchableOpacity>
      )}
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }} accessibilityRole="tablist">
          {([["all", "All"], ["unread", "Unread"], ["announcements", "Announcements"]] as const).map(([k, l]) => (
            <TouchableOpacity key={k} onPress={() => setFilter(k)} accessibilityRole="tab" accessibilityState={{ selected: filter === k }}
              style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: filter === k ? colors.accentGreen : colors.borderBeige, backgroundColor: filter === k ? colors.accentGreen : colors.card, justifyContent: "center" }}>
              <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: filter === k ? "#FFFFFF" : colors.textMid }}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {pinned.length && filter !== "unread" ? pinned.map((a) => (
          <TouchableOpacity key={a.id} onPress={() => router.push(`/announcement/${a.id}` as any)} accessibilityRole="button" style={[styles.row, { borderColor: colors.accentGreen, flexDirection: "row", gap: 12, alignItems: "center" }]}>
            <Text style={{ fontSize: 18 }}>📌</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.categoryLabel}>P2P GLOBAL · PINNED</Text>
              <Text style={styles.rowTitle} numberOfLines={2}>{a.title}</Text>
              {a.summary || a.body ? <Text style={styles.rowMessage} numberOfLines={2}>{a.summary || a.body.replace(/[#*]/g, "")}</Text> : null}
            </View>
          </TouchableOpacity>
        )) : null}
        {loading ? (
          <ActivityIndicator color={colors.accentGreen} style={{ marginTop: 30 }} />
        ) : shown.length === 0 ? (
          <Text style={styles.emptyText}>{filter === "unread" ? "You're all caught up." : filter === "announcements" ? "No announcements yet." : "No notifications yet."}</Text>
        ) : (
          shown.map((n) => {
            const category = categoryFor(n.notificationType);
            const requestId = n.data?.requestId as string | undefined;
            const showConnectionActions =
              n.notificationType === "connection_request" &&
              n.data?.requestType === "connect" &&
              !!requestId &&
              !respondedRequestIds.has(requestId);
            return (
              <View key={n.id} style={[styles.row, styles.rowColumn, !n.isRead && styles.rowUnread]}>
                <NotificationRow n={n} category={category} busy={navigatingId === n.id} onPress={() => handlePress(n)} />
                {showConnectionActions && (
                  <View style={styles.connectionActionsRow}>
                    <AppButton label="Accept" onPress={() => handleConnectionRespond(n, "accepted")} disabled={respondingId === n.id} loading={respondingId === n.id} accessibilityLabel="Accept connection request" style={{ flex: 1 }} />
                    <AppButton label="Decline" onPress={() => handleConnectionRespond(n, "declined")} variant="outline" disabled={respondingId === n.id} accessibilityLabel="Decline connection request" style={{ flex: 1 }} />
                  </View>
                )}
              </View>
            );
          })
        )}
        {!loading && hasMore ? (
          <AppButton label="Load older notifications" onPress={loadMore} variant="tertiary" disabled={loadingMore} loading={loadingMore} accessibilityLabel="Load older notifications" />
        ) : null}
      </ScrollView>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.lightCream },
    content: { paddingHorizontal: 20, paddingTop: 16, gap: 10 },
    emptyText: { color: c.textMuted, fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 40 },
    markAllRow: { alignItems: "flex-end", justifyContent: "center", paddingHorizontal: 20, minHeight: 44 },
    loadMore: { alignItems: "center", justifyContent: "center", minHeight: 44 },
    markAllText: { color: c.accentText!, fontSize: 13, fontWeight: "600", fontFamily: "Inter_600SemiBold" },
    categoryLabel: { fontSize: 11, fontWeight: "700", color: c.accentText!, fontFamily: "Inter_700Bold", marginBottom: 2 },
    row: {
      backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, padding: 14,
    },
    rowColumn: { gap: 10 },
    rowMain: { flexDirection: "row", alignItems: "center", gap: 12 },
    rowUnread: { borderColor: c.accentGreen },
    rowTitle: { fontSize: 14, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold" },
    rowTitleUnread: { fontWeight: "700", fontFamily: "Inter_700Bold" },
    rowMessage: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 2 },
    rowDate: { fontSize: 10, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 4 },
    unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.accentGreen },
    connectionActionsRow: { flexDirection: "row", gap: 8 },
    connectionAcceptText: { color: "#fff", fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold" },
    connectionDeclineText: { color: c.accentText!, fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold" },
  });
}