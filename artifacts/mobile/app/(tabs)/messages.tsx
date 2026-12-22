import { CRISIS_RESPONSE_ENABLED } from "@/lib/crisisResponse";
import { withAlpha } from "@/lib/colorUtils";
import React, { useMemo, useState } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  Platform, ActivityIndicator, TextInput,
} from "react-native";
import { Swipeable } from "react-native-gesture-handler";
import { ChatOptionsSheet, ChatToast, type ChatOption } from "@/components/messages/ChatOptionsSheet";
import { chatRemovalAvailable, removalCopy, type ChatRemovalMode } from "@/lib/chatRemoval";
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { useData, ConversationSummary } from "@/contexts/DataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { OfficialBadge } from "@/components/OfficialBadge";
import { Avatar } from "@/components/Avatar";
import { StatusGlyph, TICK_COLORS_ON_LIGHT } from "@/components/MessageTicks";
import { statusAccessibilityLabel } from "@/lib/messageReceipts";
import { useActivityStatus } from "@/lib/presence";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { timeAgo } from "@/lib/timeFormat";
import MailHome from "@/components/messages/MailHome";
import GroupsHome from "@/components/messages/GroupsHome";
import { mailUnread } from "@/lib/mailApi";
import "@/lib/i18n";
import { withScreenBoundary } from "@/components/ScreenErrorBoundary";
import SyncStatusBanner from "@/components/offline/SyncStatusBanner";
import TC from "@/constants/colors";
import { unseenAnnouncementCount } from "@/lib/broadcastsApi";

// Three separate spaces, in this order (owner 2026-12-09): Chats (one-to-one, informal), Groups (private groups,
// Family & Church, Peer Groups, Circles and Communities) and P2P Mail (formal letters, never mixed into a chat).
// Each has its own badge.
type Section = "chats" | "mail" | "groups";
const SECTIONS: { key: Section; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: "chats", label: "Chats", icon: "chatbubble-ellipses-outline" },
  { key: "groups", label: "Groups", icon: "people-outline" },
  { key: "mail", label: "P2P Mail", icon: "mail-outline" },
];
type TabKey = "all" | "unread" | "favourites";
const TABS: { key: TabKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "favourites", label: "Favourites" },
];


function makeStyles(c: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.lightCream },
    header: {
      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      paddingHorizontal: 20, paddingBottom: 12,
    },
    headerTitle: { fontSize: 22, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    historyBtn: {
      width: 38, height: 38, borderRadius: 19, backgroundColor: withAlpha(c.accentGreen, 0.1),
      alignItems: "center", justifyContent: "center",
    },
    searchRow: {
      flexDirection: "row", alignItems: "center", gap: 8,
      marginHorizontal: 20, marginBottom: 12,
      backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige,
      borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8,
    },
    searchInput: { flex: 1, fontSize: 14, color: c.textDark, fontFamily: "Inter_400Regular" },
    sectionBar: { flexDirection: "row", marginHorizontal: 16, marginBottom: 12, padding: 4, gap: 4, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    sectionBtn: { flex: 1, minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10 },
    sectionBtnActive: { backgroundColor: c.accentGreen },
    sectionText: { fontSize: 13, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    sectionTextActive: { color: "#fff", fontFamily: "Inter_700Bold" },
    sectionBadge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: c.accentGreen },
    sectionBadgeActive: { backgroundColor: "#fff" },
    sectionBadgeText: { fontSize: 10.5, color: "#fff", fontFamily: "Inter_700Bold" },
    sectionBadgeTextActive: { color: c.accentText! },
    tabsRow: { flexDirection: "row", paddingHorizontal: 16, gap: 6, marginBottom: 8 },
    tabChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16 },
    tabChipActive: { backgroundColor: c.accentGreen },
    tabChipText: { fontSize: 12, color: c.textMid, fontFamily: "Inter_500Medium" },
    tabChipTextActive: { color: "#fff", fontWeight: "700" },
    requestsBanner: {
      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      marginHorizontal: 20, marginBottom: 8, padding: 12,
      backgroundColor: "rgba(184,134,11,0.1)", borderWidth: 1, borderColor: "rgba(184,134,11,0.3)",
      borderRadius: 12,
    },
    requestsBannerText: { fontSize: 13, fontWeight: "600", color: TC.warning!, fontFamily: "Inter_600SemiBold" },
    loadErrorBanner: {
      flexDirection: "row", alignItems: "center", gap: 8,
      marginHorizontal: 20, marginBottom: 8, padding: 12,
      backgroundColor: "rgba(184,134,11,0.1)", borderWidth: 1, borderColor: "rgba(184,134,11,0.3)",
      borderRadius: 12,
    },
    loadErrorBannerText: { flex: 1, fontSize: 12, color: "#8A6410", fontFamily: "Inter_400Regular" },
    loadErrorBannerRetry: { fontSize: 12, fontWeight: "700", color: TC.warning!, fontFamily: "Inter_700Bold" },
    contactP2PButton: {
      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      marginHorizontal: 20, marginBottom: 4, padding: 14,
      backgroundColor: withAlpha(c.accentGreen, 0.08), borderWidth: 1, borderColor: withAlpha(c.accentGreen, 0.25),
      borderRadius: 14,
    },
    contactP2PLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
    contactP2PIcon: {
      width: 40, height: 40, borderRadius: 20, backgroundColor: withAlpha(c.accentGreen, 0.15),
      alignItems: "center", justifyContent: "center",
    },
    contactP2PTitle: { fontSize: 14, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    contactP2PSubtitle: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 1 },
    myContactMessagesRow: {
      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      marginHorizontal: 20, marginBottom: 12, paddingVertical: 8,
    },
    myContactMessagesText: { fontSize: 12, color: c.textMid, fontFamily: "Inter_500Medium" },
    contactDivider: { height: 1, backgroundColor: c.borderBeige, marginBottom: 8 },
    centerFill: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 40 },
    emptyText: { fontSize: 15, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold" },
    emptySub: { fontSize: 13, color: c.textMuted, textAlign: "center", fontFamily: "Inter_400Regular" },
    row: {
      flexDirection: "row", alignItems: "center", gap: 12,
      paddingHorizontal: 20, paddingVertical: 14,
      borderBottomWidth: 1, borderBottomColor: c.borderBeige,
    },
    avatarCircle: {
      width: 46, height: 46, borderRadius: 23,
      backgroundColor: withAlpha(c.accentGreen, 0.12),
      alignItems: "center", justifyContent: "center",
    },
    rowTop: { flexDirection: "row", alignItems: "center" },
    rowTitle: { fontSize: 15, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
    rowTitleUnread: { fontWeight: "700" },
    unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.accentGreen, marginRight: 6 },
    onlineDot: {
      position: "absolute", right: 0, bottom: 0, width: 13, height: 13, borderRadius: 7,
      backgroundColor: c.accentGreen, borderWidth: 2, borderColor: c.lightCream,
    },
    systemPin: { marginLeft: 4 },
    userPin: { marginRight: 4 },
    rowSub: { fontSize: 13, color: c.textMuted, marginTop: 2, fontFamily: "Inter_400Regular" },
    rowSubLine: { flexDirection: "row", alignItems: "center", marginTop: 2 },
    rowSubFlex: { flex: 1, marginTop: 0 },
    rowTicks: { marginRight: 4 },
    rowSubUnread: { color: c.textDark, fontFamily: "Inter_500Medium" },
    rowRight: { alignItems: "flex-end", gap: 4 },
    timeText: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_400Regular" },
    unreadBadge: {
      minWidth: 20, height: 20, borderRadius: 10, backgroundColor: c.accentGreen,
      alignItems: "center", justifyContent: "center", paddingHorizontal: 5,
    },
    unreadBadgeText: { color: "#fff", fontSize: 11, fontWeight: "700", fontFamily: "Inter_700Bold" },
    rowBg: { backgroundColor: c.lightCream },
    moreBtn: { position: "absolute", right: 12, top: "50%", marginTop: -18, width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
    swipeActions: { flexDirection: "row" },
    swipeBtn: { width: 84, alignItems: "center", justifyContent: "center", gap: 4 },
    swipeMore: { backgroundColor: c.textMuted },
    swipeDelete: { backgroundColor: c.error ?? "#C62828" },
    swipeText: { color: "#fff", fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  });
}

function MessagesTab() {
  const insets = useSafeAreaInsets();
  const capsuleTopInset = useTabCapsuleTopInset(insets.top);
  const tabScrollRef = React.useRef<FlatList>(null);
  useScrollToTopOnTabReselect("messages", tabScrollRef);
  const { contentMaxWidth } = useLayout();
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const {
    conversations, conversationsLoading, conversationsLoadError, loadConversations,
    pendingConnectionRequestCount, addToFavourites, removeFromFavourites,
    pinConversation, unpinConversation, removeChat, unreadNotificationCount,
  } = useData();
  // The bell is for official P2P Global announcements only (owner 2026-12-15) — not messages or other notifications.
  const [announcementCount, setAnnouncementCount] = React.useState(0);
  const { isTablet } = useLayout();
  // Desktop and tablet layouts get a visible ⋯ button; phones use long press or swipe left.
  const showMoreButton = Platform.OS === "web" || isTablet;
  const [sheetFor, setSheetFor] = useState<ConversationSummary | null>(null);
  const [sheetConfirm, setSheetConfirm] = useState<ChatRemovalMode | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = React.useCallback(() => setToast(null), []);
  const swipeRefs = React.useRef(new Map<string, Swipeable | null>());
  // Support threads (crisis / help, pinned by P2P) always stay in the list.
  const canRemove = (c: ConversationSummary) => chatRemovalAvailable() && !c.isPinnedBySystem;
  const openSheet = (c: ConversationSummary, confirm: ChatRemovalMode | null = null) => {
    swipeRefs.current.get(c.id)?.close();
    setSheetConfirm(confirm); setSheetFor(c);
  };

  const params = useLocalSearchParams<{ section?: string }>();
  const [section, setSection] = useState<Section>("chats");
  React.useEffect(() => {
    if (params.section === "mail" || params.section === "groups" || params.section === "chats") setSection(params.section);
  }, [params.section]);
  const [mailUnreadCount, setMailUnreadCount] = useState(0);
  const [tab, setTab] = useState<TabKey>("all");
  const [search, setSearch] = useState("");
  // Online dot only here; the fuller "Active today" wording is in the chat
  // header. The server only returns peers the user may see (migration 171).
  const activity = useActivityStatus(
    conversations.filter((c) => c.type !== "group" && !c.otherUserOfficialType).map((c) => c.otherUserId),
  );

  useFocusEffect(React.useCallback(() => {
    loadConversations();
    unseenAnnouncementCount().then(setAnnouncementCount).catch(() => {});
    mailUnread().then((r) => setMailUnreadCount(r.unreadThreads)).catch(() => {});
  }, [loadConversations]));

  // Official P2P conversations (the verified P2P Official account) belong with formal correspondence:
  // they are listed in P2P Mail, not in Chats. Same conversation, same screen — only where it's found.
  const officialChats = useMemo(() => conversations.filter((c) => c.type !== "group" && !!c.otherUserOfficialType), [conversations]);
  const chats = useMemo(() => conversations.filter((c) => c.type !== "group" && !c.otherUserOfficialType), [conversations]);
  const groups = useMemo(() => conversations.filter((c) => c.type === "group"), [conversations]);
  const badge: Record<Section, number> = {
    chats: chats.filter((c) => c.unreadCount > 0).length,
    mail: mailUnreadCount + officialChats.filter((c) => c.unreadCount > 0).length,
    groups: groups.filter((c) => c.unreadCount > 0).length,
  };

  const filtered = useMemo(() => {
    let rows = chats;
    if (tab === "unread") rows = rows.filter((c) => c.unreadCount > 0);
    else if (tab === "favourites") rows = rows.filter((c) => c.isFavourite);

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((c) => (c.name ?? "").toLowerCase().includes(q));
    }
    return rows;
  }, [chats, tab, search]);

  function sheetOptions(item: ConversationSummary): ChatOption[] {
    const options: ChatOption[] = [];
    options.push({
      key: "fav", icon: item.isFavourite ? "star" : "star-outline",
      label: item.isFavourite ? "Remove from Favourites" : "Add to Favourites",
      onPress: () => { void (item.isFavourite ? removeFromFavourites(item.id) : addToFavourites(item.id)).then(loadConversations); },
    });
    // isPinnedBySystem (p2p_conversations.is_pinned_by_system, admin-only,
    // e.g. a linked help-request thread — see admin.ts's
    // /help-requests/:id/link-conversation) and isPinnedByUser
    // (p2p_conversation_settings, this action) are independent: the system
    // pin keeps a conversation sorted above user-pinned ones regardless,
    // but that's an ordering decision, not a reason to hide the user's own
    // pin/unpin toggle — official-response conversations use the exact
    // same p2p_conversation_settings mechanism as every other chat.
    options.push({
      key: "pin", icon: "pin-outline",
      label: item.isPinnedByUser ? "Unpin" : "Pin",
      onPress: () => { void (item.isPinnedByUser ? unpinConversation(item.id) : pinConversation(item.id)).then(loadConversations); },
    });
    return options;
  }
  // Long press opens the same options sheet on every platform (Alert menus don't exist on web).
  function handleLongPressRow(item: ConversationSummary) { openSheet(item); }
  const renderSwipeActions = (item: ConversationSummary) => (
    <View style={styles.swipeActions}>
      <TouchableOpacity style={[styles.swipeBtn, styles.swipeMore]} onPress={() => openSheet(item)} accessibilityRole="button" accessibilityLabel={`More options for ${item.name ?? "chat"}`}>
        <Ionicons name="ellipsis-horizontal" size={20} color="#fff" />
        <Text style={styles.swipeText}>More</Text>
      </TouchableOpacity>
      {canRemove(item) ? (
        <TouchableOpacity style={[styles.swipeBtn, styles.swipeDelete]} onPress={() => openSheet(item, "delete")} accessibilityRole="button" accessibilityLabel={`Delete chat with ${item.name ?? "this person"}`}>
          <Ionicons name="trash-outline" size={20} color="#fff" />
          <Text style={styles.swipeText}>Delete</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const emptyMessages: Record<TabKey, { title: string; sub: string }> = {
    all: { title: "No chats yet", sub: "Start a conversation from a peer's profile." },
    unread: { title: "You are all caught up ✓", sub: "No unread messages right now." },
    favourites: { title: "No favourites yet", sub: "Star conversations to find them quickly here." },
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + capsuleTopInset + (Platform.OS === "web" ? 67 : 16) }]}>
      <View style={[{ flex: 1 }, centeredMaxWidth(contentMaxWidth)]}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{t("tabs.messages")}</Text>
        {/* P2P Global announcements only (owner 2026-12-15). */}
        <View style={{ flex: 1 }} />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`P2P Global announcements${announcementCount ? `, ${announcementCount} new` : ""}`} style={[styles.historyBtn, { marginRight: 8 }]} onPress={() => { setAnnouncementCount(0); router.push("/announcements" as any); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name={announcementCount ? "notifications" : "notifications-outline"} size={20} color={colors.accentGreen} />
          {announcementCount > 0 ? <View style={{ position: "absolute", top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: "#E5484D", alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}><Text style={{ color: "#fff", fontSize: 10.5, fontFamily: "Inter_700Bold" }}>{announcementCount > 99 ? "99+" : announcementCount}</Text></View> : null}
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Call history" style={styles.historyBtn} onPress={() => router.push("/call/history" as any)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="time-outline" size={20} color={colors.accentGreen} />
        </TouchableOpacity>
      </View>

      <View style={styles.sectionBar} accessibilityRole="tablist">
        {SECTIONS.map((sc) => {
          const active = section === sc.key, n = badge[sc.key];
          return (
            <TouchableOpacity key={sc.key} accessibilityRole="tab" accessibilityState={{ selected: active }}
              accessibilityLabel={`${sc.label}${n ? `, ${n} unread` : ""}`}
              style={[styles.sectionBtn, active && styles.sectionBtnActive]} onPress={() => setSection(sc.key)}>
              <Ionicons name={sc.icon} size={16} color={active ? "#fff" : colors.textMid} />
              <Text style={[styles.sectionText, active && styles.sectionTextActive]} numberOfLines={1}>{sc.label}</Text>
              {n > 0 ? (
                <View style={[styles.sectionBadge, active && styles.sectionBadgeActive]}>
                  <Text style={[styles.sectionBadgeText, active && styles.sectionBadgeTextActive]}>{n > 99 ? "99+" : n}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* One inbox (simplification 2026-12-21): your notifications are found here too — a slim row whenever some are
          unread, and always under P2P Mail. Same Notification Center screen as Settings opens (/notifications). The bell
          above stays for official P2P Global announcements only (owner 2026-12-15). */}
      {unreadNotificationCount > 0 || section === "mail" ? (
        <TouchableOpacity accessibilityRole="button" style={styles.myContactMessagesRow} onPress={() => router.push("/notifications" as any)}
          accessibilityLabel={`Notifications${unreadNotificationCount ? `, ${unreadNotificationCount} new` : ""}`}>
          <Ionicons name="notifications-circle-outline" size={18} color={colors.accentGreen} />
          <Text style={[styles.myContactMessagesText, { flex: 1 }]}>Notifications{unreadNotificationCount ? ` · ${unreadNotificationCount > 99 ? "99+" : unreadNotificationCount} new` : ""}</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}

      {/* P2P Mail holds all formal correspondence, so Contact P2P Global (support, help and crisis team)
          lives here too — the same screens as before, just found in one place. */}
      {section === "mail" ? (<>
        <TouchableOpacity accessibilityRole="button" style={styles.contactP2PButton} onPress={() => router.push("/messages/contact-p2p" as any)}>
          <View style={styles.contactP2PLeft}>
            <View style={styles.contactP2PIcon}>
              <Text style={{ fontSize: 18 }}>✉️</Text>
            </View>
            <View>
              <Text style={styles.contactP2PTitle}>Contact P2P Global</Text>
              <Text style={styles.contactP2PSubtitle}>{CRISIS_RESPONSE_ENABLED ? "Message our support, help, or crisis team" : "Message our support or help team"}</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={styles.myContactMessagesRow} onPress={() => router.push("/messages/my-contact-messages" as any)}>
          <Text style={styles.myContactMessagesText}>My Messages to P2P Global</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </TouchableOpacity>
        {officialChats.map((item) => {
          const unread = item.unreadCount > 0;
          return (
            <TouchableOpacity key={item.id} accessibilityRole="button" style={styles.row} activeOpacity={0.8}
              accessibilityLabel={`${item.name ?? "P2P Official"}, official${unread ? `, ${item.unreadCount} unread` : ""}`}
              onPress={() => router.push(`/messages/${item.id}` as any)} onLongPress={() => handleLongPressRow(item)}>
              <Avatar photoUrl={item.otherUserPhotoUrl} name={item.name} size={46} />
              <View style={{ flex: 1 }}>
                <View style={styles.rowTop}>
                  {unread && <View style={styles.unreadDot} />}
                  <Text style={[styles.rowTitle, unread && styles.rowTitleUnread]} numberOfLines={1}>{item.name ?? "P2P Official"}</Text>
                  {item.otherUserOfficialType && <OfficialBadge accountType={item.otherUserOfficialType} size="small" />}
                </View>
                <Text style={[styles.rowSub, unread && styles.rowSubUnread]} numberOfLines={1}>{item.lastMessage ?? "Official messages from P2P Global"}</Text>
              </View>
              <View style={styles.rowRight}>
                <Text style={styles.timeText}>{timeAgo(item.lastMessageAt, "compact")}</Text>
                {unread && (
                  <View style={styles.unreadBadge}>
                    <Text style={styles.unreadBadgeText}>{item.unreadCount > 99 ? "99+" : item.unreadCount}</Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          );
        })}
        <View style={styles.contactDivider} />
        <MailHome bottomPad={insets.bottom + 90} onUnreadChange={setMailUnreadCount} />
      </>) : null}
      {section === "groups" ? <GroupsHome conversations={groups} bottomPad={insets.bottom + 90} /> : null}
      {section === "chats" ? (<>
      <View style={{ paddingHorizontal: 16 }}>
        <SyncStatusBanner offlineNote={t("sync.messagesNeedInternet", { defaultValue: "Sending messages, P2P Mail and calls need an internet connection." })} />
      </View>
      <View style={styles.searchRow}>
        <Ionicons name="search" size={16} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search chats"
          placeholderTextColor={colors.textMuted}
        />
        {search.length > 0 && (
          <TouchableOpacity accessibilityLabel="Close" accessibilityRole="button" hitSlop={10} onPress={() => setSearch("")}>
            <Ionicons name="close-circle" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.tabsRow}>
        {TABS.map((tb) => (
          <TouchableOpacity accessibilityRole="button"
            key={tb.key}
            style={[styles.tabChip, tab === tb.key && styles.tabChipActive]}
            onPress={() => setTab(tb.key)}
          >
            <Text style={[styles.tabChipText, tab === tb.key && styles.tabChipTextActive]}>{tb.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {pendingConnectionRequestCount > 0 && (
        <TouchableOpacity accessibilityRole="button" style={styles.requestsBanner} onPress={() => router.push("/connections/requests" as any)}>
          <Text style={styles.requestsBannerText}>Message Requests ({pendingConnectionRequestCount})</Text>
          <Ionicons name="chevron-forward" size={16} color={TC.warning!} />
        </TouchableOpacity>
      )}

      {/* Message-restoration repair — conversationsLoadError never means the
          list below is empty; DataContext keeps whatever was last loaded
          successfully, this just makes a real failure visible with a retry
          instead of it looking like the conversations are just gone. */}
      {conversationsLoadError && (
        <TouchableOpacity accessibilityRole="button" style={styles.loadErrorBanner} onPress={() => loadConversations()} activeOpacity={0.8}>
          <Ionicons name="warning-outline" size={16} color={TC.warning!} />
          <Text style={styles.loadErrorBannerText} numberOfLines={2}>{conversationsLoadError}</Text>
          <Text style={styles.loadErrorBannerRetry}>Retry</Text>
        </TouchableOpacity>
      )}

      {conversationsLoading && conversations.length === 0 ? (
        <View style={styles.centerFill}>
          <ActivityIndicator color={colors.accentGreen} />
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.centerFill}>
          <Ionicons name="chatbubbles-outline" size={44} color={colors.borderBeige} />
          <Text style={styles.emptyText}>{emptyMessages[tab].title}</Text>
          <Text style={styles.emptySub}>{emptyMessages[tab].sub}</Text>
        </View>
      ) : (
        <FlatList
          ref={tabScrollRef}
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 90 }}
          renderItem={({ item }) => {
            const unread = item.unreadCount > 0;
            return (
              <Swipeable
                ref={(r) => { swipeRefs.current.set(item.id, r); }}
                renderRightActions={() => renderSwipeActions(item)}
                overshootRight={false}
                friction={1.6}
                onSwipeableWillOpen={() => swipeRefs.current.forEach((r, k) => { if (k !== item.id) r?.close(); })}
              >
              {/* The ⋯ button is a sibling of the row button (a button can't contain a button). */}
              <View>
              <TouchableOpacity accessibilityRole="button"
                style={[styles.row, styles.rowBg, showMoreButton && { paddingRight: 56 }]}
                activeOpacity={0.8}
                onPress={() => router.push(`/messages/${item.id}` as any)}
                onLongPress={() => handleLongPressRow(item)}
                accessibilityHint="Long press or swipe left for options, including Delete chat"
                accessibilityActions={[{ name: "longpress", label: "Chat options" }, ...(canRemove(item) ? [{ name: "delete", label: "Delete chat" }] : [])]}
                onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "delete") openSheet(item, "delete"); else openSheet(item); }}
              >
                {item.type === "group" ? (
                  <View style={styles.avatarCircle}>
                    <Ionicons name="people" size={20} color={colors.primaryGreen} />
                  </View>
                ) : (
                  <View>
                    <Avatar photoUrl={item.otherUserPhotoUrl} name={item.name} size={46} />
                    {!!item.otherUserId && activity[item.otherUserId] === "online" && (
                      <View style={styles.onlineDot} accessibilityLabel="Active now" />
                    )}
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <View style={styles.rowTop}>
                    {unread && <View style={styles.unreadDot} />}
                    <Text style={[styles.rowTitle, unread && styles.rowTitleUnread]} numberOfLines={1}>
                      {item.name ?? "Conversation"}
                    </Text>
                    {item.otherUserOfficialType && <OfficialBadge accountType={item.otherUserOfficialType} size="small" />}
                    {item.isPinnedBySystem && !item.otherUserOfficialType && <MaterialIcons name="push-pin" size={13} color={TC.error!} style={styles.systemPin} />}
                  </View>
                  <View style={styles.rowSubLine}>
                    {item.lastMessageStatus && (
                      <View
                        style={styles.rowTicks}
                        accessible
                        accessibilityLabel={`Your last message: ${statusAccessibilityLabel(item.lastMessageStatus)}`}
                      >
                        <StatusGlyph
                          status={item.lastMessageStatus}
                          size={15}
                          palette={{ grey: colors.textMuted, read: TICK_COLORS_ON_LIGHT.read, failed: TICK_COLORS_ON_LIGHT.failed }}
                        />
                      </View>
                    )}
                    <Text style={[styles.rowSub, styles.rowSubFlex, unread && styles.rowSubUnread]} numberOfLines={1}>
                      {item.lastMessage ?? "No messages yet"}
                    </Text>
                  </View>
                </View>
                <View style={styles.rowRight}>
                  {item.isPinnedByUser && (
                    <MaterialIcons name="push-pin" size={13} color={colors.textMuted} style={styles.userPin} />
                  )}
                  <Text style={styles.timeText}>{timeAgo(item.lastMessageAt, "compact")}</Text>
                  {unread && (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadBadgeText}>{item.unreadCount > 99 ? "99+" : item.unreadCount}</Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
              {showMoreButton ? (
                <TouchableOpacity style={styles.moreBtn} onPress={() => openSheet(item)} hitSlop={6}
                  accessibilityRole="button" accessibilityLabel={`Options for ${item.name ?? "chat"}`}>
                  <Ionicons name="ellipsis-vertical" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
              </View>
              </Swipeable>
            );
          }}
        />
      )}
      </>) : null}
      </View>
      <ChatOptionsSheet
        visible={!!sheetFor}
        title={sheetFor?.name ?? "Chat"}
        isGroup={sheetFor?.type === "group"}
        options={sheetFor ? sheetOptions(sheetFor) : []}
        canRemove={!!sheetFor && canRemove(sheetFor)}
        initialConfirm={sheetConfirm}
        onRemove={async (mode) => {
          if (!sheetFor) return null;
          const err = await removeChat(sheetFor.id, mode);
          if (!err) setToast(removalCopy(mode, sheetFor.type === "group").done);
          return err;
        }}
        onClose={() => { setSheetFor(null); setSheetConfirm(null); }}
      />
      <ChatToast message={toast} onHide={hideToast} />
    </View>
  );
}

// One tab's error stays in that tab (components/ScreenErrorBoundary.tsx).
export default withScreenBoundary(MessagesTab, "tabs/messages");
