import { withAlpha } from "@/lib/colorUtils";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, ActivityIndicator, TextInput, FlatList } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { ResponsiveGrid } from "@/components/ResponsiveGrid";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useData } from "@/contexts/DataContext";
import { useAuth, supabase } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { getApiUrl } from "@/lib/apiUrl";
import { InviteCard } from "@/components/InviteCard";
import { CircleCard } from "@/components/CircleCard";
import { AppButton } from "@/components/ui";
import { apiFetch } from "@/lib/apiClient";

interface DiscoverCircleSummary {
  id: string;
  name: string;
  memberCount: number;
  maxMembers: number;
  leaderName: string;
  isFeatured: boolean;
}

interface LiveRoomSummary {
  id: string;
  name: string;
  hostName: string;
  currentParticipants: number;
  category: string | null;
  speakingMode: "open" | "structured";
}

// P2P Global Search — one result shape shared across every searchable
// domain (routes/search.ts). Deliberately minimal: only what's needed to
// show and navigate to a result, never private fields.
interface GlobalSearchResult { type: string; id: string; title: string; subtitle?: string | null; category?: string | null; route: string }
interface GlobalSearchGroup { type: string; label: string; results: GlobalSearchResult[] }

const SEARCH_RESULT_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  person: "person-outline", curriculum: "school-outline", plan: "school-outline",
  prayer_topic: "hand-left-outline", prayer_path: "hand-left-outline",
  mission_field: "flag-outline", mission_story: "flag-outline",
  kingdom_story: "book-outline", kingdom_win: "sparkles-outline",
};

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.lightCream },
    header: { paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    headerTitle: { fontSize: 22, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    headerSub: { fontSize: 13, color: c.textMuted, marginTop: 2, fontFamily: "Inter_400Regular" },
    loading: { flex: 1, alignItems: "center", justifyContent: "center" },
    list: { padding: 20, gap: 12 },
    card: {
      flexDirection: "row", alignItems: "center", gap: 12,
      backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, padding: 14,
    },
    iconWrap: {
      width: 42, height: 42, borderRadius: 12,
      backgroundColor: withAlpha(c.accentGreen, 0.1), alignItems: "center", justifyContent: "center",
    },
    cardTitle: { fontSize: 15, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    cardSub: { fontSize: 12, color: c.textMuted, marginTop: 2, fontFamily: "Inter_400Regular" },
    countPill: {
      backgroundColor: withAlpha(c.accentGreen, 0.12), borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4,
    },
    countText: { fontSize: 13, fontWeight: "700", color: c.accentText!, fontFamily: "Inter_700Bold" },

    sectionHeading: { fontSize: 13, fontWeight: "700", color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10, marginTop: 4 },

    searchBar: {
      flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige,
      borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12,
    },
    searchInput: { flex: 1, fontSize: 14, color: c.textDark, fontFamily: "Inter_400Regular", padding: 0 },
    searchEmpty: { padding: 40, alignItems: "center", gap: 14 },
    searchEmptyTitle: { fontSize: 14, fontWeight: "600", color: c.textDark, fontFamily: "Inter_600SemiBold", textAlign: "center" },
    searchEmptySub: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 18 },
    searchResultRow: {
      flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.card, borderRadius: 14,
      borderWidth: 1, borderColor: c.borderBeige, padding: 12, marginBottom: 10,
    },
    searchAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: withAlpha(c.accentGreen, 0.15), alignItems: "center", justifyContent: "center" },
    searchAvatarText: { fontSize: 15, fontWeight: "700", color: c.accentText!, fontFamily: "Inter_700Bold" },
    searchResultUsername: { fontSize: 14, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    searchResultMeta: { fontSize: 12, color: c.textMuted, marginTop: 2, fontFamily: "Inter_400Regular" },

    liveSectionHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
    liveSectionHeading: { fontSize: 13, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", letterSpacing: 0.5 },
    liveSectionAction: { fontSize: 12, fontWeight: "700", color: c.accentText!, fontFamily: "Inter_700Bold" },
    liveEmptyCard: { backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, borderRadius: 12, padding: 14, marginBottom: 16 },
    liveEmptyText: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },
    liveRoomCard: {
      flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.card, borderRadius: 14,
      borderWidth: 1, borderColor: "rgba(220,38,38,0.25)", padding: 14, marginBottom: 10,
    },
    liveRoomTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    liveRoomName: { fontSize: 14, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", flexShrink: 1 },
    liveRoomCategoryPill: { backgroundColor: c.borderBeige, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, flexShrink: 0 },
    liveRoomCategoryText: { fontSize: 10, fontWeight: "600", color: c.textMuted, fontFamily: "Inter_600SemiBold" },
    liveRoomMeta: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 3 },
    seeAllRoomsText: { fontSize: 12, fontWeight: "600", color: c.accentText!, fontFamily: "Inter_600SemiBold", textAlign: "center", marginBottom: 16 },
    circleCard: {
      backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige,
      padding: 14, marginBottom: 10,
    },
    circleCardName: { fontSize: 14, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    circleCardMeta: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 3 },
    circlesActionsRow: { flexDirection: "row", gap: 10, marginBottom: 14 },
  });
}

// Shown inside the More tab (app/(tabs)/more.tsx), which passes its Prayer / Discover switch as topSlot.
export default function DiscoverTab({ topSlot, reselectKey = "more" }: { topSlot?: React.ReactNode; reselectKey?: string } = {}) {
  const insets = useSafeAreaInsets();
  const capsuleTopInset = useTabCapsuleTopInset(insets.top);
  const tabScrollRef = React.useRef<ScrollView>(null);
  useScrollToTopOnTabReselect(reselectKey, tabScrollRef);
  const router = useRouter();
  const { profile } = useAuth();
  const { getDiscoverablePeers, getGroups, forestStats, missions, userChurch } = useData();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { contentMaxWidth } = useLayout();

  const [loading, setLoading] = useState(true);
  const [peerCount, setPeerCount] = useState(0);
  const [groupCount, setGroupCount] = useState(0);
  const [circles, setCircles] = useState<DiscoverCircleSummary[]>([]);
  const [liveRooms, setLiveRooms] = useState<LiveRoomSummary[]>([]);
  const [showAllRooms, setShowAllRooms] = useState(false);
  const [joiningRoomId, setJoiningRoomId] = useState<string | null>(null);
  const { t } = useTranslation();

  const [searchQuery, setSearchQuery] = useState("");
  const [searchGroups, setSearchGroups] = useState<GlobalSearchGroup[]>([]);
  const [searching, setSearching] = useState(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // P2P Global Search — the SAME search field, extended from people-only
  // (/profiles/search) into a single bounded multi-domain call
  // (routes/search.ts). Debounce (300ms) and minimum query length (2)
  // unchanged from the original people-search implementation.
  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    const q = searchQuery.trim();
    if (q.length < 2) { setSearchGroups([]); setSearching(false); return; }
    setSearching(true);
    searchDebounceRef.current = setTimeout(async () => {
      try {
        const res = await apiFetch(`/search?q=${encodeURIComponent(q)}`);
        const body = await res.json();
        setSearchGroups(res.ok ? body.groups ?? [] : []);
      } catch {
        setSearchGroups([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => { if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current); };
  }, [searchQuery]);

  const totalSearchResults = searchGroups.reduce((sum, g) => sum + g.results.length, 0);

  const loadLiveRooms = useCallback(async () => {
    try {
      const res = await fetch(`${getApiUrl()}/calls/rooms`);
      const data = await res.json();
      // An error reply (401/500 with a JSON body) must not crash the tab.
      setLiveRooms(Array.isArray(data) ? data : []);
    } catch {
      setLiveRooms([]);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const [peers, groups] = await Promise.all([
      getDiscoverablePeers(),
      getGroups(),
      loadLiveRooms(),
    ]);
    setPeerCount(peers.length);
    setGroupCount(groups.length);
    try {
      const res = await fetch(`${getApiUrl()}/circles?status=forming,active`);
      const data = (await res.json()) as DiscoverCircleSummary[];
      const sorted = Array.isArray(data) ? [...data].sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured)) : [];
      setCircles(sorted.slice(0, 4));
    } catch {
      setCircles([]);
    }
    setLoading(false);
  }, [getDiscoverablePeers, getGroups, loadLiveRooms]);

  useEffect(() => { load(); }, [load]);

  // Live-updated LIVE NOW section — new rooms opening/closing or their
  // participant counts changing over time.
  useEffect(() => {
    const channel = supabase
      .channel("discover_break_rooms")
      .on("postgres_changes", { event: "*", schema: "public", table: "p2p_break_rooms" }, () => { loadLiveRooms(); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loadLiveRooms]);

  async function joinRoom(roomId: string) {
    if (!profile?.id || joiningRoomId) return;
    setJoiningRoomId(roomId);
    router.push({ pathname: "/call/room" as any, params: { roomId } });
    setJoiningRoomId(null);
  }

  const topPad = insets.top + capsuleTopInset + (Platform.OS === "web" ? 67 : 0);

  const cards = [
    { key: "peers", icon: "people-outline" as const, title: t("discover.discoverablePeers"), count: peerCount, sub: t("discover.discoverablePeersSub"), route: "/connect/discover" as const },
    { key: "groups", icon: "people-circle-outline" as const, title: t("discover.peerGroups"), count: groupCount, sub: t("discover.peerGroupsSub"), route: "/connect/groups" as const },
    { key: "smart-match", icon: "sparkles-outline" as const, title: t("discover.smartMatch"), count: null, sub: t("discover.smartMatchSub"), route: "/connect/smart-match" as const },
    // Every way to find a study partner lives here (the old /connect hub redirects to this tab).
    { key: "someone-i-know", icon: "person-circle-outline" as const, title: "Choose Someone I Know", count: null, sub: "Send a Peer Guide request to someone you trust", route: "/connect/by-username?type=peer_guide" as const },
    { key: "invite", icon: "mail-outline" as const, title: "Invite a Peer", count: null, sub: "Send a study invitation to someone you know", route: "/connect/invite" as const },
    { key: "username", icon: "at-outline" as const, title: "Find by Username", count: null, sub: "Already know their @username? Connect directly", route: "/connect/by-username" as const },
    { key: "connections", icon: "checkmark-done-circle-outline" as const, title: "P2P Connections", count: null, sub: "Incoming, sent and accepted connections", route: "/connections" as const },
    { key: "countries", icon: "earth-outline" as const, title: t("discover.countriesReached"), count: forestStats.countriesReached.length, sub: t("discover.countriesReachedSub"), route: "/living-tree" as const },
    // Owner 2026-12-12: Missions moved to the More tab's top switch (Prayer | Discover | Missions); About P2P — the 11
    // introduction films — takes its place here (it still opens full screen in More).
    { key: "about", icon: "play-circle-outline" as const, title: t("introVideos.aboutP2P", "About P2P"), count: null, sub: t("missions.v2.aboutSub"), route: "/(tabs)/more?section=about" as const },
  ];

  return (
    <View style={[styles.container, { paddingTop: topPad }]}>
      <View style={[{ flex: 1 }, centeredMaxWidth(contentMaxWidth)]}>
      {topSlot}
      <View style={[styles.header, { paddingTop: 20 }]}>
        <Text style={styles.headerTitle}>{t("discover.title")}</Text>
        <Text style={styles.headerSub}>{t("discover.subtitle")}</Text>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search P2P"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity accessibilityLabel="Close" accessibilityRole="button" onPress={() => setSearchQuery("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {searchQuery.trim().length >= 2 ? (
        searching ? (
          <View style={styles.loading}><ActivityIndicator color={colors.accentGreen} /></View>
        ) : totalSearchResults === 0 ? (
          <View style={styles.searchEmpty}>
            <Text style={styles.searchEmptyTitle}>No results for "{searchQuery.trim()}"</Text>
            <Text style={styles.searchEmptySub}>Try another search, or check the spelling.</Text>
          </View>
        ) : (
          <ScrollView ref={tabScrollRef} contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 100 }]}>
            {searchGroups.map((group) => (
              <View key={group.type} style={{ marginBottom: 18 }}>
                <Text style={styles.sectionHeading}>{group.label}</Text>
                {group.results.map((r) => (
                  <TouchableOpacity accessibilityRole="button" key={`${r.type}-${r.id}`} style={styles.searchResultRow} activeOpacity={0.8} onPress={() => router.push(r.route as any)}>
                    <View style={styles.searchAvatar}>
                      <Ionicons name={SEARCH_RESULT_ICONS[r.type] ?? "search-outline"} size={18} color={colors.accentGreen} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.searchResultUsername} numberOfLines={1}>{r.title}</Text>
                      {(!!r.subtitle || !!r.category) && (
                        <Text style={styles.searchResultMeta} numberOfLines={1}>{[r.category, r.subtitle].filter(Boolean).join(" · ")}</Text>
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </ScrollView>
        )
      ) : loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accentGreen} />
        </View>
      ) : (
        <ScrollView ref={tabScrollRef} contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 100 }]} showsVerticalScrollIndicator={false}>
          {/* My Community — one way into the person's Family Circles, church,
              gatherings and community learning (moved here from Home). */}
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="My Community. Your Family Circles, church, gatherings and learning" style={[styles.card, { marginBottom: 16 }]} activeOpacity={0.85} onPress={() => router.push("/community" as any)}>
            <View style={[styles.iconWrap, { backgroundColor: "rgba(232,135,58,0.15)" }]}>
              <Ionicons name="home" size={22} color="#E8873A" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>My Community</Text>
              <Text style={styles.cardSub}>Your Family Circles, church, gatherings and learning</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.borderBeige} />
          </TouchableOpacity>

          <View style={styles.liveSectionHeaderRow}>
            <Text style={styles.liveSectionHeading}>🔴 LIVE NOW</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => router.push("/call/create-room" as any)}>
              <Text style={styles.liveSectionAction}>+ Start a Room</Text>
            </TouchableOpacity>
          </View>
          {liveRooms.length === 0 ? (
            <View style={styles.liveEmptyCard}>
              <Text style={styles.liveEmptyText}>No rooms are live right now — be the first to start one.</Text>
            </View>
          ) : (
            <>
              {(showAllRooms ? liveRooms : liveRooms.slice(0, 3)).map((r) => (
                <View key={r.id} style={styles.liveRoomCard}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.liveRoomTitleRow}>
                      <Text style={styles.liveRoomName} numberOfLines={1}>{r.name}</Text>
                      {!!r.category && (
                        <View style={styles.liveRoomCategoryPill}>
                          <Text style={styles.liveRoomCategoryText} numberOfLines={1}>{r.category}</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.liveRoomMeta}>
                      Hosted by {r.hostName} · {r.currentParticipants} listening{r.speakingMode === "structured" ? " · Structured" : ""}
                    </Text>
                  </View>
                  <AppButton label="Join" onPress={() => joinRoom(r.id)} disabled={joiningRoomId === r.id} />
                </View>
              ))}
              {liveRooms.length > 3 && (
                <TouchableOpacity accessibilityRole="button" onPress={() => setShowAllRooms((v) => !v)}>
                  <Text style={styles.seeAllRoomsText}>{showAllRooms ? "Show fewer rooms" : `See all ${liveRooms.length} rooms`}</Text>
                </TouchableOpacity>
              )}
            </>
          )}

          <ResponsiveGrid minItemWidth={340} maxColumns={3} gap={12}>
          {cards.map((c) => (
            <TouchableOpacity accessibilityRole="button" key={c.key} style={styles.card} activeOpacity={0.85} onPress={() => router.push(c.route as any)}>
              <View style={styles.iconWrap}>
                <Ionicons name={c.icon} size={22} color={colors.accentGreen} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{c.title}</Text>
                <Text style={styles.cardSub}>{c.sub}</Text>
              </View>
              {c.count !== null && (
                <View style={styles.countPill}>
                  <Text style={styles.countText}>{c.count}</Text>
                </View>
              )}
              <Ionicons name="chevron-forward" size={16} color={colors.borderBeige} />
            </TouchableOpacity>
          ))}
          </ResponsiveGrid>

          <Text style={styles.sectionHeading}>Peer Circles</Text>
          <View style={styles.circlesActionsRow}>
            <AppButton label="Start a Circle" onPress={() => router.push("/circles/create" as any)} icon="add-circle-outline" style={{ flex: 1 }} />
            <AppButton label="Find a Circle" onPress={() => router.push("/circles/discover" as any)} variant="outline" icon="search" style={{ flex: 1 }} />
          </View>
          {circles.map((c) => (
            <CircleCard
              key={c.id}
              name={c.name}
              leaderName={c.leaderName}
              memberCount={c.memberCount}
              maxMembers={c.maxMembers}
              onPress={() => router.push(`/circles/${c.id}` as any)}
            />
          ))}

          <Text style={styles.sectionHeading}>⛪ Churches on P2P Global</Text>
          {profile?.isMinistryLeader && !userChurch && (
            <AppButton label="Register Your Church — Free" onPress={() => router.push("/church/register" as any)} icon="add-circle-outline" style={{ flex: 1 }} />
          )}
          {!userChurch && (
            <TouchableOpacity accessibilityRole="button" style={styles.circleCard} activeOpacity={0.85} onPress={() => router.push("/church/join" as any)}>
              <Text style={styles.circleCardName}>Join Your Church Community</Text>
              <Text style={styles.circleCardMeta}>Has your church registered on P2P Global? Join with their invite code.</Text>
            </TouchableOpacity>
          )}
          {/* Your own church is opened from the community overview (app/community.tsx). */}

          <InviteCard label="🌾 Plant a grain — invite someone to P2P Global" buttonText="Share your invite link" />
        </ScrollView>
      )}
      </View>
    </View>
  );
}
