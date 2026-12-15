import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, ActivityIndicator, TextInput, useWindowDimensions, Dimensions } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { getMissionStories, getSavedMissionStories, type MissionStory } from "@/lib/missionsApi";
import { findCategory } from "@/lib/missionCategories";
import { CategoryDropdown } from "@/components/missions/CategoryDropdown";
import {
  getFeed, getCounts, getMyAccounts, getMyPosts, getMyProjects, getMyCollaborations, getMySaved, getInvitations, searchAccounts,
  ACCOUNT_KIND_LABEL, type MissionAccount, type MissionPost, type ProjectSummary, type SocialKind,
} from "@/lib/missionsNetApi";
import MissionCard, { feedItemDate, feedItemKey, type FeedItem } from "./MissionCard";
import FullFeed from "./FullFeed";
import { MHeader } from "./ui";
import CommentsSheet from "./CommentsSheet";
import MissionShareSheet from "./MissionShareSheet";
import SpotlightCard from "./spotlight/SpotlightCard";
import { getSpotlights, type Spotlight } from "@/lib/missionSpotlightsApi";

// Missions inside the More tab — Feed, Discover, Create, My Missions (owner briefs 2026-12-12). Instagram-style cards
// with like / comment / share / save on the card itself. Feed "For You" mixes member posts and the existing mission
// stories, newest first; "Following" = accounts you follow and posts they collaborate on. No ranking, no ads.

type Area = "feed" | "discover" | "create" | "mine";
type MineTab = "posts" | "projects" | "collaborations" | "saved" | "drafts";

const postItem = (p: MissionPost): FeedItem => ({ type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved });

// Missions (owner 2026-12-14): More → Missions IS the full-screen feed (components/missions/FullFeed.tsx). Discover,
// Create and My Missions are no longer tabs; the feed's top-right icons open them (app/missions/hub/[area].tsx) and
// this component shows each exactly as its tab did.
export default function MissionsHome({ topSlot, reselectKey = "more", standaloneArea }: { topSlot?: React.ReactNode; reselectKey?: string; standaloneArea?: "discover" | "create" | "mine" }) {
  if (!standaloneArea) return <FullFeed embedded topSlot={topSlot} />;
  return <MissionsHubBody reselectKey={reselectKey} standaloneArea={standaloneArea} />;
}

function MissionsHubBody({ topSlot, reselectKey = "more", standaloneArea }: { topSlot?: React.ReactNode; reselectKey?: string; standaloneArea: "discover" | "create" | "mine" }) {
  const insets = useSafeAreaInsets();
  const capsuleTopInset = useTabCapsuleTopInset(insets.top);
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTopOnTabReselect(reselectKey, scrollRef);
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const s = makeStyles(colors);
  const { contentMaxWidth } = useLayout();
  const { width: winW } = useWindowDimensions();
  const cardW = Math.min(winW, contentMaxWidth ?? winW, 680) - 32;
  const topPad = 0; // the screen header (MHeader) handles the safe area
  void capsuleTopInset;

  const [area, setAreaState] = useState<Area>(standaloneArea);
  // Switching Discover / Create / My Missions always starts at the top (owner 2026-12-14). Feed opens the
  // TOTAL-full-screen feed (app/missions/feed.tsx) — one post per screen, on every screen size.
  const setArea = (a: Area) => {
    if (a === "feed") { router.push(`/missions/feed?tab=${feedTab}` as any); return; }
    setAreaState(a); scrollRef.current?.scrollTo({ y: 0, animated: false });
  };
  const [feedTab, setFeedTab] = useState<"forYou" | "following">("forYou");
  const [mineTab, setMineTab] = useState<MineTab>("posts");
  const [items, setItems] = useState<FeedItem[]>([]);
  const [following, setFollowing] = useState<FeedItem[]>([]);
  const [stories, setStories] = useState<MissionStory[]>([]);
  const [accounts, setAccounts] = useState<MissionAccount[]>([]);
  const [invites, setInvites] = useState(0);
  const [mine, setMine] = useState<{ posts: FeedItem[]; drafts: FeedItem[]; saved: FeedItem[]; projects: ProjectSummary[]; collabProjects: ProjectSummary[]; collabPosts: FeedItem[] }>({ posts: [], drafts: [], saved: [], projects: [], collabProjects: [], collabPosts: [] });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [foundAccounts, setFoundAccounts] = useState<MissionAccount[]>([]);
  // Mission Spotlights (281) in Discover — empty (section hidden) until the server has them.
  const [spotlights, setSpotlights] = useState<Spotlight[]>([]);
  const [comments, setComments] = useState<{ kind: SocialKind; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);

  const withStoryCounts = useCallback(async (list: MissionStory[], savedIds: Set<string>): Promise<FeedItem[]> => {
    const counts = list.length ? await getCounts(list.map((x) => x.id), []).catch(() => null) : null;
    return list.map((st) => ({ type: "story", story: st, likeCount: counts?.stories?.[st.id]?.likeCount ?? 0, iLike: !!counts?.stories?.[st.id]?.iLike,
      commentCount: counts?.stories?.[st.id]?.commentCount ?? 0, saved: savedIds.has(st.id) }));
  }, []);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      // Mission fields are no longer shown — categories replace them (owner 2026-12-14). The data is kept.
      const [st, sv, feed, fol, acc, inv] = await Promise.all([
        getMissionStories({ limit: 30 }), getSavedMissionStories().catch(() => []),
        getFeed("forYou").catch(() => ({ posts: [] as MissionPost[] })), getFeed("following").catch(() => ({ posts: [] as MissionPost[] })),
        getMyAccounts().catch(() => ({ accounts: [] as MissionAccount[], pendingAdminInvites: 0 })), getInvitations().catch(() => null),
      ]);
      const savedStoryIds = new Set(sv.map((x) => x.story?.id).filter((x): x is string => !!x));
      const storyItems = await withStoryCounts(st.stories, savedStoryIds);
      setStories(st.stories);
      setItems([...feed.posts.map(postItem), ...storyItems].sort((a, b) => (feedItemDate(b) ?? "").localeCompare(feedItemDate(a) ?? "")));
      setFollowing(fol.posts.map(postItem));
      setAccounts(acc.accounts);
      getSpotlights({ limit: 12 }).then((r) => setSpotlights(r.spotlights)).catch(() => setSpotlights([]));
      setInvites(inv ? inv.adminInvites.length + inv.collabInvites.length + inv.projectInvites.length : 0);
      // My Missions
      const [pub, drafts, saved, projects, collabs] = await Promise.all([
        getMyPosts("published").catch(() => ({ posts: [] })), getMyPosts("draft").catch(() => ({ posts: [] })), getMySaved().catch(() => ({ posts: [] })),
        getMyProjects().catch(() => ({ projects: [] })), getMyCollaborations().catch(() => ({ projects: [], posts: [] })),
      ]);
      const savedStories = await withStoryCounts(sv.map((x) => x.story).filter((x): x is MissionStory => !!x), savedStoryIds);
      setMine({ posts: pub.posts.map(postItem), drafts: drafts.posts.map(postItem), saved: [...saved.posts.map(postItem), ...savedStories],
        projects: projects.projects, collabProjects: collabs.projects, collabPosts: collabs.posts.map(postItem) });
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [withStoryCounts]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const replace = (next: FeedItem) => {
    const k = feedItemKey(next);
    const swap = (list: FeedItem[]) => list.map((x) => (feedItemKey(x) === k ? next : x));
    setItems(swap); setFollowing(swap);
    setMine((m) => ({ ...m, posts: swap(m.posts), drafts: swap(m.drafts), saved: swap(m.saved), collabPosts: swap(m.collabPosts) }));
  };
  const setCommentCount = (kind: SocialKind, id: string, n: number) => {
    const k = `${kind === "posts" ? "p" : "s"}:${id}`;
    const swap = (list: FeedItem[]) => list.map((x) => (feedItemKey(x) === k ? ({ ...x, commentCount: n } as FeedItem) : x));
    setItems(swap); setFollowing(swap);
  };
  const play = (i: FeedItem) => router.push(`/missions/reels?start=${feedItemKey(i)}` as any);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cat = findCategory(category);
    const customWords = !cat && category ? category.trim().toLowerCase() : "";
    return items.filter((i) => {
      const text = i.type === "post" ? [i.post.caption, i.post.account?.name, i.post.placeLabel].join(" ") : [i.story.title, i.story.summary, i.story.missionField?.title, i.story.missionField?.country].join(" ");
      // Listed category: exact match (posts) or focus tags (stories). Custom: same custom category, or its words in the text.
      const inCat = !category || (cat
        ? (i.type === "post" ? i.post.category === cat.key : i.story.missionFocus?.some((f) => cat.focusTags.includes(f)))
        : (i.type === "post" && (i.post.category ?? "").trim().toLowerCase() === customWords) || text.toLowerCase().includes(customWords));
      return inCat && (!q || text.toLowerCase().includes(q));
    });
  }, [items, query, category]);
  const runAccountSearch = useCallback(async (q: string) => {
    setQuery(q);
    if (q.trim().length >= 2) setFoundAccounts((await searchAccounts(q.trim()).catch(() => ({ profiles: [] }))).profiles);
    else setFoundAccounts([]);
  }, []);

  // Autoplay (owner 2026-12-14): the card most on screen plays; scrolling on hands over to the next one.
  const cardRefs = useRef(new Map<string, View>());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const lastCheck = useRef(0);
  const pickActive = useCallback(() => {
    const winH = Dimensions.get("window").height;
    let best: { key: string; seen: number } | null = null;
    let pending = cardRefs.current.size;
    if (!pending) { setActiveKey(null); return; }
    for (const [key, view] of cardRefs.current) {
      view.measureInWindow((_x, y, _w, h) => {
        const seen = h > 0 ? Math.max(0, Math.min(winH, y + h) - Math.max(0, y)) / Math.min(h, winH) : 0;
        if (seen >= 0.55 && (!best || seen > best.seen)) best = { key, seen };
        if (--pending === 0) setActiveKey(best ? (best as { key: string }).key : null);
      });
    }
  }, []);
  const onScroll = useCallback(() => {
    const now = Date.now();
    if (now - lastCheck.current < 120) return;
    lastCheck.current = now;
    pickActive();
  }, [pickActive]);
  useEffect(() => { const h = setTimeout(pickActive, 400); return () => clearTimeout(h); }, [area, feedTab, items, following, loading, pickActive]);
  useFocusEffect(useCallback(() => () => setActiveKey(null), [])); // leaving the screen stops playback

  const cards = (list: FeedItem[]) => (
    <View style={{ gap: 16 }}>
      {list.map((i) => {
        const key = feedItemKey(i);
        return (
          <View key={key} collapsable={false} ref={(v) => { if (v) cardRefs.current.set(key, v); else cardRefs.current.delete(key); }}>
            <MissionCard item={i} width={cardW} active={activeKey === key} onComments={(k, id) => setComments({ kind: k, id })} onShare={setSharing} onPlay={play} onChange={replace} />
          </View>
        );
      })}
    </View>
  );
  const Empty = ({ icon, title, text, action, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; action?: string; onPress?: () => void }) => (
    <View style={s.empty}>
      <Ionicons name={icon} size={30} color={colors.textMuted} />
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyText}>{text}</Text>
      {action ? <TouchableOpacity style={s.primary} onPress={onPress} accessibilityRole="button"><Text style={s.primaryText}>{action}</Text></TouchableOpacity> : null}
    </View>
  );
  const Chip = ({ on, label, onPress, icon }: { on: boolean; label: string; onPress: () => void; icon?: string }) => (
    <TouchableOpacity onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
      {icon ? <Ionicons name={icon as any} size={14} color={on ? colors.accentGreen : colors.textMuted} /> : null}
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
  const ProjectRow = ({ p }: { p: ProjectSummary }) => (
    <TouchableOpacity style={s.row} onPress={() => router.push(`/missions/project/${p.id}` as any)} accessibilityRole="button">
      <Ionicons name="flag-outline" size={20} color={colors.accentGreen} />
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{p.title}</Text>
        <Text style={s.rowMeta}>{[p.role ? `You: ${p.role}${p.memberStatus === "invited" ? " (invited)" : ""}` : null, p.status, p.region].filter(Boolean).join(" · ")}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );

  const areas: [Area, string, keyof typeof Ionicons.glyphMap][] = [
    ["feed", t("missions.v2.feed"), "albums-outline"], ["discover", t("missions.v2.discover"), "compass-outline"],
    ["create", t("missions.v2.create"), "add-circle-outline"], ["mine", t("missions.v2.myMissions"), "person-circle-outline"],
  ];
  const needAccount = accounts.length === 0;
  const goCreate = (path: string) => router.push((needAccount && !path.startsWith("/missions/profile") && !path.startsWith("/missions/spotlight") ?"/missions/profile/new?then=" + encodeURIComponent(path) : path) as any);

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={[{ flex: 1 }, centeredMaxWidth(contentMaxWidth)]}>
        <MHeader title={area === "create" ? t("missions.v2.create") : area === "mine" ? t("missions.v2.myMissions") : t("missions.v2.discover")} />
        {topSlot}
        <View style={[s.areaRow, { display: "none" }]} accessibilityRole="tablist">
          {areas.map(([key, label, icon]) => (
            <TouchableOpacity key={key} onPress={() => setArea(key)} style={[s.areaBtn, area === key && s.areaOn]} accessibilityRole="tab" accessibilityState={{ selected: area === key }}>
              <View>
                <Ionicons name={icon} size={19} color={area === key ? colors.accentGreen : colors.textMuted} />
                {key === "mine" && invites ? <View style={s.dot} /> : null}
              </View>
              <Text style={[s.areaText, area === key && s.areaTextOn]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <ScrollView ref={scrollRef} onScroll={onScroll} onMomentumScrollEnd={pickActive} scrollEventThrottle={64} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 100, alignItems: "center" }} keyboardShouldPersistTaps="handled">
          <View style={{ width: cardW }}>
          {loading ? <ActivityIndicator color={colors.accentGreen} style={{ marginTop: 40 }} /> : failed ? (
            <Empty icon="cloud-offline-outline" title={t("missions.v2.loadFailedTitle")} text={t("missions.v2.loadFailed")} action="Try again" onPress={() => { setLoading(true); void load(); }} />
          ) : area === "feed" ? (
            <>
              <View style={s.chips}>
                <Chip on={feedTab === "forYou"} label={t("missions.v2.forYou")} onPress={() => setFeedTab("forYou")} />
                <Chip on={feedTab === "following"} label={t("missions.v2.following")} onPress={() => setFeedTab("following")} />
                <View style={{ flex: 1 }} />
                <TouchableOpacity onPress={() => router.push("/missions/reels" as any)} style={[s.chip, s.reels]} accessibilityRole="button" accessibilityLabel={t("missions.v2.watchReels")}>
                  <Ionicons name="play-circle-outline" size={15} color={colors.accentGreen} />
                  <Text style={[s.chipText, s.chipTextOn]}>{t("missions.v2.reels")}</Text>
                </TouchableOpacity>
              </View>
              {feedTab === "forYou" ? (items.length ? cards(items) : <Empty icon="earth-outline" title={t("missions.v2.emptyFeedTitle")} text={t("missions.v2.emptyFeed")} />)
                : following.length ? cards(following)
                : <Empty icon="person-add-outline" title="Follow missionaries, churches and ministries" text="Posts from accounts you follow — and posts they collaborate on — appear here. Find accounts in Discover." action="Discover accounts" onPress={() => setArea("discover")} />}
            </>
          ) : area === "discover" ? (
            <>
              <View style={s.search}>
                <Ionicons name="search" size={17} color={colors.textMuted} />
                <TextInput style={s.searchInput} value={query} onChangeText={runAccountSearch} placeholder="Search posts, accounts, places" placeholderTextColor={colors.textMuted} accessibilityLabel="Search Missions" />
              </View>
              {foundAccounts.length ? (
                <>
                  <Text style={s.heading}>Accounts</Text>
                  {foundAccounts.map((a) => (
                    <TouchableOpacity key={a.id} style={s.row} onPress={() => router.push(`/missions/profile/${a.id}` as any)} accessibilityRole="button">
                      <Ionicons name={a.kind === "church" ? "home-outline" : a.kind === "organisation" ? "business-outline" : "person-outline"} size={20} color={colors.accentGreen} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.rowTitle}>{a.name}{a.verified ? " ✓" : ""}</Text>
                        <Text style={s.rowMeta}>{ACCOUNT_KIND_LABEL[a.kind]}{a.region ? ` · ${a.region}` : ""}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </>
              ) : null}
              {spotlights.length ? (
                <>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={s.heading}>Mission Spotlights</Text>
                    <TouchableOpacity onPress={() => router.push("/missions/spotlights" as any)} hitSlop={8} accessibilityRole="button" accessibilityLabel="See all Mission Spotlights">
                      <Text style={s.linkText}>See all</Text>
                    </TouchableOpacity>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 4 }}>
                    {spotlights.map((sp) => <SpotlightCard key={sp.id} s={sp} width={Math.min(240, cardW * 0.72)} />)}
                  </ScrollView>
                </>
              ) : (
                <TouchableOpacity style={s.mapCard} onPress={() => router.push("/missions/spotlights" as any)} accessibilityRole="button">
                  <Ionicons name="sparkles-outline" size={24} color={colors.accentGreen} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle}>Mission Spotlights</Text>
                    <Text style={s.rowMeta}>People and organisations advancing the Gospel.</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              )}
              <TouchableOpacity style={s.mapCard} onPress={() => router.push("/missions/map" as any)} accessibilityRole="button">
                <Ionicons name="map-outline" size={24} color={colors.accentGreen} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle}>{t("missions.v2.mapTitle")}</Text>
                  <Text style={s.rowMeta}>{t("missions.v2.mapText")}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
              <CategoryDropdown label={t("missions.v2.categories")} value={category} onChange={setCategory} allowAll marginTop={20} placeholder={t("missions.v2.all")} />
              <Text style={s.heading}>Posts and stories</Text>
              {filtered.length ? cards(filtered) : <Text style={s.rowMeta}>{t("missions.v2.noMatches")}</Text>}
              <View style={s.links}>
                <TouchableOpacity style={s.link} onPress={() => router.push("/missions/learn" as any)} accessibilityRole="button"><Text style={s.linkText}>{t("missions.v2.learn")}</Text></TouchableOpacity>
                <TouchableOpacity style={s.link} onPress={() => router.push("/missions/go" as any)} accessibilityRole="button"><Text style={s.linkText}>{t("missions.v2.go")}</Text></TouchableOpacity>
                <TouchableOpacity style={s.link} onPress={() => router.push("/kingdom-wins" as any)} accessibilityRole="button"><Text style={s.linkText}>{t("missions.v2.kingdomWins")}</Text></TouchableOpacity>
              </View>
            </>
          ) : area === "create" ? (
            <>
              <Text style={s.lead}>{t("missions.v2.createLead")}</Text>
              {needAccount ? <Text style={s.note}>First, set up your mission profile — as yourself, your church or your ministry. It takes a minute.</Text> : null}
              {([
                ["videocam-outline", t("missions.v2.createReel"), t("missions.v2.createReelText"), "/missions/post/new?kind=reel"],
                ["images-outline", t("missions.v2.createPhotos"), t("missions.v2.createPhotosText"), "/missions/post/new?kind=photo"],
                ["newspaper-outline", t("missions.v2.createUpdate"), t("missions.v2.createUpdateText"), "/missions/post/new?kind=update"],
                ["flag-outline", t("missions.v2.createProject"), t("missions.v2.createProjectText"), "/missions/project/new"],
                ["id-card-outline", t("missions.v2.createProfile"), t("missions.v2.createProfileText"), "/missions/profile/new"],
                ["sparkles-outline", "Mission Spotlight", "Showcase yourself, your church or ministry — or, for P2P administrators, someone not on P2P yet.", "/missions/spotlight/new"],
              ] as const).map(([icon, title, text, path]) => (
                <TouchableOpacity key={path} style={s.createRow} onPress={() => goCreate(path)} accessibilityRole="button" accessibilityLabel={`${title}. ${text}`}>
                  <Ionicons name={icon} size={22} color={colors.accentGreen} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.rowTitle}>{title}</Text>
                    <Text style={s.rowMeta}>{text}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </>
          ) : (
            <>
              {/* My accounts + invitations */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 8 }}>
                {accounts.map((a) => (
                  <TouchableOpacity key={a.id} style={s.account} onPress={() => router.push(`/missions/manage/${a.id}` as any)} accessibilityRole="button" accessibilityLabel={`Manage ${a.name}`}>
                    <Ionicons name={a.kind === "church" ? "home-outline" : a.kind === "organisation" ? "business-outline" : "person-outline"} size={16} color={colors.accentGreen} />
                    <Text style={s.accountText} numberOfLines={1}>{a.name}</Text>
                    <Text style={s.accountRole}>{a.role === "owner" ? "Owner" : "Admin"}</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={s.account} onPress={() => router.push("/missions/profile/new" as any)} accessibilityRole="button">
                  <Ionicons name="add" size={16} color={colors.accentGreen} /><Text style={s.accountText}>New profile</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.account, invites ? s.accountAlert : null]} onPress={() => router.push("/missions/invitations" as any)} accessibilityRole="button">
                  <Ionicons name="mail-unread-outline" size={16} color={colors.accentGreen} /><Text style={s.accountText}>Invitations{invites ? ` (${invites})` : ""}</Text>
                </TouchableOpacity>
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                {([["posts", t("missions.v2.myPosts")], ["projects", t("missions.v2.myProjects")], ["collaborations", t("missions.v2.collaborations")], ["saved", t("missions.v2.saved")], ["drafts", t("missions.v2.drafts")]] as const).map(([k, label]) => (
                  <Chip key={k} on={mineTab === k} label={label} onPress={() => setMineTab(k)} />
                ))}
              </ScrollView>
              <View style={{ marginTop: 12 }}>
                {mineTab === "posts" ? (mine.posts.length ? cards(mine.posts) : <Empty icon="images-outline" title="No posts yet" text="Share a Reel, photos or an update from Create." action="Create a post" onPress={() => goCreate("/missions/post/new?kind=photo")} />)
                  : mineTab === "drafts" ? (mine.drafts.length ? cards(mine.drafts) : <Empty icon="document-outline" title="No drafts" text="Posts you save as a draft stay here, private to you and your account's administrators, until you publish them." />)
                  : mineTab === "saved" ? (mine.saved.length ? cards(mine.saved) : <Empty icon="bookmark-outline" title={t("missions.v2.savedEmptyTitle")} text={t("missions.v2.savedEmpty")} />)
                  : mineTab === "projects" ? (mine.projects.length ? <View style={{ gap: 10 }}>{mine.projects.map((p) => <ProjectRow key={p.id} p={p} />)}</View>
                    : <Empty icon="flag-outline" title="No projects yet" text="Start a mission project, invite your team and record its Mission Journey." action="Start a project" onPress={() => goCreate("/missions/project/new")} />)
                  : (mine.collabProjects.length || mine.collabPosts.length) ? (
                    <View style={{ gap: 12 }}>
                      {mine.collabProjects.length ? <Text style={s.heading}>Projects you work on</Text> : null}
                      {mine.collabProjects.map((p) => <ProjectRow key={p.id} p={p} />)}
                      {mine.collabPosts.length ? <Text style={s.heading}>Posts you collaborate on</Text> : null}
                      {mine.collabPosts.length ? cards(mine.collabPosts) : null}
                    </View>
                  ) : <Empty icon="people-outline" title="No collaborations yet" text="When a church, ministry or missionary invites you to their project or to a post, it appears here. Check Invitations." action="Open Invitations" onPress={() => router.push("/missions/invitations" as any)} />}
              </View>
            </>
          )}
          </View>
        </ScrollView>
      </View>
      <CommentsSheet target={comments} onClose={() => setComments(null)} onCountChange={setCommentCount} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.lightCream },
    areaRow: { flexDirection: "row", marginHorizontal: 16, marginTop: 12, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    areaBtn: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 8, minHeight: 52, borderBottomWidth: 2, borderBottomColor: "transparent" },
    areaOn: { borderBottomColor: c.accentGreen },
    areaText: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_600SemiBold" },
    areaTextOn: { color: c.accentText ?? c.accentGreen },
    dot: { position: "absolute", top: -2, right: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: c.accentGreen },
    chips: { flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 10 },
    chip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    chipOn: { borderColor: c.accentGreen, backgroundColor: withAlpha(c.accentGreen, 0.1) },
    chipText: { fontSize: 13, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    chipTextOn: { color: c.accentText ?? c.accentGreen },
    reels: { borderColor: withAlpha(c.accentGreen, 0.5) },
    empty: { alignItems: "center", gap: 8, paddingVertical: 36, paddingHorizontal: 20 },
    emptyTitle: { fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold", textAlign: "center" },
    emptyText: { fontSize: 14, lineHeight: 20, color: c.textMuted, fontFamily: "Inter_400Regular", textAlign: "center", maxWidth: 480 },
    primary: { marginTop: 8, minHeight: 42, paddingHorizontal: 18, borderRadius: 21, backgroundColor: c.accentGreen, justifyContent: "center" },
    primaryText: { fontSize: 14, color: c.card, fontFamily: "Inter_700Bold" },
    search: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, marginTop: 8 },
    searchInput: { flex: 1, fontSize: 15, color: c.textDark, fontFamily: "Inter_400Regular", paddingVertical: 10 },
    mapCard: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: withAlpha(c.accentGreen, 0.4), backgroundColor: withAlpha(c.accentGreen, 0.08) },
    heading: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7, marginTop: 20, marginBottom: 10 },
    field: { width: 180, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, gap: 6 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, marginBottom: 8 },
    rowTitle: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    rowMeta: { fontSize: 13, lineHeight: 18, color: c.textMuted, fontFamily: "Inter_400Regular" },
    links: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
    link: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: c.borderBeige, justifyContent: "center", backgroundColor: c.card },
    linkText: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    lead: { fontSize: 14.5, lineHeight: 21, color: c.textMid, fontFamily: "Inter_400Regular", marginVertical: 12 },
    note: { fontSize: 13.5, lineHeight: 19, color: c.textDark, fontFamily: "Inter_500Medium", marginBottom: 12, padding: 12, borderRadius: 12, backgroundColor: withAlpha(c.accentGreen, 0.08) },
    createRow: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, marginBottom: 10 },
    account: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, maxWidth: 240 },
    accountAlert: { borderColor: c.accentGreen },
    accountText: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
    accountRole: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_600SemiBold" },
  });
}
