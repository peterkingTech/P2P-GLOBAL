// Plan collection cards (owner mockup 2026-12-02): a photo fills each card (P2P Global | Creative Studios images,
// p2p_curriculums.cover_image), darkened behind the title; until a collection has its photo, a rich gradient in
// its colour with its icon. A collection with sub-categories (Kingdom Influence) is a wide, gold-bordered
// featured card, followed by its sub-categories' cards.
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ImageBackground, ActivityIndicator } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { getApiUrl } from "@/lib/apiUrl";
import { getPlanCategoryMeta } from "@/lib/planCategories";

export interface CollectionInfo {
  id: string; title: string; description?: string | null; category: string | null; colorTheme: string;
  coverImage: string | null; planCount: number; totalLessons?: number; subcategoryCount?: number;
}

const GOLD = "#F2C94C";
/** Icons for the Kingdom Influence sub-categories (until they have their photos). */
const SUB_ICONS: Record<string, string> = {
  kingdom_influence_religion: "⛪", kingdom_influence_family: "👨‍👩‍👧", kingdom_influence_education: "🎓", kingdom_influence_government: "🏛️",
  kingdom_influence_business: "💼", kingdom_influence_arts_media: "🎨", kingdom_influence_science_technology: "🔬", kingdom_influence_sports: "⚽",
};
/** A darker shade of a hex colour (for the no-photo gradient). */
function shade(hex: string, f = 0.55) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return "#1F2937";
  const n = parseInt(m[1], 16);
  const c = (s: number) => Math.round(((n >> s) & 255) * f).toString(16).padStart(2, "0");
  return `#${c(16)}${c(8)}${c(0)}`;
}

/** The picture behind a card: the collection's photo, or its colour gradient with its icon on the left. */
function CardBackdrop({ c, iconSize = 30, children, style }: { c: CollectionInfo; iconSize?: number; children: React.ReactNode; style?: object }) {
  const meta = getPlanCategoryMeta(c.category);
  const color = meta?.color ?? c.colorTheme ?? "#1D9E75";
  const [failed, setFailed] = useState(false);
  if (c.coverImage && !failed) {
    return (
      <ImageBackground source={{ uri: c.coverImage }} style={style} imageStyle={{ borderRadius: 16 }} resizeMode="cover" onError={() => setFailed(true)}
        accessibilityIgnoresInvertColors>
        {/* Clear on the left (the photo's subject), darker on the right behind the title. */}
        <LinearGradient colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.35)", "rgba(0,0,0,0.72)"]} locations={[0, 0.4, 1]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[StyleSheet.absoluteFill, { borderRadius: 16 }]} />
        {children}
      </ImageBackground>
    );
  }
  return (
    <LinearGradient colors={[color, shade(color)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[style, { borderRadius: 16 }]}>
      <Text style={[s.backdropIcon, { fontSize: iconSize * 1.7 }]} importantForAccessibility="no">{meta?.icon ?? SUB_ICONS[c.category ?? ""] ?? "📖"}</Text>
      {children}
    </LinearGradient>
  );
}

const plansLabel = (n: number) => `${n} plan${n === 1 ? "" : "s"}`;

/** A regular collection (two per row). */
export function CollectionCard({ c, onPress, compact }: { c: CollectionInfo; onPress: () => void; compact?: boolean }) {
  const title = getPlanCategoryMeta(c.category)?.label ?? c.title;
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${title}. ${plansLabel(c.planCount)}. Opens the collection.`} activeOpacity={0.88} onPress={onPress}
      style={[s.cardOuter, compact && s.cardOuterCompact]}>
      <CardBackdrop c={c} iconSize={compact ? 22 : 30} style={[s.card, compact && s.cardCompact]}>
        <View style={s.cardText}>
          <Text style={[s.cardTitle, compact && s.cardTitleCompact]} numberOfLines={3}>{title}</Text>
          <Text style={s.cardCount}>{plansLabel(c.planCount)}</Text>
        </View>
        <View style={[s.arrow, compact && s.arrowCompact]}><Ionicons name="arrow-forward" size={compact ? 14 : 16} color="#fff" /></View>
      </CardBackdrop>
    </TouchableOpacity>
  );
}

const TAGLINES: Record<string, string> = { kingdom_influence: "Make a difference for Christ in every area of life" };

/** The wide, gold-bordered card for a collection with sub-categories (Kingdom Influence). */
export function FeaturedCollectionCard({ c, onPress }: { c: CollectionInfo; onPress: () => void }) {
  const title = getPlanCategoryMeta(c.category)?.label ?? c.title;
  const tagline = TAGLINES[c.category ?? ""] ?? c.description ?? "";
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${title}. ${tagline}. ${plansLabel(c.planCount)}. Opens the collection.`} activeOpacity={0.9} onPress={onPress} style={s.featuredOuter}>
      <CardBackdrop c={c} iconSize={40} style={s.featured}>
        <View style={s.featuredText}>
          <Text style={s.featuredTitle} numberOfLines={2}>{title}</Text>
          {tagline ? <Text style={s.featuredTagline} numberOfLines={3}>{tagline}</Text> : null}
          <View style={s.pill}>
            <Ionicons name="book-outline" size={14} color="#3B2F06" />
            <Text style={s.pillText}>{plansLabel(c.planCount)}</Text>
          </View>
        </View>
        <View style={s.featuredArrow}><Ionicons name="chevron-forward" size={18} color="#111" /></View>
      </CardBackdrop>
    </TouchableOpacity>
  );
}

/** A collection's sub-categories (Kingdom Influence → Religion, Family, …): six, then "View More". */
export function SubcategoryGrid({ parent, onOpen, headingStyle }: { parent: CollectionInfo; onOpen: (id: string) => void; headingStyle?: object }) {
  const [subs, setSubs] = useState<CollectionInfo[] | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`${getApiUrl()}/plans/categories/${parent.id}`).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live) setSubs(((d?.subcategories ?? []) as CollectionInfo[]).filter((x) => x.planCount > 0)); })
      .catch(() => { if (live) setSubs([]); });
    return () => { live = false; };
  }, [parent.id]);
  if (subs === null) return <ActivityIndicator color={GOLD} style={{ marginVertical: 12 }} />;
  if (!subs.length) return null;
  const title = getPlanCategoryMeta(parent.category)?.label ?? parent.title;
  const shown = all ? subs : subs.slice(0, 6);
  return (
    <View>
      <Text style={[s.subHeading, headingStyle]} accessibilityRole="header">{title} Categories</Text>
      <View style={s.grid}>
        {shown.map((x) => <CollectionCard key={x.id} compact c={{ ...x, colorTheme: x.colorTheme || parent.colorTheme }} onPress={() => onOpen(x.id)} />)}
      </View>
      {subs.length > 6 ? (
        <TouchableOpacity accessibilityRole="button" onPress={() => setAll((v) => !v)} style={s.more}>
          <Text style={s.moreText}>{all ? "Show Less" : "View More"}</Text>
          <Ionicons name={all ? "chevron-up" : "chevron-down"} size={16} color="#fff" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  cardOuter: { width: "48.5%", marginBottom: 12, borderRadius: 16, overflow: "hidden" },
  cardOuterCompact: { marginBottom: 10 },
  card: { height: 118, borderRadius: 16, overflow: "hidden", justifyContent: "flex-end" },
  cardCompact: { height: 96 },
  backdropIcon: { position: "absolute", left: 8, top: "50%", marginTop: -30, opacity: 0.9 },
  cardText: { position: "absolute", left: "38%", right: 8, top: 10, bottom: 32, justifyContent: "flex-start" },
  cardTitle: { color: "#fff", fontSize: 14, lineHeight: 17, fontFamily: "Inter_700Bold", textShadowColor: "rgba(0,0,0,0.45)", textShadowRadius: 4 },
  cardTitleCompact: { fontSize: 12.5, lineHeight: 15 },
  cardCount: { color: "rgba(255,255,255,0.92)", fontSize: 12.5, fontFamily: "Inter_500Medium", marginTop: 3 },
  arrow: { position: "absolute", right: 10, bottom: 10, width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  arrowCompact: { width: 24, height: 24, borderRadius: 12 },
  featuredOuter: { borderRadius: 18, borderWidth: 2, borderColor: GOLD, marginTop: 6, marginBottom: 16, overflow: "hidden",
    shadowColor: GOLD, shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  featured: { height: 160, borderRadius: 16, overflow: "hidden" },
  featuredText: { position: "absolute", left: "38%", right: 48, top: 12, bottom: 12, justifyContent: "center", gap: 6 },
  featuredTitle: { color: "#fff", fontSize: 21, lineHeight: 25, fontFamily: "Inter_700Bold", textShadowColor: "rgba(0,0,0,0.5)", textShadowRadius: 4 },
  featuredTagline: { color: "rgba(255,255,255,0.95)", fontSize: 13, lineHeight: 17, fontFamily: "Inter_500Medium" },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: GOLD, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, marginTop: 2 },
  pillText: { color: "#3B2F06", fontSize: 12.5, fontFamily: "Inter_700Bold" },
  featuredArrow: { position: "absolute", right: 12, top: "50%", marginTop: -15, width: 30, height: 30, borderRadius: 15, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  subHeading: { fontSize: 16, fontFamily: "Inter_700Bold", marginBottom: 10 },
  more: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, alignSelf: "center", backgroundColor: "#1F2937", borderRadius: 20, paddingHorizontal: 22, paddingVertical: 10, marginTop: 4, marginBottom: 8 },
  moreText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
