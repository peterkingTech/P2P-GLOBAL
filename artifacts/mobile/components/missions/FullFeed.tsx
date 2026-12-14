import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, Image, ScrollView, useWindowDimensions, type ViewToken, type NativeSyntheticEvent, type NativeScrollEvent } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getMissionStories, getSavedMissionStories, getMissionMediaSignedUrl, saveMissionStory, unsaveMissionStory } from "@/lib/missionsApi";
import { getFeed, getCounts, like, savePost, getInvitations, type MissionPost } from "@/lib/missionsNetApi";
import { categoryForFocus, categoryLabel } from "@/lib/missionCategories";
import { musicLine } from "@/lib/musicApi";
import { timeAgo } from "@/lib/timeFormat";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";
import CommentsSheet from "@/components/missions/CommentsSheet";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import { InlineVideo, PhotoMusic, MuteButton, stageFor, mediaRatioOf, Backdrop, FitImage, fitFor } from "@/components/missions/PostMedia";
import { feedItemDate, feedItemKey, type FeedItem } from "@/components/missions/MissionCard";

// Missions = this feed (owner 2026-12-14: "just have the feed"). TOTAL FULL SCREEN on every screen size: one post fills the screen, swipe up for
// the next. Reels play and loop on their own; photo posts swipe sideways and their song plays; updates and stories
// show full screen too. Only the post on screen plays. Side: like, comment, share, save, sound. Bottom: account,
// song, caption, category, place. For You / Following at the top. Tap the caption or "⋯" to open the post (edit,
// collaborators…). Controls over media are always light on a dark scrim, in every theme.
// Top right: Discover, Map, Create, My Missions — each opens what used to be its tab (app/missions/hub/[area].tsx).
// `embedded`: inside More → Missions (under the Prayer | Discover | Missions switch, above the app's tab bar);
// otherwise a screen of its own with a back button (app/missions/feed.tsx).

const OVER = "#FFFFFF";
const SCRIM = "rgba(0,0,0,0.45)";

// Readability over photos and video (owner 2026-12-14): soft full-width fades, not a box — the top fades down behind the
// controls, the bottom fades up behind the name, song and caption. Text-only posts have a solid background and no fade.
function Fades({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <>
      <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0.55)", "rgba(0,0,0,0)"]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: 170 }} />
      <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.35)", "rgba(0,0,0,0.78)"]} locations={[0, 0.45, 1]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "42%" }} />
    </>
  );
}

function PostPage({ item, active, width, height, insetsTop, insetsBottom, onLike, onSave, onComments, onShare, onOpen, onAccount }: {
  item: FeedItem; active: boolean; width: number; height: number; insetsTop: number; insetsBottom: number;
  onLike: () => void; onSave: () => void; onComments: () => void; onShare: () => void; onOpen: () => void; onAccount: () => void;
}) {
  const post: MissionPost | null = item.type === "post" ? item.post : null;
  const story = item.type === "story" ? item.story : null;
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const [storyPhoto, setStoryPhoto] = useState<string | null>(null);
  const [captionOpen, setCaptionOpen] = useState(false);
  useEffect(() => { if (!active) setPaused(false); }, [active]);
  useEffect(() => {
    if (story?.mediaType === "photo" && story.mediaPath) { let live = true; getMissionMediaSignedUrl(story.mediaPath).then((u) => { if (live) setStoryPhoto(u); }).catch(() => {}); return () => { live = false; }; }
  }, [story?.mediaPath, story?.mediaType]);

  const video = post ? post.media.find((m) => m.type === "video") : null;
  const storyVideo = story?.mediaType === "video" && story.mediaPath ? story.mediaPath : null;
  const images = post ? post.media.filter((m) => m.type === "image") : storyPhoto ? [{ id: "s", url: storyPhoto }] : [];
  const name = post?.account?.name ?? story?.authorName ?? "P2P Missions";
  const caption = post ? post.caption : [story?.title, story?.summary].filter(Boolean).join(" — ");
  const cat = post ? categoryLabel(post.category) : categoryForFocus(story?.missionFocus?.[0])?.label ?? null;
  const place = post ? [post.placeLabel, post.countryCode].filter(Boolean).join(", ") : story?.missionField?.country ?? "";
  const meta = [cat, place, timeAgo(feedItemDate(item), "ago")].filter(Boolean).join(" · ");
  const collabs = post?.collaborators.filter((c) => c.status === "accepted") ?? [];
  const hasSound = !!video || !!storyVideo || !!post?.music?.audioUrl;
  // Fit every screen: edge to edge on phones, a centred frame with a blurred backdrop on tablets and computers.
  const { wide, stageW, left } = stageFor(width, height, mediaRatioOf(video ?? (post ? images[0] as { width?: number | null; height?: number | null } : null)));
  const textSize = Math.round(Math.max(20, Math.min(30, stageW / 17)));
  const onPage = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, stageW)));

  return (
    <View style={{ width, height, backgroundColor: "#000000" }}>
      {wide ? <Backdrop imageUrl={images[0]?.url ?? null} tone={video || storyVideo || images.length ? "#000000" : "#07121F"} /> : null}
      <View style={{ position: "absolute", top: 0, bottom: 0, left, width: stageW, overflow: "hidden" }}>
      {video || storyVideo ? (
        <View style={StyleSheet.absoluteFill}>
          <InlineVideo active={active} paused={paused} url={video?.url ?? null} path={storyVideo} trimStart={video?.trimStart ?? null} trimEnd={video?.trimEnd ?? null} contentFit={fitFor(video?.width, video?.height, stageW, height)} />
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setPaused((v) => !v)} accessibilityRole="button" accessibilityLabel={paused ? "Play" : "Pause"} />
          {paused ? <View style={st.pausedIcon} pointerEvents="none"><Ionicons name="play" size={44} color={OVER} /></View> : null}
        </View>
      ) : images.length ? (
        <View style={StyleSheet.absoluteFill}>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onPage} style={{ width: stageW, height }}>
            {images.map((m) => (
              <View key={m.id} style={{ width: stageW, height, alignItems: "center", justifyContent: "center" }}>
                {m.url ? <FitImage url={m.url} mediaW={(m as any).width ?? null} mediaH={(m as any).height ?? null} width={stageW} height={height} /> : <ActivityIndicator color={OVER} />}
              </View>
            ))}
          </ScrollView>
          {post?.music?.audioUrl ? <PhotoMusic url={post.music.audioUrl} active={active} /> : null}
          {images.length > 1 ? <View style={[st.dots, { top: insetsTop + 62 }]}>{images.map((m, i) => <View key={m.id} style={[st.dot, i === page && st.dotOn]} />)}</View> : null}
        </View>
      ) : (
        <TouchableOpacity activeOpacity={0.9} onPress={onOpen} style={[StyleSheet.absoluteFill, st.textOnly, wide && { paddingRight: 28 }]} accessibilityRole="button">
          <Text style={[st.updateText, { fontSize: textSize, lineHeight: Math.round(textSize * 1.4) }]} numberOfLines={14}>{caption}</Text>
        </TouchableOpacity>
      )}

      {/* The fade sits behind the name and caption on EVERY post (text too), across the whole frame. */}
      <Fades show />
      </View>
      <View style={[st.side, { bottom: insetsBottom + 150, right: wide ? Math.max(10, left - 64) : 10 }]}>
        <TouchableOpacity onPress={onLike} style={st.sideBtn} accessibilityRole="button" accessibilityState={{ selected: item.iLike }} accessibilityLabel={item.iLike ? "Unlike" : "Like"}>
          <Ionicons name={item.iLike ? "heart" : "heart-outline"} size={28} color={OVER} />
        </TouchableOpacity>
        {item.likeCount ? <Text style={st.count}>{item.likeCount}</Text> : null}
        {!post || post.commentsEnabled ? (
          <>
            <TouchableOpacity onPress={onComments} style={st.sideBtn} accessibilityRole="button" accessibilityLabel={`Comments (${item.commentCount})`}><Ionicons name="chatbubble-outline" size={26} color={OVER} /></TouchableOpacity>
            {item.commentCount ? <Text style={st.count}>{item.commentCount}</Text> : null}
          </>
        ) : null}
        <TouchableOpacity onPress={onShare} style={st.sideBtn} accessibilityRole="button" accessibilityLabel="Share"><Ionicons name="paper-plane-outline" size={25} color={OVER} /></TouchableOpacity>
        <TouchableOpacity onPress={onSave} style={st.sideBtn} accessibilityRole="button" accessibilityState={{ selected: item.saved }} accessibilityLabel={item.saved ? "Remove from Saved" : "Save"}>
          <Ionicons name={item.saved ? "bookmark" : "bookmark-outline"} size={25} color={OVER} />
        </TouchableOpacity>
        {hasSound ? <MuteButton style={st.muteSide} /> : null}
        <TouchableOpacity onPress={onOpen} style={st.sideBtn} accessibilityRole="button" accessibilityLabel="More"><Ionicons name="ellipsis-horizontal" size={22} color={OVER} /></TouchableOpacity>
      </View>

      <View style={[st.bottom, { paddingBottom: insetsBottom + 18, left, right: undefined, width: stageW, paddingRight: wide ? 16 : 72 }]}>
        <TouchableOpacity style={st.who} onPress={onAccount} accessibilityRole="button" accessibilityLabel={`${name} profile`}>
          {post?.account?.logoUrl ? <Image source={{ uri: post.account.logoUrl }} style={st.avatar} /> : <View style={[st.avatar, st.avatarFallback]}><Ionicons name="earth" size={15} color={OVER} /></View>}
          <Text style={st.name} numberOfLines={1}>
            {name}{post?.account?.verified ? " ✓" : ""}{collabs.length ? <Text style={st.and}> and {collabs.length === 1 ? collabs[0].name : `${collabs.length} others`}</Text> : null}
          </Text>
        </TouchableOpacity>
        {post && musicLine(post.music) ? <Text style={st.meta} numberOfLines={1}>{musicLine(post.music)}</Text> : null}
        {caption && (video || storyVideo || images.length) ? <Text style={st.caption} numberOfLines={captionOpen ? 10 : 2} onPress={() => setCaptionOpen((v) => !v)}>{caption}</Text> : null}
        {meta ? <Text style={st.meta} numberOfLines={1}>{meta}</Text> : null}
        {story ? <Text style={[st.meta, { textDecorationLine: "underline" }]} onPress={onOpen}>Read the full story</Text> : null}
      </View>
    </View>
  );
}

export default function FullFeed({ embedded = false, topSlot, initialTab = "forYou" }: { embedded?: boolean; topSlot?: ReactNode; initialTab?: "forYou" | "following" }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width, height: winH } = useWindowDimensions();
  const [box, setBox] = useState<{ h: number; w: number } | null>(null);
  const height = box?.h ?? winH;
  const pageW = box?.w ?? width;
  const [slotH, setSlotH] = useState(0);
  const [invites, setInvites] = useState(0);
  const [tab, setTab] = useState<"forYou" | "following">(initialTab);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(true);
  const [comments, setComments] = useState<{ kind: "stories" | "posts"; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);
  const listRef = useRef<FlatList<FeedItem>>(null);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    getInvitations().then((inv) => setInvites(inv ? inv.adminInvites.length + inv.collabInvites.length + inv.projectInvites.length : 0)).catch(() => {});
    return () => setFocused(false);
  }, []));
  // Embedded: the post's top controls sit below the Prayer | Discover | Missions switch; its bottom text clears the tab bar.
  // The More switch shows only on the first post (embedded); scrolling on hides it.
  const showSlot = embedded && !!topSlot && active === 0;
  const narrow = width < 600;
  const tabsTop = showSlot && narrow ? insets.top + slotH + 2 : insets.top + 14;
  const topInset = tabsTop + 40;
  void topInset;
  const bottomInset = embedded ? insets.bottom + 92 : insets.bottom;

  const load = useCallback(async (which: "forYou" | "following") => {
    setLoading(true);
    try {
      const feed = await getFeed(which).catch(() => ({ posts: [] as MissionPost[] }));
      const posts: FeedItem[] = feed.posts.map((p) => ({ type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved }));
      let stories: FeedItem[] = [];
      if (which === "forYou") {
        const [{ stories: st }, sv] = await Promise.all([getMissionStories({ limit: 30 }).catch(() => ({ stories: [] as any[] })), getSavedMissionStories().catch(() => [])]);
        const savedIds = new Set(sv.map((x) => x.story?.id).filter(Boolean) as string[]);
        const counts = st.length ? await getCounts(st.map((x: any) => x.id), []).catch(() => null) : null;
        stories = st.map((s: any) => ({ type: "story", story: s, likeCount: counts?.stories?.[s.id]?.likeCount ?? 0, iLike: !!counts?.stories?.[s.id]?.iLike, commentCount: counts?.stories?.[s.id]?.commentCount ?? 0, saved: savedIds.has(s.id) }));
      }
      setItems([...posts, ...stories].sort((a, b) => (feedItemDate(b) ?? "").localeCompare(feedItemDate(a) ?? "")));
      setActive(0);
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(tab); }, [tab, load]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setActive(first.index);
  }).current;
  const patch = (key: string, f: (i: FeedItem) => FeedItem) => setItems((l) => l.map((x) => (feedItemKey(x) === key ? f(x) : x)));
  const toggleLike = async (i: FeedItem) => {
    const on = !i.iLike, key = feedItemKey(i);
    patch(key, (x) => ({ ...x, iLike: on, likeCount: x.likeCount + (on ? 1 : -1) }) as FeedItem);
    try { await like(i.type === "post" ? "posts" : "stories", i.type === "post" ? i.post.id : i.story.id, on); } catch { patch(key, () => i); }
  };
  const toggleSave = async (i: FeedItem) => {
    const on = !i.saved, key = feedItemKey(i);
    patch(key, (x) => ({ ...x, saved: on }) as FeedItem);
    try { if (i.type === "post") await savePost(i.post.id, on); else if (on) await saveMissionStory(i.story.id); else await unsaveMissionStory(i.story.id); }
    catch { patch(key, () => i); }
  };
  const close = () => (router.canGoBack() ? router.back() : router.replace(MISSIONS_ROUTE as any));
  const overlayOpen = !!comments || !!sharing;

  return (
    <View style={st.screen} onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; if (!box || Math.abs(box.h - h) > 1 || Math.abs(box.w - w) > 1) setBox({ w, h }); }}>
      {loading && !items.length ? <ActivityIndicator color={OVER} style={{ marginTop: height / 2 }} /> : items.length === 0 ? (
        <View style={st.empty}>
          <Ionicons name={tab === "following" ? "person-add-outline" : "earth-outline"} size={34} color={OVER} />
          <Text style={st.emptyText}>{tab === "following" ? "Follow missionaries, churches and ministries to see their posts here." : "No mission posts yet. Check back soon to see what God is doing around the world."}</Text>
        </View>
      ) : (
        <FlatList
          ref={listRef} data={items} keyExtractor={feedItemKey} pagingEnabled showsVerticalScrollIndicator={false} decelerationRate="fast" snapToInterval={height}
          getItemLayout={(_, index) => ({ length: height, offset: height * index, index })} onViewableItemsChanged={onViewable} viewabilityConfig={{ itemVisiblePercentThreshold: 70 }} windowSize={3}
          renderItem={({ item, index }) => (
            <PostPage item={item} active={focused && !overlayOpen && index === active} width={pageW} height={height} insetsTop={topInset} insetsBottom={bottomInset}
              onLike={() => toggleLike(item)} onSave={() => toggleSave(item)} onShare={() => setSharing(item)}
              onComments={() => setComments({ kind: item.type === "post" ? "posts" : "stories", id: item.type === "post" ? item.post.id : item.story.id })}
              onOpen={() => router.push((item.type === "post" ? `/missions/post/${item.post.id}` : `/missions/story/${item.story.id}`) as any)}
              onAccount={() => { if (item.type === "post" && item.post.account) router.push(`/missions/profile/${item.post.account.id}` as any); }} />
          )}
        />
      )}

      {/* Header (owner 2026-12-14): top left = the More switch (Prayer | Discover | Missions) while you're on the first
          post — it hides once you scroll so the feed is all Missions — or Back on the stand-alone feed. Far top right =
          For You | Following. Under it, the four icons in one dark vertical bar (Discover, Map, Create, My Missions). */}
      {showSlot ? <View style={[st.slot, { top: insets.top }]} onLayout={(e) => setSlotH(e.nativeEvent.layout.height)}>{topSlot}</View> : null}
      {!embedded ? <TouchableOpacity onPress={close} style={[st.topBtn, st.back, { top: insets.top + 10 }]} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={OVER} /></TouchableOpacity> : null}
      <View style={[st.tabs, { top: tabsTop }]} accessibilityRole="tablist">
        {([["forYou", "For You"], ["following", "Following"]] as const).map(([k, l]) => (
          <TouchableOpacity key={k} onPress={() => setTab(k)} style={st.tabBtn} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
            <Text style={[st.tabText, tab === k && st.tabOn]}>{l}</Text>
            {tab === k ? <View style={st.tabLine} /> : null}
          </TouchableOpacity>
        ))}
      </View>
      <View style={[st.iconBar, { top: tabsTop + 44 }, narrow && st.iconBarRow]}>
        <TouchableOpacity onPress={() => router.push("/missions/hub/discover" as any)} style={st.barBtn} accessibilityRole="button" accessibilityLabel="Discover — search accounts, posts and categories"><Ionicons name="search" size={21} color={OVER} /></TouchableOpacity>
        <TouchableOpacity onPress={() => router.push("/missions/map" as any)} style={st.barBtn} accessibilityRole="button" accessibilityLabel="Missions map"><Ionicons name="map-outline" size={21} color={OVER} /></TouchableOpacity>
        <TouchableOpacity onPress={() => router.push("/missions/hub/create" as any)} style={st.barBtn} accessibilityRole="button" accessibilityLabel="Create"><Ionicons name="add-circle-outline" size={24} color={OVER} /></TouchableOpacity>
        <TouchableOpacity onPress={() => router.push("/missions/hub/mine" as any)} style={st.barBtn} accessibilityRole="button" accessibilityLabel={`My Missions${invites ? ` (${invites} invitations)` : ""}`}>
          <Ionicons name="person-circle-outline" size={24} color={OVER} />
          {invites ? <View style={st.badgeDot} /> : null}
        </TouchableOpacity>
      </View>

      <CommentsSheet target={comments} onClose={() => setComments(null)} onCountChange={(k, id, n) => patch(`${k === "posts" ? "p" : "s"}:${id}`, (x) => ({ ...x, commentCount: n }) as FeedItem)} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000" },
  pausedIcon: { position: "absolute", alignSelf: "center", top: "45%", width: 84, height: 84, borderRadius: 42, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  textOnly: { alignItems: "center", justifyContent: "center", paddingVertical: 32, paddingLeft: 28, paddingRight: 76, backgroundColor: "#0B1B2E" }, // clear of the side buttons
  updateText: { color: OVER, fontSize: 22, lineHeight: 31, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  dots: { position: "absolute", alignSelf: "center", flexDirection: "row", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.45)" },
  dotOn: { backgroundColor: OVER },
  side: { position: "absolute", right: 10, gap: 6, alignItems: "center" },
  sideBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center", marginTop: 6 },
  muteSide: { position: "relative", right: 0, bottom: 0, width: 48, height: 48, borderRadius: 24, marginTop: 6 },
  count: { color: OVER, fontSize: 12.5, fontFamily: "Inter_700Bold" },
  bottom: { position: "absolute", left: 0, right: 72, bottom: 0, paddingHorizontal: 16, paddingTop: 14, gap: 5 },
  who: { flexDirection: "row", alignItems: "center", gap: 9 },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  avatarFallback: { backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  name: { flex: 1, color: OVER, fontSize: 14.5, fontFamily: "Inter_700Bold" },
  and: { color: OVER, fontFamily: "Inter_600SemiBold" },
  caption: { color: OVER, fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular", textShadowColor: "rgba(0,0,0,0.5)", textShadowRadius: 3 },
  meta: { color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontFamily: "Inter_500Medium" },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10 },
  topBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  tabs: { position: "absolute", right: 14, flexDirection: "row", gap: 18, zIndex: 3 },
  back: { position: "absolute", left: 12, zIndex: 3 },
  iconBar: { position: "absolute", right: 12, zIndex: 3, paddingVertical: 4, borderRadius: 24, backgroundColor: "rgba(0,0,0,0.62)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.18)", alignItems: "center" },
  // Phones: the icons run across under For You | Following so they never meet the like / comment column.
  iconBarRow: { flexDirection: "row", paddingVertical: 0, paddingHorizontal: 4 },
  barBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  icons: { flexDirection: "row", gap: 6 },
  slot: { position: "absolute", left: 0, zIndex: 4 },
  badgeDot: { position: "absolute", top: 6, right: 6, width: 9, height: 9, borderRadius: 5, backgroundColor: "#FF4D4F" },
  tabBtn: { alignItems: "center", paddingVertical: 6 },
  tabText: { color: "rgba(255,255,255,0.7)", fontSize: 16, fontFamily: "Inter_700Bold", textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 4 },
  tabOn: { color: OVER },
  tabLine: { marginTop: 4, width: 22, height: 3, borderRadius: 2, backgroundColor: OVER },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 14 },
  emptyText: { color: OVER, fontSize: 15, lineHeight: 22, textAlign: "center", fontFamily: "Inter_500Medium" },
});
