import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, ActivityIndicator, TextInput, useWindowDimensions, Image } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useScrollToTopOnTabReselect, useTabCapsuleTopInset } from "@/components/IPadTabCapsule";
import { useLayout, centeredMaxWidth } from "@/hooks/useLayout";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { withAlpha } from "@/lib/colorUtils";
import { timeAgo } from "@/lib/timeFormat";
import {
  getMissionStories, getMissionFields, getSavedMissionStories, getMissionMediaSignedUrl,
  type MissionStory, type MissionField,
} from "@/lib/missionsApi";
import { MISSION_CATEGORIES, categoryForFocus } from "@/lib/missionCategories";

// Missions inside the More tab (owner 2026-12-12: "change Missions with About P2P on the More tab"; brief
// "Missions Network Redesign"). Four areas for every member — Feed, Discover, Create, My Missions — and no admin
// dashboard here (that lives in Admin only).
// What works today uses the existing data: published mission stories (photo / video / written), mission fields
// and saved stories. Member posting, Following, projects, collaborations, collections, the Mission Journey, mission
// profiles and drafts need the Missions network tables (migration 274, proposed — not applied); until then those
// places say so plainly instead of showing empty promises. No popularity counts, no rankings, no advertising.

type Area = "feed" | "discover" | "create" | "mine";
type FeedTab = "forYou" | "following" | "discover";
type MineTab = "posts" | "projects" | "collaborations" | "saved" | "drafts";

function useStoryMedia(story: MissionStory) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (story.mediaPath && story.mediaType === "photo") getMissionMediaSignedUrl(story.mediaPath).then((u) => { if (live) setUrl(u); }).catch(() => {});
    return () => { live = false; };
  }, [story.mediaPath, story.mediaType]);
  return url;
}

function FeedCard({ story, width, onOpen, onPlay }: { story: MissionStory; width: number; onOpen: () => void; onPlay: () => void }) {
  const { colors } = useTheme();
  const s = makeStyles(colors);
  const { t } = useTranslation();
  const photo = useStoryMedia(story);
  const cat = categoryForFocus(story.missionFocus?.[0]);
  const mediaH = Math.round(Math.min(width, 640) * (story.mediaType === "video" ? 1.25 : 0.8));
  return (
    <View style={s.post}>
      <View style={s.postHead}>
        <View style={s.avatar}><Ionicons name="earth" size={16} color={colors.accentGreen} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.postWho} numberOfLines={1}>{story.authorName || t("missions.v2.p2pMissions")}</Text>
          <Text style={s.postMeta} numberOfLines={1}>
            {[story.missionField?.title, story.missionField?.country, timeAgo(story.publishedAt ?? story.createdAt, "ago")].filter(Boolean).join(" · ")}
          </Text>
        </View>
      </View>
      {story.mediaType ? (
        <TouchableOpacity activeOpacity={0.92} onPress={story.mediaType === "video" ? onPlay : onOpen} style={[s.media, { height: mediaH }]}
          accessibilityRole="button" accessibilityLabel={story.mediaType === "video" ? `${t("missions.v2.playVideo")}: ${story.title}` : story.title}>
          {photo ? <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
          {story.mediaType === "video" ? (
            <View style={s.playBadge}><Ionicons name="play" size={28} color={colors.card} /></View>
          ) : !photo ? <ActivityIndicator color={colors.accentGreen} /> : null}
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity onPress={onOpen} accessibilityRole="button" style={s.postBody}>
        {cat ? <Text style={s.cat}>{cat.label}</Text> : null}
        <Text style={s.postTitle}>{story.title}</Text>
        {story.summary ? <Text style={s.postText} numberOfLines={3}>{story.summary}</Text> : null}
        <Text style={s.more}>{t("missions.v2.readMore")}</Text>
      </TouchableOpacity>
    </View>
  );
}

function Pending({ icon, title, text }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string }) {
  const { colors } = useTheme();
  const s = makeStyles(colors);
  return (
    <View style={s.pending}>
      <Ionicons name={icon} size={28} color={colors.textMuted} />
      <Text style={s.pendingTitle}>{title}</Text>
      <Text style={s.pendingText}>{text}</Text>
    </View>
  );
}

export default function MissionsHome({ topSlot, reselectKey = "more" }: { topSlot?: React.ReactNode; reselectKey?: string }) {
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
  const width = Math.min(winW, contentMaxWidth ?? winW) - 32;
  const topPad = insets.top + capsuleTopInset + (Platform.OS === "web" ? 67 : 0);

  const [area, setArea] = useState<Area>("feed");
  const [feedTab, setFeedTab] = useState<FeedTab>("forYou");
  const [mineTab, setMineTab] = useState<MineTab>("saved");
  const [stories, setStories] = useState<MissionStory[]>([]);
  const [fields, setFields] = useState<MissionField[]>([]);
  const [saved, setSaved] = useState<MissionStory[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [st, fl, sv] = await Promise.all([
        getMissionStories({ limit: 30 }),
        getMissionFields(),
        getSavedMissionStories().catch(() => []),
      ]);
      setStories(st.stories);
      setFields(fl);
      setSaved(sv.map((x) => x.story).filter((x): x is MissionStory => !!x));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const openStory = (id: string) => router.push(`/missions/story/${id}` as any);
  const openReels = (id?: string) => router.push((id ? `/missions/reels?start=${id}` : "/missions/reels") as any);

  const discoverStories = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cat = MISSION_CATEGORIES.find((c) => c.key === category);
    return stories.filter((st) => (!cat || st.missionFocus?.some((f) => cat.focusTags.includes(f)))
      && (!q || [st.title, st.summary ?? "", st.missionField?.title ?? "", st.missionField?.country ?? ""].some((x) => x.toLowerCase().includes(q))));
  }, [stories, query, category]);
  const hasVideo = stories.some((st) => st.mediaType === "video");

  const areas: [Area, string, keyof typeof Ionicons.glyphMap][] = [
    ["feed", t("missions.v2.feed"), "albums-outline"], ["discover", t("missions.v2.discover"), "compass-outline"],
    ["create", t("missions.v2.create"), "add-circle-outline"], ["mine", t("missions.v2.myMissions"), "person-circle-outline"],
  ];

  const feedList = (list: MissionStory[]) => (
    <View style={{ gap: 14 }}>
      {list.map((st) => <FeedCard key={st.id} story={st} width={width} onOpen={() => openStory(st.id)} onPlay={() => openReels(st.id)} />)}
    </View>
  );

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={[{ flex: 1 }, centeredMaxWidth(contentMaxWidth)]}>
        {topSlot}
        <View style={s.areaRow} accessibilityRole="tablist">
          {areas.map(([key, label, icon]) => (
            <TouchableOpacity key={key} onPress={() => setArea(key)} style={[s.areaBtn, area === key && s.areaOn]} accessibilityRole="tab" accessibilityState={{ selected: area === key }}>
              <Ionicons name={icon} size={18} color={area === key ? colors.accentGreen : colors.textMuted} />
              <Text style={[s.areaText, area === key && s.areaTextOn]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <ScrollView ref={scrollRef} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 100 }} keyboardShouldPersistTaps="handled">
          {loading ? <ActivityIndicator color={colors.accentGreen} style={{ marginTop: 40 }} /> : failed ? (
            <Pending icon="cloud-offline-outline" title={t("missions.v2.loadFailedTitle")} text={t("missions.v2.loadFailed")} />
          ) : area === "feed" ? (
            <>
              <View style={s.chips}>
                {([["forYou", t("missions.v2.forYou")], ["following", t("missions.v2.following")], ["discover", t("missions.v2.discover")]] as const).map(([k, label]) => (
                  <TouchableOpacity key={k} onPress={() => setFeedTab(k)} style={[s.chip, feedTab === k && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: feedTab === k }}>
                    <Text style={[s.chipText, feedTab === k && s.chipTextOn]}>{label}</Text>
                  </TouchableOpacity>
                ))}
                {hasVideo ? (
                  <TouchableOpacity onPress={() => openReels()} style={[s.chip, s.reelsChip]} accessibilityRole="button" accessibilityLabel={t("missions.v2.watchReels")}>
                    <Ionicons name="play-circle-outline" size={15} color={colors.accentGreen} />
                    <Text style={[s.chipText, { color: colors.accentText ?? colors.accentGreen }]}>{t("missions.v2.reels")}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              {feedTab === "following" ? (
                <Pending icon="person-add-outline" title={t("missions.v2.followingTitle")} text={t("missions.v2.needsUpdate")} />
              ) : stories.length === 0 ? (
                <Pending icon="earth-outline" title={t("missions.v2.emptyFeedTitle")} text={t("missions.v2.emptyFeed")} />
              ) : feedList(feedTab === "discover" ? [...stories].reverse() : stories)}
            </>
          ) : area === "discover" ? (
            <>
              <View style={s.search}>
                <Ionicons name="search" size={17} color={colors.textMuted} />
                <TextInput style={s.searchInput} value={query} onChangeText={setQuery} placeholder={t("missions.v2.searchPlaceholder")} placeholderTextColor={colors.textMuted} accessibilityLabel={t("missions.v2.searchPlaceholder")} />
              </View>
              <TouchableOpacity style={s.mapCard} onPress={() => router.push("/missions/map" as any)} accessibilityRole="button">
                <Ionicons name="map-outline" size={24} color={colors.accentGreen} />
                <View style={{ flex: 1 }}>
                  <Text style={s.mapTitle}>{t("missions.v2.mapTitle")}</Text>
                  <Text style={s.mapText}>{t("missions.v2.mapText")}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
              <Text style={s.heading}>{t("missions.v2.categories")}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <TouchableOpacity onPress={() => setCategory(null)} style={[s.chip, !category && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: !category }}>
                  <Text style={[s.chipText, !category && s.chipTextOn]}>{t("missions.v2.all")}</Text>
                </TouchableOpacity>
                {MISSION_CATEGORIES.map((c) => (
                  <TouchableOpacity key={c.key} onPress={() => setCategory(c.key)} style={[s.chip, category === c.key && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: category === c.key }}>
                    <Ionicons name={c.icon as any} size={14} color={category === c.key ? colors.accentGreen : colors.textMuted} />
                    <Text style={[s.chipText, category === c.key && s.chipTextOn]}>{t(`missions.v2.cat.${c.key}`, c.label)}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              {fields.length ? (
                <>
                  <Text style={s.heading}>{t("missions.v2.fields")}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                    {fields.map((f) => (
                      <TouchableOpacity key={f.id} style={s.field} onPress={() => router.push(`/missions/field/${f.slug}` as any)} accessibilityRole="button">
                        <Text style={s.fieldTitle} numberOfLines={2}>{f.title}</Text>
                        <Text style={s.fieldMeta}>{[f.country, f.region].filter(Boolean).join(" · ")}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </>
              ) : null}
              <Text style={s.heading}>{t("missions.v2.stories")}</Text>
              {discoverStories.length ? feedList(discoverStories) : <Text style={s.mapText}>{t("missions.v2.noMatches")}</Text>}
              <View style={s.linkRow}>
                <TouchableOpacity style={s.link} onPress={() => router.push("/missions/learn" as any)} accessibilityRole="button"><Text style={s.linkText}>{t("missions.v2.learn")}</Text></TouchableOpacity>
                <TouchableOpacity style={s.link} onPress={() => router.push("/missions/go" as any)} accessibilityRole="button"><Text style={s.linkText}>{t("missions.v2.go")}</Text></TouchableOpacity>
                <TouchableOpacity style={s.link} onPress={() => router.push("/kingdom-wins" as any)} accessibilityRole="button"><Text style={s.linkText}>{t("missions.v2.kingdomWins")}</Text></TouchableOpacity>
              </View>
            </>
          ) : area === "create" ? (
            <>
              <Text style={s.lead}>{t("missions.v2.createLead")}</Text>
              {([
                ["videocam-outline", t("missions.v2.createReel"), t("missions.v2.createReelText")],
                ["images-outline", t("missions.v2.createPhotos"), t("missions.v2.createPhotosText")],
                ["newspaper-outline", t("missions.v2.createUpdate"), t("missions.v2.createUpdateText")],
                ["flag-outline", t("missions.v2.createProject"), t("missions.v2.createProjectText")],
                ["id-card-outline", t("missions.v2.createProfile"), t("missions.v2.createProfileText")],
              ] as const).map(([icon, title, text]) => (
                <View key={title} style={[s.createRow, s.disabled]} accessibilityState={{ disabled: true }} accessibilityLabel={`${title}. ${text}. ${t("missions.v2.needsUpdateShort")}`}>
                  <Ionicons name={icon} size={22} color={colors.textMuted} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.createTitle}>{title}</Text>
                    <Text style={s.mapText}>{text}</Text>
                  </View>
                </View>
              ))}
              <Text style={s.note}>{t("missions.v2.needsUpdate")}</Text>
            </>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                {([["posts", t("missions.v2.myPosts")], ["projects", t("missions.v2.myProjects")], ["collaborations", t("missions.v2.collaborations")], ["saved", t("missions.v2.saved")], ["drafts", t("missions.v2.drafts")]] as const).map(([k, label]) => (
                  <TouchableOpacity key={k} onPress={() => setMineTab(k)} style={[s.chip, mineTab === k && s.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: mineTab === k }}>
                    <Text style={[s.chipText, mineTab === k && s.chipTextOn]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <View style={{ marginTop: 12 }}>
                {mineTab === "saved" ? (saved.length ? feedList(saved) : <Pending icon="bookmark-outline" title={t("missions.v2.savedEmptyTitle")} text={t("missions.v2.savedEmpty")} />)
                  : <Pending icon="construct-outline" title={t(`missions.v2.${mineTab === "posts" ? "myPosts" : mineTab === "projects" ? "myProjects" : mineTab}`)} text={t("missions.v2.needsUpdate")} />}
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.lightCream },
    areaRow: { flexDirection: "row", marginHorizontal: 16, marginTop: 12, marginBottom: 8, borderBottomWidth: 1, borderBottomColor: c.borderBeige },
    areaBtn: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 8, minHeight: 52, borderBottomWidth: 2, borderBottomColor: "transparent" },
    areaOn: { borderBottomColor: c.accentGreen },
    areaText: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_600SemiBold" },
    areaTextOn: { color: c.accentText ?? c.accentGreen },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 10 },
    chip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    chipOn: { borderColor: c.accentGreen, backgroundColor: withAlpha(c.accentGreen, 0.1) },
    reelsChip: { marginLeft: "auto" },
    chipText: { fontSize: 13, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    chipTextOn: { color: c.accentText ?? c.accentGreen },
    post: { backgroundColor: c.card, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige, overflow: "hidden" },
    postHead: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
    avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: withAlpha(c.accentGreen, 0.12), alignItems: "center", justifyContent: "center" },
    postWho: { fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    postMeta: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },
    media: { width: "100%", backgroundColor: c.cardBeige, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    playBadge: { width: 64, height: 64, borderRadius: 32, backgroundColor: withAlpha(c.textDark, 0.55), alignItems: "center", justifyContent: "center" },
    postBody: { padding: 14, gap: 4 },
    cat: { fontSize: 11.5, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },
    postTitle: { fontSize: 16.5, lineHeight: 22, color: c.textDark, fontFamily: "Inter_700Bold" },
    postText: { fontSize: 14, lineHeight: 20, color: c.textMid, fontFamily: "Inter_400Regular" },
    more: { fontSize: 13, color: c.accentText ?? c.accentGreen, fontFamily: "Inter_600SemiBold", marginTop: 4 },
    pending: { alignItems: "center", gap: 8, paddingVertical: 36, paddingHorizontal: 24 },
    pendingTitle: { fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold", textAlign: "center" },
    pendingText: { fontSize: 14, lineHeight: 20, color: c.textMuted, fontFamily: "Inter_400Regular", textAlign: "center", maxWidth: 520 },
    search: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, marginTop: 8 },
    searchInput: { flex: 1, fontSize: 15, color: c.textDark, fontFamily: "Inter_400Regular", paddingVertical: 10 },
    mapCard: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: withAlpha(c.accentGreen, 0.4), backgroundColor: withAlpha(c.accentGreen, 0.08) },
    mapTitle: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    mapText: { fontSize: 13, lineHeight: 18, color: c.textMuted, fontFamily: "Inter_400Regular" },
    heading: { fontSize: 13, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7, marginTop: 22, marginBottom: 10 },
    field: { width: 180, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, gap: 6 },
    fieldTitle: { fontSize: 14.5, color: c.textDark, fontFamily: "Inter_700Bold" },
    fieldMeta: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },
    linkRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
    link: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: c.borderBeige, justifyContent: "center", backgroundColor: c.card },
    linkText: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    lead: { fontSize: 14.5, lineHeight: 21, color: c.textMid, fontFamily: "Inter_400Regular", marginVertical: 12 },
    createRow: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, marginBottom: 10 },
    disabled: { opacity: 0.7 },
    createTitle: { fontSize: 15.5, color: c.textDark, fontFamily: "Inter_700Bold" },
    note: { fontSize: 13, lineHeight: 19, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 6 },
  });
}
