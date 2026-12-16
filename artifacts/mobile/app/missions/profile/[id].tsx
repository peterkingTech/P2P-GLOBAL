import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Image, ActivityIndicator, useWindowDimensions, Linking } from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton } from "@/components/ui";
import { MHeader, MSection, useMissionStyles } from "@/components/missions/ui";
import MissionCard, { feedItemKey, type FeedItem } from "@/components/missions/MissionCard";
import CommentsSheet from "@/components/missions/CommentsSheet";
import MissionShareSheet from "@/components/missions/MissionShareSheet";
import { getAccount, followAccount, setPostNotifications, getCollections, updateAccount, ACCOUNT_KIND_LABEL, type SocialKind } from "@/lib/missionsNetApi";
import { pickSquareImage, uploadMissionLogo } from "@/lib/pictureUpload";
import { useAuth } from "@/contexts/AuthContext";
import { MISSION_CATEGORIES } from "@/lib/missionCategories";
import { getSpotlight, type SpotlightDetail } from "@/lib/missionSpotlightsApi";
import SpotlightHeader from "@/components/missions/spotlight/SpotlightHeader";
import SpotlightActions from "@/components/missions/spotlight/SpotlightActions";
import SpotlightJourney from "@/components/missions/spotlight/SpotlightJourney";
import ProfilePostGrid from "@/components/missions/ProfilePostGrid";

// A mission profile (individual, church, ministry/organisation, other). Type is always shown; the verified mark only
// when P2P verified it. Posts include the ones this account collaborates on. People who manage it get "Manage".
// No follower count in public (no vanity numbers) — owners see it on their dashboard.

export default function MissionProfileScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, s } = useMissionStyles();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const cardW = Math.min(width, 720) - 32;
  const [data, setData] = useState<Awaited<ReturnType<typeof getAccount>> | null>(null);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [collections, setCollections] = useState<{ id: string; title: string; count: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"posts" | "journey" | "projects" | "collections">("posts");
  const [comments, setComments] = useState<{ kind: SocialKind; id: string } | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [spot, setSpot] = useState<SpotlightDetail | null>(null);
  // Posts as an Instagram-style grid (default) or full cards; older posts load a page at a time (owner 2026-12-16).
  const [view, setView] = useState<"grid" | "list">("grid");
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await getAccount(String(id));
      setData(r);
      // Mission Spotlights (281): the Spotlight's own information + what this person may do (manage, claim, report).
      if (r.profile.isSpotlight) setSpot(await getSpotlight(String(id)).catch(() => null));
      else setSpot(null);
      setItems(r.posts.map((p) => ({ type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved })));
      setNextBefore(r.nextBefore ?? null);
      setCollections((await getCollections(String(id)).catch(() => ({ collections: [] as any[] }))).collections);
    } catch (e: any) { setError(e?.message || "This profile isn't available."); }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function loadMore() {
    if (!nextBefore || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await getAccount(String(id), nextBefore);
      setItems((list) => {
        const have = new Set(list.map(feedItemKey));
        const more: FeedItem[] = r.posts.map((p) => ({ type: "post", post: p, likeCount: p.likeCount, iLike: p.iLike, commentCount: p.commentCount, saved: p.saved }));
        return [...list, ...more.filter((x) => !have.has(feedItemKey(x)))];
      });
      setNextBefore(r.nextBefore ?? null);
    } catch (e: any) { setNotice(e?.message || "More posts couldn't load."); } finally { setLoadingMore(false); }
  }

  async function toggleFollow() {
    if (!data) return;
    setBusy(true);
    try { await followAccount(data.profile.id, !data.profile.isFollowing); await load(); } finally { setBusy(false); }
  }

  // "Turn on post notifications" (owner 2026-12-14, like Instagram's bell). Turning it on also follows.
  async function toggleNotify() {
    if (!data) return;
    setBusy(true); setNotice(null);
    const on = !data.profile.notifyPosts;
    try {
      await setPostNotifications(data.profile.id, on);
      setNotice(on ? `You'll be notified when ${data.profile.name} posts.` : "Post notifications turned off.");
      await load();
    } catch (e: any) { setNotice(e?.message || "That didn't work."); } finally { setBusy(false); }
  }

  if (error) return <View style={s.screen}><MHeader title="Mission profile" /><Text style={[s.text, { padding: 24 }]}>{error}</Text></View>;
  if (!data) return <View style={s.screen}><MHeader title="Mission profile" /><ActivityIndicator style={{ marginTop: 40 }} color={colors.accentGreen} /></View>;
  const p = data.profile;
  const manages = p.myRole === "owner" || p.myRole === "admin";
  const status = p.kind === "individual" ? null : p.verified ? "Verified by P2P" : p.verification === "pending" ? "Verification pending" : "Not verified";

  return (
    <View style={s.screen}>
      <MHeader title={p.name} right={manages ? (
        <TouchableOpacity onPress={() => router.push(`/missions/manage/${p.id}` as any)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Manage account">
          <Ionicons name="settings-outline" size={21} color={colors.textDark} />
        </TouchableOpacity>
      ) : null} />
      <ScrollView contentContainerStyle={[s.content, spot ? { maxWidth: 1100 } : null]}>
        {spot ? (
          <>
            <SpotlightHeader s={spot.spotlight} />
            <SpotlightActions detail={spot} onChanged={load} />
          </>
        ) : (<>
        <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
          {p.logoUrl ? <Image source={{ uri: p.logoUrl }} style={{ width: 76, height: 76, borderRadius: 38 }} /> : (
            <View style={{ width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", backgroundColor: colors.cardBeige }}>
              <Ionicons name={p.kind === "church" ? "home" : p.kind === "organisation" ? "business" : p.kind === "other" ? "git-network" : "person"} size={32} color={colors.accentGreen} />
            </View>
          )}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.title}>{p.name}{p.verified ? " " : ""}{p.verified ? <Ionicons name="checkmark-circle" size={18} color={colors.accentGreen} /> : null}</Text>
            <Text style={s.badge}>{p.official ? "Official · P2P Global" : ACCOUNT_KIND_LABEL[p.kind]}</Text>
            {status ? <Text style={s.muted}>{status}</Text> : null}
          </View>
        </View>
        {manages ? (
          <TouchableOpacity accessibilityRole="button" style={{ minHeight: 36, justifyContent: "center", marginTop: 6 }} onPress={async () => {
            try {
              const asset = await pickSquareImage(); if (!asset || !user) return;
              await updateAccount(p.id, { logoPath: await uploadMissionLogo(user.id, p.id, asset) });
              await load();
            } catch (e: any) { setError(e?.message ?? "The picture didn't upload."); }
          }}>
            <Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen, fontFamily: "Inter_600SemiBold" }]}>{p.logoUrl ? "Change profile picture" : "Add a profile picture"}</Text>
          </TouchableOpacity>
        ) : null}
        {p.description ? <Text style={[s.text, { marginTop: 14 }]}>{p.description}</Text> : null}
        <Text style={[s.muted, { marginTop: 8 }]}>
          {[p.region, p.countryCode].filter(Boolean).join(", ")}
          {p.focus.length ? `${p.region || p.countryCode ? " · " : ""}${p.focus.map((f) => MISSION_CATEGORIES.find((c) => c.key === f)?.label ?? f).join(", ")}` : ""}
        </Text>
        {p.website ? <Text style={[s.muted, { color: colors.accentText ?? colors.accentGreen }]} onPress={() => Linking.openURL(p.website!)} accessibilityRole="link">{p.website}</Text> : null}
        </>)}
        <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
          {manages ? <AppButton label="Manage account" icon="settings-outline" onPress={() => router.push(`/missions/manage/${p.id}` as any)} style={{ flex: 1 }} />
            : <AppButton label={p.isFollowing ? "Following" : "Follow"} icon={p.isFollowing ? "checkmark" : "person-add-outline"} variant={p.isFollowing ? "secondary" : "primary"} loading={busy} onPress={toggleFollow} style={{ flex: 1 }} />}
          {!manages && p.notifyReady !== false ? (
            <TouchableOpacity onPress={toggleNotify} disabled={busy} style={{ width: 48, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: p.notifyPosts ? colors.accentGreen : colors.borderBeige, alignItems: "center", justifyContent: "center" }}
              accessibilityRole="switch" accessibilityState={{ checked: !!p.notifyPosts }} accessibilityLabel={p.notifyPosts ? "Post notifications on. Turn off" : "Turn on post notifications"}>
              <Ionicons name={p.notifyPosts ? "notifications" : "notifications-outline"} size={21} color={p.notifyPosts ? colors.accentGreen : colors.textDark} />
            </TouchableOpacity>
          ) : null}
        </View>
        {notice ? <Text style={[s.muted, { marginTop: 8 }]}>{notice}</Text> : null}

        <View style={s.tabRow}>
          {(spot ? (["posts", "journey", "projects", "collections"] as const) : (["posts", "projects", "collections"] as const)).map((k) => (
            <TouchableOpacity key={k} onPress={() => setTab(k)} style={[s.chip, tab === k && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
              <Text style={[s.chipText, tab === k && s.chipTextOn]}>{k === "posts" ? "Posts" : k === "journey" ? "Mission Journey" : k === "projects" ? "Projects" : "Collections"}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === "posts" ? (
          <MSection title="Posts" right={items.length ? (
            <View style={{ flexDirection: "row", gap: 4 }} accessibilityRole="tablist">
              {(["grid", "list"] as const).map((v) => (
                <TouchableOpacity key={v} onPress={() => setView(v)} accessibilityRole="tab" accessibilityState={{ selected: view === v }} accessibilityLabel={v === "grid" ? "Grid view" : "List view"}
                  style={{ width: 40, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: view === v ? colors.card : "transparent" }}>
                  <Ionicons name={v === "grid" ? "grid-outline" : "list-outline"} size={20} color={view === v ? colors.textDark : colors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          ) : undefined}>
            {!items.length ? <Text style={s.muted}>No posts yet.</Text> : view === "grid" ? (
              <ProfilePostGrid posts={items.map((i) => (i as any).post).filter(Boolean)} width={cardW} onOpen={(p) => router.push(`/missions/post/${p.id}` as any)} />
            ) : <View style={{ gap: 16 }}>{items.map((i) => (
              <MissionCard key={feedItemKey(i)} item={i} width={cardW} onComments={(k, pid) => setComments({ kind: k, id: pid })} onShare={setSharing}
                onPlay={(it) => router.push(`/missions/reels?start=${feedItemKey(it)}` as any)}
                onChange={(n) => setItems((list) => list.map((x) => (feedItemKey(x) === feedItemKey(n) ? n : x)))} />
            ))}</View>}
            {nextBefore ? <AppButton label={loadingMore ? "Loading…" : "Show more posts"} variant="secondary" onPress={loadMore} disabled={loadingMore} style={{ marginTop: 12, alignSelf: "center" }} /> : null}
          </MSection>
        ) : tab === "journey" && spot ? (
          <SpotlightJourney profileId={spot.spotlight.id} posts={data.posts.map((p) => ({ id: p.id, caption: p.caption }))} />
        ) : tab === "projects" ? (
          <MSection title="Projects">
            {data.projects.length ? data.projects.map((pr) => (
              <TouchableOpacity key={pr.id} style={s.row} onPress={() => router.push(`/missions/project/${pr.id}` as any)} accessibilityRole="button">
                <Ionicons name="flag-outline" size={20} color={colors.accentGreen} />
                <View style={{ flex: 1 }}><Text style={s.strong}>{pr.title}</Text><Text style={s.muted}>{[pr.status, pr.region].filter(Boolean).join(" · ")}</Text></View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            )) : <Text style={s.muted}>No projects to show.</Text>}
          </MSection>
        ) : (
          <MSection title="Collections">
            {collections.length ? collections.map((c) => (
              <TouchableOpacity key={c.id} style={s.row} onPress={() => router.push(`/missions/collection/${c.id}` as any)} accessibilityRole="button">
                <Ionicons name="albums-outline" size={20} color={colors.accentGreen} />
                <View style={{ flex: 1 }}><Text style={s.strong}>{c.title}</Text><Text style={s.muted}>{c.count} {c.count === 1 ? "post" : "posts"}</Text></View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            )) : <Text style={s.muted}>No collections yet.</Text>}
          </MSection>
        )}
      </ScrollView>
      <CommentsSheet target={comments} onClose={() => setComments(null)} onCountChange={(_k, cid, n) => setItems((list) => list.map((x) => (x.type === "post" && x.post.id === cid ? { ...x, commentCount: n } : x)))} />
      <MissionShareSheet item={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}
