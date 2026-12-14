import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Image, ActivityIndicator, type NativeSyntheticEvent, type NativeScrollEvent } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { timeAgo } from "@/lib/timeFormat";
import { categoryForFocus, categoryLabel } from "@/lib/missionCategories";
import { musicLine } from "@/lib/musicApi";
import { InlineVideo, PhotoMusic, MuteButton } from "@/components/missions/PostMedia";
import { toggleMissionsMuted } from "@/lib/missionsPlayback";
import { getMissionMediaSignedUrl, saveMissionStory, unsaveMissionStory, type MissionStory } from "@/lib/missionsApi";
import { like, savePost, ACCOUNT_KIND_LABEL, type MissionPost, type SocialKind } from "@/lib/missionsNetApi";

// One Missions feed card, Instagram-style (owner 2026-12-12: "you can see the like, comment, share without opening
// it"). Works for member posts and for the existing mission stories. Header: account (+ accepted collaborators, shown
// together), verified tick only when P2P verified it, place and time. Media: photos swipe; a video plays on its own
// while the card is on screen (`active`) and loops; tap it for sound on/off, the corner button opens it full screen.
// A photo post with a song plays the song while on screen. Action bar: like (heart), comment (opens the comments sheet), share (in P2P or outside), save.
// Then likes, caption, category, project, "View all N comments".

export type FeedItem =
  | { type: "post"; post: MissionPost; likeCount: number; iLike: boolean; commentCount: number; saved: boolean }
  | { type: "story"; story: MissionStory; likeCount: number; iLike: boolean; commentCount: number; saved: boolean };

export function feedItemKey(i: FeedItem) { return i.type === "post" ? `p:${i.post.id}` : `s:${i.story.id}`; }
export function feedItemDate(i: FeedItem) { return i.type === "post" ? i.post.publishedAt ?? i.post.createdAt : i.story.publishedAt ?? i.story.createdAt; }

export default function MissionCard({ item, width, active = false, onComments, onShare, onPlay, onChange }: {
  item: FeedItem; width: number; active?: boolean;
  onComments: (kind: SocialKind, id: string) => void;
  onShare: (item: FeedItem) => void;
  onPlay: (item: FeedItem) => void;
  onChange?: (next: FeedItem) => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const s = makeStyles(colors);
  const [page, setPage] = useState(0);
  const [storyPhoto, setStoryPhoto] = useState<string | null>(null);
  const [captionOpen, setCaptionOpen] = useState(false);
  const kind: SocialKind = item.type === "post" ? "posts" : "stories";
  const id = item.type === "post" ? item.post.id : item.story.id;

  useEffect(() => {
    if (item.type === "story" && item.story.mediaType === "photo" && item.story.mediaPath) {
      let live = true; getMissionMediaSignedUrl(item.story.mediaPath).then((u) => { if (live) setStoryPhoto(u); }).catch(() => {});
      return () => { live = false; };
    }
  }, [item.type === "story" ? item.story.mediaPath : null]);

  async function toggleLike() {
    const on = !item.iLike;
    onChange?.({ ...item, iLike: on, likeCount: item.likeCount + (on ? 1 : -1) } as FeedItem);
    try { await like(kind, id, on); } catch { onChange?.(item); }
  }
  async function toggleSave() {
    const on = !item.saved;
    onChange?.({ ...item, saved: on } as FeedItem);
    try {
      if (item.type === "post") await savePost(id, on);
      else if (on) await saveMissionStory(id); else await unsaveMissionStory(id);
    } catch { onChange?.(item); }
  }

  // ── what to show ──
  const post = item.type === "post" ? item.post : null;
  const story = item.type === "story" ? item.story : null;
  const account = post?.account;
  const collabs = post?.collaborators.filter((c) => c.status === "accepted") ?? [];
  const name = account?.name ?? story?.authorName ?? "P2P Missions";
  const verified = !!account?.verified;
  const place = post ? [post.placeLabel, post.countryCode].filter(Boolean).join(", ") : story?.missionField?.country ?? ""; // categories replace mission fields (owner 2026-12-14)
  const when = timeAgo(feedItemDate(item), "ago");
  const catLabel = post ? categoryLabel(post.category) : categoryForFocus(story?.missionFocus?.[0])?.label ?? null;
  const caption = post ? post.caption : [story?.title, story?.summary].filter(Boolean).join(" — ");
  const images = post ? post.media.filter((m) => m.type === "image") : storyPhoto ? [{ id: "s", type: "image" as const, url: storyPhoto, width: null, height: null, durationSeconds: null }] : [];
  const isVideo = post ? post.media.some((m) => m.type === "video") : story?.mediaType === "video";
  const hasMedia = images.length > 0 || isVideo || (story?.mediaType === "photo" && !!story.mediaPath);
  const mediaH = Math.round(Math.min(width, 640) * (isVideo ? 1.25 : 1));
  const open = () => (post ? router.push(`/missions/post/${post.id}` as any) : router.push(`/missions/story/${story!.id}` as any));
  const openAccount = () => { if (account) router.push(`/missions/profile/${account.id}` as any); };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)));

  return (
    <View style={s.card}>
      {/* Header */}
      <View style={s.head}>
        <TouchableOpacity onPress={openAccount} disabled={!account} style={s.avatarWrap} accessibilityRole="button" accessibilityLabel={`${name} profile`}>
          {account?.logoUrl ? <Image source={{ uri: account.logoUrl }} style={s.avatar} /> : (
            <View style={[s.avatar, s.avatarFallback]}><Ionicons name={account?.kind === "church" ? "home" : account?.kind === "organisation" ? "business" : "earth"} size={16} color={colors.accentGreen} /></View>
          )}
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1} onPress={openAccount}>
            {name}{verified ? " " : ""}{verified ? <Ionicons name="checkmark-circle" size={13} color={colors.accentGreen} /> : null}
            {collabs.length ? <Text style={s.and} onPress={() => router.push((collabs.length === 1 ? `/missions/profile/${collabs[0].id}` : `/missions/post/${post!.id}`) as any)}> and {collabs.length === 1 ? collabs[0].name : `${collabs.length} others`}</Text> : null}
          </Text>
          <Text style={s.meta} numberOfLines={1}>{[account ? ACCOUNT_KIND_LABEL[account.kind] : null, place, when].filter(Boolean).join(" · ")}</Text>
          {musicLine(post?.music) ? <Text style={s.meta} numberOfLines={1} accessibilityLabel={`Music: ${post?.music?.title ?? ""}`}>{musicLine(post?.music)}</Text> : null}
        </View>
        {post?.status && post.status !== "published" ? <Text style={s.badge}>{post.status === "draft" ? "Draft" : "Archived"}</Text> : null}
      </View>

      {/* Media */}
      {hasMedia ? (
        isVideo ? (
          active ? (
            <View style={[s.media, { height: mediaH }]}>
              <TouchableOpacity activeOpacity={1} onPress={toggleMissionsMuted} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Sound on or off">
                <InlineVideo active url={post?.media.find((m) => m.type === "video")?.url ?? null} path={story?.mediaPath ?? null}
                  trimStart={post?.media.find((m) => m.type === "video")?.trimStart ?? null} trimEnd={post?.media.find((m) => m.type === "video")?.trimEnd ?? null} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => onPlay(item)} hitSlop={8} style={s.expand} accessibilityRole="button" accessibilityLabel="Open full screen">
                <Ionicons name="expand" size={17} color="#FFFFFF" />
              </TouchableOpacity>
              <MuteButton />
            </View>
          ) : (
            <TouchableOpacity activeOpacity={0.9} onPress={() => onPlay(item)} style={[s.media, { height: mediaH }]} accessibilityRole="button" accessibilityLabel="Play video">
              <View style={s.play}><Ionicons name="play" size={30} color={colors.card} /></View>
            </TouchableOpacity>
          )
        ) : images.length ? (
          <View>
            {post?.music?.audioUrl ? <PhotoMusic url={post.music.audioUrl} active={active} /> : null}
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll} style={{ width, height: mediaH }}>
              {images.map((m) => (
                <TouchableOpacity key={m.id} activeOpacity={0.95} onPress={open} style={{ width, height: mediaH }}>
                  {m.url ? <Image source={{ uri: m.url }} style={{ width, height: mediaH }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <View style={[s.media, { height: mediaH }]} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
            {post?.music?.audioUrl ? <MuteButton style={{ bottom: images.length > 1 ? 24 : 10 }} /> : null}
            {images.length > 1 ? (
              <View style={s.dots}>{images.map((m, i) => <View key={m.id} style={[s.dot, i === page && s.dotOn]} />)}</View>
            ) : null}
          </View>
        ) : <View style={[s.media, { height: mediaH }]}><ActivityIndicator color={colors.accentGreen} /></View>
      ) : null}

      {/* Actions */}
      <View style={s.actions}>
        <TouchableOpacity onPress={toggleLike} hitSlop={8} style={s.act} accessibilityRole="button" accessibilityState={{ selected: item.iLike }} accessibilityLabel={item.iLike ? "Unlike" : "Like"}>
          <Ionicons name={item.iLike ? "heart" : "heart-outline"} size={26} color={item.iLike ? colors.accentGreen : colors.textDark} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onComments(kind, id)} hitSlop={8} style={s.act} accessibilityRole="button" accessibilityLabel={`Comments (${item.commentCount})`}>
          <Ionicons name="chatbubble-outline" size={24} color={colors.textDark} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onShare(item)} hitSlop={8} style={s.act} accessibilityRole="button" accessibilityLabel="Share">
          <Ionicons name="paper-plane-outline" size={24} color={colors.textDark} />
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <TouchableOpacity onPress={toggleSave} hitSlop={8} style={s.act} accessibilityRole="button" accessibilityState={{ selected: item.saved }} accessibilityLabel={item.saved ? "Remove from Saved" : "Save"}>
          <Ionicons name={item.saved ? "bookmark" : "bookmark-outline"} size={24} color={colors.textDark} />
        </TouchableOpacity>
      </View>

      {/* Text */}
      <View style={s.text}>
        {item.likeCount ? <Text style={s.likes}>{item.likeCount} {item.likeCount === 1 ? "like" : "likes"}</Text> : null}
        {caption ? (
          <Text style={s.caption} numberOfLines={captionOpen ? undefined : 3} onPress={() => setCaptionOpen((v) => !v)}>
            <Text style={s.captionName}>{name} </Text>{caption}
          </Text>
        ) : null}
        <View style={s.tags}>
          {catLabel ? <Text style={s.cat}>{catLabel}</Text> : null}
          {post?.project?.title ? <Text style={s.project} onPress={() => router.push(`/missions/project/${post.project!.id}` as any)}>· {post.project.title}</Text> : null}
        </View>
        {item.commentCount ? (
          <Text style={s.viewAll} onPress={() => onComments(kind, id)} accessibilityRole="button">View all {item.commentCount} {item.commentCount === 1 ? "comment" : "comments"}</Text>
        ) : (
          <Text style={s.viewAll} onPress={() => onComments(kind, id)} accessibilityRole="button">Add a comment…</Text>
        )}
        {story ? <Text style={s.viewAll} onPress={open} accessibilityRole="link">Read the full story</Text> : null}
      </View>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, overflow: "hidden" },
    head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
    avatarWrap: { borderRadius: 18 },
    avatar: { width: 36, height: 36, borderRadius: 18 },
    avatarFallback: { backgroundColor: withAlpha(c.accentGreen, 0.12), alignItems: "center", justifyContent: "center" },
    name: { fontSize: 14, color: c.textDark, fontFamily: "Inter_700Bold" },
    and: { fontFamily: "Inter_600SemiBold", color: c.textDark },
    meta: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },
    badge: { fontSize: 11.5, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5, borderWidth: 1, borderColor: c.borderBeige, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
    media: { width: "100%", backgroundColor: c.cardBeige, alignItems: "center", justifyContent: "center" },
    expand: { position: "absolute", right: 10, top: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
    play: { width: 64, height: 64, borderRadius: 32, backgroundColor: withAlpha(c.textDark, 0.55), alignItems: "center", justifyContent: "center" },
    dots: { flexDirection: "row", justifyContent: "center", gap: 5, paddingTop: 8 },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.borderBeige },
    dotOn: { backgroundColor: c.accentGreen },
    actions: { flexDirection: "row", alignItems: "center", paddingHorizontal: 6, paddingTop: 4 },
    act: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    text: { paddingHorizontal: 14, paddingBottom: 14, gap: 4 },
    likes: { fontSize: 14, color: c.textDark, fontFamily: "Inter_700Bold" },
    caption: { fontSize: 14, lineHeight: 20, color: c.textDark, fontFamily: "Inter_400Regular" },
    captionName: { fontFamily: "Inter_700Bold" },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
    cat: { fontSize: 12, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold" },
    project: { fontSize: 12, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    viewAll: { fontSize: 13.5, color: c.textMuted, fontFamily: "Inter_400Regular" },
  });
}
