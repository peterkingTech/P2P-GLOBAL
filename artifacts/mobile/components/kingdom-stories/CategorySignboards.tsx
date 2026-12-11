import React, { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, FlatList, Platform, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { type as TT } from "@/lib/togetherTheme";
import { ART_TEXT, useStoryStyles, type StoryPalette } from "@/lib/storyTheme";
import { categoryCountLabels, type CatalogueCategory } from "@/lib/kingdomStoriesApi";
import { CoverArt } from "./DiscoverRow";

// Kingdom Stories categories as collection signboards (owner 2026-12-11: "each category like its own visual signboard",
// streaming-library inspired, P2P's own look). Every category keeps its name, order and stories; nothing is renamed.
//   • Artwork: the cover of the category's first published story (existing artwork — none is generated or replaced).
//     A category with no published story yet shows a calm panel in the theme's colour with its icon.
//   • Text sits on a dark scrim over the picture, so it reads in Light and Dark themes alike; the art itself is untouched.
//   • Phones: one featured signboard, then the others in a sideways row. Tablets and wide screens: a grid that uses the width.

export interface SignboardCategory extends CatalogueCategory { art: string | null }

function Signboard({ cat, width, height, featured, fullBleed, onPress }: { cat: SignboardCategory; width: number | string; height: number; featured?: boolean; fullBleed?: boolean; onPress: () => void }) {
  const { T, s } = useStoryStyles(makeStyles);
  const counts = categoryCountLabels(cat);
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.9} style={[s.board, fullBleed && s.boardFull, { width: width as any, height }]}
      accessibilityRole="button" accessibilityLabel={`${cat.title}. ${counts.published}${counts.planned ? `, ${counts.planned}` : ""}. ${cat.description ?? ""} Explore this category`}>
      {cat.art ? <CoverArt fit="cover" path={cat.art} /> : (
        <LinearGradient colors={[T.growthSoft, T.surfaceRaised]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, s.center]}>
          <Ionicons name={(cat.icon ?? "book-outline") as any} size={featured ? 44 : 32} color={T.growth} style={{ marginBottom: height * 0.25 }} />
        </LinearGradient>
      )}
      <LinearGradient colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.55)", "rgba(0,0,0,0.88)"]} locations={[0.3, 0.62, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <View style={[s.boardText, featured && { padding: 18, paddingBottom: 22 }, fullBleed && s.boardTextFull]}>
        {featured ? <Text style={s.kicker}>Featured collection</Text> : null}
        <Text style={[s.title, featured && s.titleFeatured]} numberOfLines={2}>{cat.title}</Text>
        {cat.description ? <Text style={s.desc} numberOfLines={featured ? 2 : 1}>{cat.description}</Text> : null}
        <View style={s.metaRow}>
          <Text style={s.meta}>{cat.publishedStories ? counts.published : counts.planned ? `Coming soon · ${counts.planned}` : counts.published}</Text>
          <View style={s.explore}>
            <Text style={s.exploreText}>Explore</Text>
            <Ionicons name="chevron-forward" size={13} color="#111" />
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export function CategorySignboards({ categories, onOpen, featuredId }: { categories: SignboardCategory[]; onOpen: (c: SignboardCategory) => void; featuredId?: string | null }) {
  const { s } = useStoryStyles(makeStyles);
  const { width: windowWidth } = useWindowDimensions();
  // The space this section really gets (a browser's scrollbar makes it narrower than the window — sizing from the
  // window made the last card of each row wrap and left a gap on the right; owner 2026-12-11 photo).
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? windowWidth;
  if (!categories.length) return null;
  // Full screen (owner 2026-12-11 "make the collection area full screen to match other features"): the featured
  // collection runs edge to edge like the hero at the top of the page, and the other collections use the whole width
  // (no 1280 px cap).
  const pad = 16, gap = 12;
  const inner = width - pad * 2;
  // Featured: the reader's journey category if given, else the first with artwork, else the first.
  const featured = categories.find((c) => c.id === featuredId) ?? categories.find((c) => c.art) ?? categories[0];
  const rest = categories.filter((c) => c.id !== featured.id);
  const columns = width >= 1100 ? 3 : width >= 700 ? 2 : 1;
  const featuredH = Math.round(Math.min(width / (columns > 1 ? 2.6 : 1.15), columns > 1 ? 560 : 460));
  return (
    <View style={s.wrap} onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); if (w > 0 && w !== measured) setMeasured(w); }}>
      <View style={s.head}>
        <Text style={s.sectionTitle} accessibilityRole="header">Story Collections</Text>
        <Text style={s.sectionSub}>Every category of Kingdom Stories</Text>
      </View>
      <Signboard cat={featured} width={width} height={featuredH} featured fullBleed onPress={() => onOpen(featured)} />
      {columns === 1 ? (
        <FlatList horizontal data={rest} keyExtractor={(c) => c.id} showsHorizontalScrollIndicator={Platform.OS === "web"}
          contentContainerStyle={{ paddingHorizontal: pad, gap, paddingTop: gap }} accessibilityLabel="More story collections"
          renderItem={({ item }) => { const w = Math.round(inner * 0.8); return <Signboard cat={item} width={w} height={Math.round(w / 1.55)} onPress={() => onOpen(item)} />; }} />
      ) : (
        <View style={{ paddingHorizontal: pad, gap, paddingTop: gap }}>
          {/* Full rows across the whole width; a shorter last row stretches its cards so no space is left empty. */}
          {Array.from({ length: Math.ceil(rest.length / columns) }, (_, r) => rest.slice(r * columns, r * columns + columns)).map((row, r) => {
            const rowH = Math.round((inner - gap * (columns - 1)) / columns / 1.7);
            const w = Math.floor((inner - gap * (row.length - 1)) / row.length);
            return (
              <View key={r} style={[s.grid, { gap }]}>
                {row.map((c) => <Signboard key={c.id} cat={c} width={w} height={rowH} onPress={() => onOpen(c)} />)}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function makeStyles(T: StoryPalette) {
  return StyleSheet.create({
    wrap: { marginTop: 28 },
    head: { paddingHorizontal: 16, marginBottom: 12, gap: 2 },
    sectionTitle: { color: T.textPrimary, ...TT.display },
    sectionSub: { color: T.textTertiary, ...TT.caption },
    board: { borderRadius: 16, overflow: "hidden", backgroundColor: T.sheet },
    boardFull: { borderRadius: 0 },
    // Edge-to-edge text keeps the page's 16 px margin on phones and a readable line length on wide screens.
    boardTextFull: { paddingHorizontal: 16, maxWidth: 760 },
    center: { alignItems: "center", justifyContent: "center" },
    boardText: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 14, gap: 4 },
    kicker: { color: "#FFD27A", ...TT.micro, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.8 },
    title: { color: ART_TEXT.text, fontSize: 18, lineHeight: 23, fontFamily: "Inter_700Bold" },
    titleFeatured: { fontSize: 26, lineHeight: 31 },
    desc: { color: "rgba(255,255,255,0.86)", fontSize: 13.5, lineHeight: 19, fontFamily: "Inter_400Regular" },
    metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6, gap: 8 },
    meta: { color: "rgba(255,255,255,0.82)", fontSize: 12.5, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
    explore: { flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: "#FFFFFF", borderRadius: 14, paddingHorizontal: 11, paddingVertical: 5 },
    exploreText: { color: "#111111", fontSize: 12.5, fontFamily: "Inter_700Bold" },
    grid: { flexDirection: "row" },
  });
}
