import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, useWindowDimensions, Alert, Platform, StyleSheet, Image, Modal, Pressable, Linking, type NativeSyntheticEvent, type NativeScrollEvent } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import CommentsSheet from "@/components/missions/CommentsSheet";
import { reportMissionContent, MISSION_REPORT_REASONS } from "@/lib/missionReports";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import { InlineVideo, PhotoMusic, MuteButton, stageFor, mediaRatioOf, Backdrop, FitImage, fitFor } from "@/components/missions/PostMedia";
import { musicLine } from "@/lib/musicApi";
import { categoryLabel } from "@/lib/missionCategories";
import { timeAgo } from "@/lib/timeFormat";
import { MISSIONS_ROUTE } from "@/lib/moreRoutes";
import {
  getPost, updatePost, removePost, removeCollaborator, getMyAccounts, like, savePost, exportPostVideo,
  type MissionAccount, type MissionPost,
} from "@/lib/missionsNetApi";

// One mission post, FULL SCREEN (owner 2026-12-14), like Instagram: the media fills the screen (a Reel plays and
// loops, photos swipe and their song plays), like / comment / share / save down the side, the account, music and
// caption at the bottom. The "⋯" menu: for the posting account's owner and administrators — Edit post, publish a
// draft, archive / restore, save or share the video file, remove; for a collaborating account — leave.
// Controls over media are always light on a dark scrim, in every theme, because the picture behind them varies.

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

function confirm(title: string, msg: string, ok: () => void) {
  if (Platform.OS === "web") { if (typeof window !== "undefined" && window.confirm(`${title}\n\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Yes", style: "destructive", onPress: ok }]);
}

async function saveOrShareFile(url: string, fileName: string) {
  if (Platform.OS === "web") { if (typeof window !== "undefined") window.open(url, "_blank"); else await Linking.openURL(url); return; }
  const fs = require("expo-file-system") as typeof import("expo-file-system");
  const Sharing = require("expo-sharing") as typeof import("expo-sharing");
  const file = new fs.File(fs.Paths.cache, fileName);
  if (file.exists) file.delete();
  await fs.File.downloadFileAsync(url, file);
  await Sharing.shareAsync(file.uri, { mimeType: "video/mp4", dialogTitle: "Save or share the video" });
}

export default function MissionPostScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [focused, setFocused] = useState(true);
  // Stop the video / song when another screen opens on top (Edit, a profile) and start again on return.
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width, height } = useWindowDimensions();
  const [post, setPost] = useState<MissionPost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [myIds, setMyIds] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState(false);
  const [comments, setComments] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await getPost(String(id));
      setPost(r.post);
      const acc = await getMyAccounts().catch(() => ({ accounts: [] as MissionAccount[] }));
      setMyIds(new Set(acc.accounts.filter((a) => a.role === "owner" || a.role === "admin").map((a) => a.id)));
    } catch (e: any) { setError(e?.message || "This post isn't available."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const close = () => (router.canGoBack() ? router.back() : router.replace(MISSIONS_ROUTE as any));
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMenu(false); setError(null); setNote(null);
    try { await fn(); setNote(done); await load(); } catch (e: any) { setError(e?.message || "That didn't work."); }
  };

  if (!post) {
    return (
      <View style={[st.screen, { alignItems: "center", justifyContent: "center" }]}>
        {error ? <Text style={[st.caption, { padding: 24, textAlign: "center" }]}>{error}</Text> : <ActivityIndicator color={OVER} />}
        <TouchableOpacity onPress={close} style={[st.topBtn, { position: "absolute", left: 12, top: insets.top + 8 }]} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={OVER} /></TouchableOpacity>
      </View>
    );
  }

  const video = post.media.find((m) => m.type === "video");
  const images = post.media.filter((m) => m.type === "image");
  const collabs = post.collaborators.filter((c) => c.status === "accepted");
  const myCollab = post.collaborators.find((c) => myIds.has(c.id) && c.status === "accepted");
  const active = focused && !menu && !comments && !sharing;
  const toggleLike = async () => {
    const on = !post.iLike;
    setPost({ ...post, iLike: on, likeCount: post.likeCount + (on ? 1 : -1) });
    try { await like("posts", post.id, on); } catch { setPost(post); }
  };
  const toggleSave = async () => {
    const on = !post.saved;
    setPost({ ...post, saved: on });
    try { await savePost(post.id, on); } catch { setPost(post); }
  };
  const exportVideo = async () => {
    setMenu(false); setError(null); setNote(null);
    setBusy(post.music?.status === "ready" && !post.music.hasExport ? "Preparing the video with its song (licensed for sharing)…" : "Preparing the video…");
    try {
      const r = await exportPostVideo(post.id);
      await saveOrShareFile(r.url, r.fileName);
      setNote(r.withMusic ? "Video ready, with its song licensed for sharing outside P2P." : "Video ready.");
    } catch (e: any) { setError(e?.message || "The video couldn't be prepared."); }
    finally { setBusy(null); }
  };
  const place = [post.placeLabel, post.countryCode].filter(Boolean).join(", ");
  const meta = [categoryLabel(post.category), place, timeAgo(post.publishedAt ?? post.createdAt, "ago")].filter(Boolean).join(" · ");

  // Fit every screen: edge to edge on phones; on tablets and computers a frame in the post's own shape, as large as the
  // screen allows, over a blurred backdrop.
  const { wide, stageW, left } = stageFor(width, height, mediaRatioOf(video ?? images[0] ?? null));
  const onPage = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, stageW)));
  const textSize = Math.round(Math.max(20, Math.min(30, stageW / 17)));

  return (
    <View style={st.screen}>
      {wide ? <Backdrop imageUrl={images[0]?.url ?? null} tone={video || images.length ? "#000000" : "#07121F"} /> : null}
      <View style={{ position: "absolute", top: 0, bottom: 0, left, width: stageW, overflow: "hidden" }}>
      {video ? (
        <View style={StyleSheet.absoluteFill}>
          <InlineVideo active={active} paused={paused} url={video.url} trimStart={video.trimStart ?? null} trimEnd={video.trimEnd ?? null} contentFit={fitFor(video.width, video.height, stageW, height)} />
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
          {post.music?.audioUrl ? <PhotoMusic url={post.music.audioUrl} active={active} /> : null}
          {images.length > 1 ? <View style={[st.dots, { top: insets.top + 60 }]}>{images.map((m, i) => <View key={m.id} style={[st.dot, i === page && st.dotOn]} />)}</View> : null}
        </View>
      ) : (
        <View style={[StyleSheet.absoluteFill, st.textOnly, wide && { paddingRight: 28 }]}>
          <Text style={[st.updateText, { fontSize: textSize, lineHeight: Math.round(textSize * 1.4) }]}>{post.caption}</Text>
        </View>
      )}

      {/* The fade sits behind the name and caption on EVERY post (text too), across the whole frame. */}
      <Fades show />
      </View>
      {/* Top bar */}
      <View style={[st.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <TouchableOpacity onPress={close} style={st.topBtn} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={OVER} /></TouchableOpacity>
        <View style={{ flex: 1, alignItems: "center" }}>
          {post.status !== "published" ? <Text style={st.badge}>{post.status === "draft" ? "Draft" : "Archived"}</Text> : null}
        </View>
        {/* Everyone gets the menu: managers edit/remove, everyone else can report (App Store 1.2). */}
        <TouchableOpacity onPress={() => { setReporting(false); setMenu(true); }} style={st.topBtn} accessibilityRole="button" accessibilityLabel="More options"><Ionicons name="ellipsis-horizontal" size={22} color={OVER} /></TouchableOpacity>
      </View>

      {/* Side actions */}
      <View style={[st.side, { bottom: insets.bottom + 150, right: wide ? Math.max(10, left - 64) : 10 }]}>
        <TouchableOpacity onPress={toggleLike} style={st.sideBtn} accessibilityRole="button" accessibilityState={{ selected: post.iLike }} accessibilityLabel={post.iLike ? "Unlike" : "Like"}>
          <Ionicons name={post.iLike ? "heart" : "heart-outline"} size={28} color={OVER} />
        </TouchableOpacity>
        {post.likeCount ? <Text style={st.count}>{post.likeCount}</Text> : null}
        {post.commentsEnabled ? (
          <>
            <TouchableOpacity onPress={() => setComments(true)} style={st.sideBtn} accessibilityRole="button" accessibilityLabel={`Comments (${post.commentCount})`}>
              <Ionicons name="chatbubble-outline" size={26} color={OVER} />
            </TouchableOpacity>
            {post.commentCount ? <Text style={st.count}>{post.commentCount}</Text> : null}
          </>
        ) : null}
        <TouchableOpacity onPress={() => setSharing(true)} style={st.sideBtn} accessibilityRole="button" accessibilityLabel="Share"><Ionicons name="paper-plane-outline" size={25} color={OVER} /></TouchableOpacity>
        <TouchableOpacity onPress={toggleSave} style={st.sideBtn} accessibilityRole="button" accessibilityState={{ selected: post.saved }} accessibilityLabel={post.saved ? "Remove from Saved" : "Save"}>
          <Ionicons name={post.saved ? "bookmark" : "bookmark-outline"} size={25} color={OVER} />
        </TouchableOpacity>
        {video || post.music?.audioUrl ? <MuteButton style={st.muteSide} /> : null}
      </View>

      {/* Bottom: account, music, caption */}
      <View style={[st.bottom, { paddingBottom: insets.bottom + 18, left, right: undefined, width: stageW, paddingRight: wide ? 16 : 72 }]}>
        <TouchableOpacity style={st.who} onPress={() => post.account && router.push(`/missions/profile/${post.account.id}` as any)} accessibilityRole="button" accessibilityLabel={`${post.account?.name ?? "Account"} profile`}>
          {post.account?.logoUrl ? <Image source={{ uri: post.account.logoUrl }} style={st.avatar} /> : <View style={[st.avatar, st.avatarFallback]}><Ionicons name="earth" size={15} color={OVER} /></View>}
          <Text style={st.name} numberOfLines={1}>
            {post.account?.name ?? "P2P Missions"}{post.account?.verified ? " ✓" : ""}
            {collabs.length ? <Text style={st.and} onPress={() => router.push(`/missions/profile/${collabs[0].id}` as any)}> and {collabs.length === 1 ? collabs[0].name : `${collabs.length} others`}</Text> : null}
          </Text>
        </TouchableOpacity>
        {musicLine(post.music) ? <Text style={st.meta} numberOfLines={1}>{musicLine(post.music)}</Text> : null}
        {post.caption && (video || images.length) ? (
          <Text style={st.caption} numberOfLines={captionOpen ? 12 : 2} onPress={() => setCaptionOpen((v) => !v)}>{post.caption}</Text>
        ) : null}
        {meta ? <Text style={st.meta}>{meta}</Text> : null}
        {post.location ? <Text style={[st.meta, { textDecorationLine: "underline" }]} onPress={() => router.push(`/missions/map?lat=${post.location!.lat}&lng=${post.location!.lng}&zoom=${post.location!.approximate ? 10 : 15}&focus=post:${post.id}` as any)} accessibilityRole="link">See on the Missions map{post.location.label ? ` · ${post.location.label}` : ""}</Text> : null}
        {post.project?.title ? <Text style={st.meta} onPress={() => router.push(`/missions/project/${post.project!.id}` as any)}>Project: {post.project.title}</Text> : null}
        {busy ? <Text style={st.note}>{busy}</Text> : note ? <Text style={st.note}>{note}</Text> : null}
        {error ? <Text style={[st.note, { color: "#FFB4A8" }]}>{error}</Text> : null}
      </View>

      {/* ⋯ menu */}
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={st.backdrop} onPress={() => setMenu(false)} accessibilityLabel="Close menu" />
        <View style={[st.menu, { paddingBottom: insets.bottom + 12 }]}>
          {post.canManage ? (
            <>
              <MenuRow icon="create-outline" label="Edit post" onPress={() => { setMenu(false); router.push(`/missions/post/edit/${post.id}` as any); }} />
              {post.status === "draft" ? <MenuRow icon="send" label="Publish now" onPress={() => act(() => updatePost(post.id, { action: "publish" }), "Published.")} /> : null}
              {video ? <MenuRow icon="download-outline" label="Save or share the video file" help={post.music?.status === "ready" && !post.music.hasExport ? "With its song: licensed once for sharing outside P2P" : undefined} onPress={exportVideo} /> : null}
              {post.status === "published" ? <MenuRow icon="archive-outline" label="Archive (hide, keep)" onPress={() => act(() => updatePost(post.id, { action: "archive" }), "Archived — hidden from feeds and kept.")} /> : null}
              {post.status === "archived" ? <MenuRow icon="refresh-outline" label="Restore" onPress={() => act(() => updatePost(post.id, { action: "unarchive" }), "Restored.")} /> : null}
              <MenuRow icon="trash-outline" label="Remove post" danger onPress={() => { setMenu(false); confirm("Remove this post?", "It disappears for everyone. The account's activity history keeps a record.", () => act(async () => { await removePost(post.id); close(); }, "Removed.")); }} />
            </>
          ) : myCollab ? (
            <MenuRow icon="exit-outline" label="Leave this collaboration" onPress={() => { setMenu(false); confirm("Leave this collaboration?", "Your account will no longer appear on this post. The post stays.", () => act(() => removeCollaborator(post.id, myCollab.id), "You left the collaboration.")); }} />
          ) : null}
          {!post.canManage ? (reporting ? (
            <>
              <Text style={{ color: "#fff", fontFamily: "Inter_700Bold", fontSize: 15, paddingHorizontal: 16, paddingVertical: 8 }}>Why are you reporting this post?</Text>
              {MISSION_REPORT_REASONS.map(([label, code]) => (
                <MenuRow key={code} icon="flag-outline" label={label} onPress={async () => {
                  setMenu(false); setReporting(false); setError(null);
                  const err = await reportMissionContent("mission_post", post.id, code);
                  if (err) setError(err); else setNote("Thank you. P2P's moderators will review this post.");
                }} />
              ))}
            </>
          ) : (
            <MenuRow icon="flag-outline" label="Report post" danger onPress={() => setReporting(true)} />
          )) : null}
          <MenuRow icon="close" label="Cancel" onPress={() => { setReporting(false); setMenu(false); }} />
        </View>
      </Modal>

      <CommentsSheet target={comments ? { kind: "posts", id: post.id } : null} onClose={() => setComments(false)} onCountChange={(_k, _id, n) => setPost((p) => (p ? { ...p, commentCount: n } : p))} />
      <MissionShareSheet item={sharing ? { type: "post", post, likeCount: post.likeCount, iLike: post.iLike, commentCount: post.commentCount, saved: post.saved } : null} onClose={() => setSharing(false)} />
    </View>
  );
}

function MenuRow({ icon, label, help, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; help?: string; onPress: () => void; danger?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} style={st.menuRow} accessibilityRole="button">
      <Ionicons name={icon} size={21} color={danger ? "#FF8A7A" : OVER} />
      <View style={{ flex: 1 }}>
        <Text style={[st.menuText, danger && { color: "#FF8A7A" }]}>{label}</Text>
        {help ? <Text style={st.menuHelp}>{help}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000" },
  pausedIcon: { position: "absolute", alignSelf: "center", top: "45%", width: 84, height: 84, borderRadius: 42, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  textOnly: { alignItems: "center", justifyContent: "center", paddingVertical: 32, paddingLeft: 28, paddingRight: 76, backgroundColor: "#0B1B2E" }, // clear of the side buttons
  updateText: { color: OVER, fontSize: 22, lineHeight: 31, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  topBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: SCRIM, alignItems: "center", justifyContent: "center" },
  badge: { color: OVER, fontSize: 11.5, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6, backgroundColor: SCRIM, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, overflow: "hidden" },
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
  caption: { color: OVER, fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  meta: { color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontFamily: "Inter_500Medium" },
  note: { color: OVER, fontSize: 12.5, fontFamily: "Inter_600SemiBold", marginTop: 4 },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)" },
  menu: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#16181C", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 8 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, minHeight: 56 },
  menuText: { color: OVER, fontSize: 15.5, fontFamily: "Inter_600SemiBold" },
  menuHelp: { color: "rgba(255,255,255,0.65)", fontSize: 12, fontFamily: "Inter_400Regular" },
});
