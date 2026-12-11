import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, useWindowDimensions } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, AppearanceMode, IllustrationLevel } from "@/contexts/ThemeContext";
import { AppColors } from "@/constants/themes";
import { AppStyle, AppStyleCategory, APP_STYLES, getStylesByCategory, isCatalogStyle, resolveAppStyleColors } from "@/constants/appStyles";
import ThemeMiniPreview from "@/components/ThemeMiniPreview";
import StylePreviewModal from "@/components/StylePreviewModal";
import { FilterChip, IconButton, SegmentedControl } from "@/components/ui";

// Appearance — one screen for everything about how the app looks. THEMES (owner brief 2026-12-10): the 15 themes as
// miniature screens; tap one to preview it, then Apply Theme. Someone still on an earlier App Style keeps it (never
// overwritten) — those styles stay under "Earlier styles", with Light / Dark / System for the ones that have both.
// Everything saves through ThemeContext exactly as before (this device + the person's profile, for other devices).

const MODES: { value: AppearanceMode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: "light", label: "Light", icon: "sunny" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "phone-portrait" },
];

const CATEGORY_META: { id: Exclude<AppStyleCategory, "theme">; label: string }[] = [
  { id: "original", label: "Original" },
  { id: "fruits", label: "Fruits" },
  { id: "nature", label: "Nature" },
  { id: "p2p_global", label: "P2P Global" },
  { id: "seasonal", label: "Seasonal" },
];

const LEVELS: { id: IllustrationLevel; label: string; description: string }[] = [
  { id: "minimal", label: "Minimal", description: "Color palette only — no decorative artwork." },
  { id: "balanced", label: "Balanced", description: "Subtle decorative touches in a few places, like empty states and welcome screens. Recommended." },
  { id: "expressive", label: "Expressive", description: "More visual personality, while core screens stay fully readable." },
];

// Light / Dark under each of the 15 themes (owner 2026-12-11): a Sun and a Moon, the selected one clearly filled.
// Tapping one applies that theme in that appearance straight away (and it is saved like any theme choice).
function AppearancePills({ theme, selected, onPick, colors }: {
  theme: AppStyle; selected: "light" | "dark" | null; onPick: (a: "light" | "dark") => void; colors: AppColors;
}) {
  const styles = makeStyles(colors);
  return (
    <View style={styles.pills} accessibilityRole="radiogroup" accessibilityLabel={`${theme.name} appearance`}>
      {([["light", "sunny", "Light"], ["dark", "moon", "Dark"]] as const).map(([value, icon, label]) => {
        const on = selected === value;
        return (
          <TouchableOpacity key={value} style={[styles.pill, on && styles.pillOn]} onPress={() => onPick(value)} activeOpacity={0.85}
            accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${theme.name}, ${label}`}
            accessibilityHint={on ? "Selected" : `Apply ${theme.name} in ${label.toLowerCase()} appearance`} hitSlop={4}>
            <Ionicons name={(on ? icon : `${icon}-outline`) as any} size={15} color={on ? colors.buttonPrimaryText! : colors.textMid} />
            <Text style={[styles.pillText, on && styles.pillTextOn]}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// Every style — the 15 themes and the earlier App Styles — is shown the same way (owner 2026-12-10): a miniature
// screen in that style's colours, its name, a short description, tap to preview, then Apply.
function ThemeCard({ appStyle, isActive, onPress, colors, previewMode, isFavorite, onToggleFavorite, footer }: {
  appStyle: AppStyle; isActive: boolean; onPress: () => void; colors: AppColors; previewMode?: "light" | "dark";
  isFavorite?: boolean; onToggleFavorite?: () => void; footer?: React.ReactNode;
}) {
  const styles = makeStyles(colors);
  const preview = resolveAppStyleColors(appStyle, previewMode ?? (isCatalogStyle(appStyle) ? appStyle.definition.native : "dark"));
  const kind = isCatalogStyle(appStyle) ? "theme" : "style";
  // The favourite star is a sibling of the card button, never inside it (a button can't contain a button).
  return (
    <View>
    <TouchableOpacity style={[styles.themeCard, isActive && styles.themeCardActive]} onPress={onPress} activeOpacity={0.88}
      accessibilityRole="button" accessibilityState={{ selected: isActive }}
      accessibilityLabel={`${appStyle.name} ${kind}. ${appStyle.description}${isActive ? " Currently active." : ""} Tap to preview.`}>
      <ThemeMiniPreview c={preview} />
      <View style={styles.themeNameRow}>
        <Text style={styles.themeName} numberOfLines={1}>{appStyle.name}</Text>
        {isActive ? <Ionicons name="checkmark-circle" size={18} color={colors.accentText} accessibilityElementsHidden /> : null}
        {onToggleFavorite ? <View style={{ width: 32 }} /> : null}
      </View>
      <Text style={styles.themeDesc} numberOfLines={2}>{isActive ? "Active" : appStyle.description}</Text>
    </TouchableOpacity>
    {footer}
    {onToggleFavorite ? (
      <View style={styles.favStar}>
        <IconButton icon={isFavorite ? "star" : "star-outline"} onPress={onToggleFavorite} size="sm"
          color={isFavorite ? colors.warning! : colors.textMuted}
          accessibilityLabel={isFavorite ? `Remove ${appStyle.name} from favorites` : `Add ${appStyle.name} to favorites`} />
      </View>
    ) : null}
    </View>
  );
}

export default function AppearanceScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors, style, styleId, mode, setMode, resolvedMode, setStyle, favorites, toggleFavorite, illustrationLevel, setIllustrationLevel, themeAppearance, setThemeAppearance } = useTheme();
  const styles = makeStyles(colors);
  const [categoryFilter, setCategoryFilter] = useState<AppStyleCategory | "all">("all");
  const [previewing, setPreviewing] = useState<AppStyle | null>(null);
  const { width } = useWindowDimensions();
  const themeColumns = width >= 900 ? 4 : width >= 600 ? 3 : 2;
  const themes = useMemo(() => APP_STYLES.filter(isCatalogStyle), []);
  const onEarlierStyle = !isCatalogStyle(style);
  const [showEarlier, setShowEarlier] = useState(onEarlierStyle);

  const modeLocked = style.isExisting || isCatalogStyle(style);
  const favoriteStyles = useMemo(() => APP_STYLES.filter((s) => favorites.includes(s.id)), [favorites]);
  const visibleCategories = categoryFilter === "all" ? CATEGORY_META : CATEGORY_META.filter((c) => c.id === categoryFilter);

  function renderSection(label: string, items: AppStyle[]) {
    if (items.length === 0) return null;
    return (
      <View key={label} style={styles.styleSection}>
        <Text style={styles.subLabel}>{label}</Text>
        <View style={styles.grid}>
          {items.map((s) => (
            <View key={s.id} style={[styles.gridItem, { width: `${100 / themeColumns}%` as any }]}>
              <ThemeCard appStyle={s} isActive={s.id === styleId} onPress={() => setPreviewing(s)} colors={colors}
                previewMode={resolvedMode} isFavorite={favorites.includes(s.id)} onToggleFavorite={() => toggleFavorite(s.id)} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + (Platform.OS === "web" ? 67 : 0) }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <IconButton icon="arrow-back" onPress={() => router.back()} accessibilityLabel="Back" color={colors.textDark} />
        <Text style={styles.headerTitle} accessibilityRole="header">Appearance</Text>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        {/* 1. Themes — tap one to preview it, then Apply Theme */}
        <Text style={styles.sectionLabel} accessibilityRole="header">THEMES</Text>
        <Text style={styles.hint}>Now using {style.name}{isCatalogStyle(style) ? ` · ${themeAppearance === "system" ? "Automatic" : resolvedMode === "dark" ? "Dark" : "Light"}` : ""}. Tap a theme to preview it, or pick ☀ Light or ☾ Dark under any theme to use it straight away.</Text>
        {onEarlierStyle ? (
          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={18} color={colors.accentText} />
            <Text style={styles.noticeText}>You're using an earlier style, {style.name}. It stays exactly as it is until you choose one of these themes.</Text>
          </View>
        ) : null}
        <View style={styles.grid}>
          {themes.map((t) => {
            const active = t.id === styleId;
            const shown: "light" | "dark" | null = active && themeAppearance !== "system" ? resolvedMode : null;
            return (
              <View key={t.id} style={[styles.gridItem, { width: `${100 / themeColumns}%` as any }]}>
                <ThemeCard appStyle={t} isActive={active} onPress={() => setPreviewing(t)} colors={colors}
                  previewMode={active ? resolvedMode : undefined}
                  footer={<AppearancePills theme={t} selected={shown} onPick={(a) => setThemeAppearance(t.id, a)} colors={colors} />} />
              </View>
            );
          })}
        </View>
        {/* Automatic: the current theme follows the phone's light / dark setting (kept from the earlier System option). */}
        {isCatalogStyle(style) ? (
          <TouchableOpacity style={[styles.row, { marginTop: 6 }, themeAppearance === "system" && styles.rowActive]} activeOpacity={0.85}
            onPress={() => setThemeAppearance(style.id, themeAppearance === "system" ? resolvedMode : "system")}
            accessibilityRole="switch" accessibilityState={{ checked: themeAppearance === "system" }}
            accessibilityLabel={`Automatic light or dark. ${style.name} follows your phone's appearance setting.`}>
            <Ionicons name="phone-portrait-outline" size={20} color={colors.textMid} />
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Automatic</Text>
              <Text style={styles.rowDesc}>{style.name} switches between Light and Dark with your phone. Picking ☀ or ☾ turns this off.</Text>
            </View>
            <Ionicons name={themeAppearance === "system" ? "checkmark-circle" : "ellipse-outline"} size={22} color={themeAppearance === "system" ? colors.accentText! : colors.textMuted} />
          </TouchableOpacity>
        ) : null}

        {/* 2. Earlier styles — kept for everyone who chose one; collapsed by default */}
        <TouchableOpacity style={[styles.row, { marginTop: 18 }]} onPress={() => setShowEarlier((v) => !v)} activeOpacity={0.85}
          accessibilityRole="button" accessibilityState={{ expanded: showEarlier }} accessibilityLabel="Earlier styles">
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Earlier styles</Text>
            <Text style={styles.rowDesc}>The previous App Styles (Original, Fruits, Nature, P2P Global, Seasonal).</Text>
          </View>
          <Ionicons name={showEarlier ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />
        </TouchableOpacity>
        {showEarlier ? (
          <>
            {!modeLocked ? (
              <>
                <Text style={[styles.sectionLabel, { marginTop: 8 }]} accessibilityRole="header">LIGHT OR DARK</Text>
                <SegmentedControl options={MODES} value={mode} onChange={setMode} accessibilityLabel="Light or dark for this style" />
              </>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipRow, { marginTop: 12 }]} style={{ flexGrow: 0 }}>
              <FilterChip label="All" selection="single" selected={categoryFilter === "all"} onPress={() => setCategoryFilter("all")} />
              {CATEGORY_META.map((c) => (
                <FilterChip key={c.id} label={c.label} selection="single" selected={categoryFilter === c.id} onPress={() => setCategoryFilter(c.id)} />
              ))}
            </ScrollView>
            {categoryFilter === "all" && renderSection("Favorites", favoriteStyles.filter((f) => !isCatalogStyle(f)))}
            {visibleCategories.map((c) => renderSection(c.label, getStylesByCategory(c.id)))}
          </>
        ) : null}

        {/* 3. Decoration level (was "Style Details") */}
        <Text style={[styles.sectionLabel, { marginTop: 28 }]} accessibilityRole="header">DECORATION</Text>
        <Text style={styles.hint}>How much decorative personality your App Style shows.</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Decoration level">
          {LEVELS.map((lvl) => {
            const active = illustrationLevel === lvl.id;
            return (
              <TouchableOpacity key={lvl.id} style={[styles.row, active && styles.rowActive]} onPress={() => setIllustrationLevel(lvl.id)} activeOpacity={0.85}
                accessibilityRole="radio" accessibilityState={{ checked: active }} accessibilityLabel={`${lvl.label}. ${lvl.description}`}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, active && { color: colors.primaryText! }]}>{lvl.label}</Text>
                  <Text style={styles.rowDesc}>{lvl.description}</Text>
                </View>
                <Ionicons name={active ? "radio-button-on" : "radio-button-off"} size={22} color={active ? colors.primaryGreen : colors.textMuted} />
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      <StylePreviewModal
        style={previewing}
        visible={!!previewing}
        isActive={!!previewing && previewing.id === styleId}
        onCancel={() => setPreviewing(null)}
        onApply={() => {
          if (previewing) setStyle(previewing.id);
          setPreviewing(null);
        }}
      />
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.lightCream },
    header: {
      flexDirection: "row", alignItems: "center", gap: 8,
      paddingHorizontal: 8, paddingVertical: 6,
      borderBottomWidth: 1, borderBottomColor: c.borderBeige,
    },
    headerTitle: { fontSize: 18, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    content: { paddingHorizontal: 20, paddingTop: 20 },
    sectionLabel: { fontSize: 12, fontWeight: "700", color: c.textMuted, fontFamily: "Inter_700Bold", letterSpacing: 0.5, marginBottom: 10 },
    subLabel: { fontSize: 13, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", marginBottom: 10 },
    hint: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17, marginBottom: 10 },
    chipRow: { gap: 8, paddingBottom: 6 },
    styleSection: { marginTop: 16 },
    grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -5 },
    gridItem: { width: "50%", paddingHorizontal: 5, marginBottom: 10 },
    themeCard: { backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, padding: 8, gap: 6 },
    themeCardActive: { borderColor: c.accentText!, borderWidth: 2 },
    themeNameRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, paddingHorizontal: 2 },
    themeName: { flex: 1, fontSize: 14, color: c.textDark, fontFamily: "Inter_700Bold" },
    favStar: { position: "absolute", right: 4, bottom: 34 },
    pills: { flexDirection: "row", gap: 6, marginTop: 6 },
    pill: { flex: 1, minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    pillOn: { backgroundColor: c.buttonPrimaryBackground!, borderColor: c.buttonPrimaryBackground! },
    pillText: { fontSize: 12.5, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    pillTextOn: { color: c.buttonPrimaryText!, fontFamily: "Inter_700Bold" },
    themeDesc: { fontSize: 11.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 15, paddingHorizontal: 2, minHeight: 30 },
    notice: { flexDirection: "row", gap: 8, alignItems: "flex-start", padding: 12, borderRadius: 12, backgroundColor: c.accentSurface, marginBottom: 12 },
    noticeText: { flex: 1, fontSize: 13, color: c.textDark, fontFamily: "Inter_400Regular", lineHeight: 18 },
    row: {
      flexDirection: "row", alignItems: "center", gap: 12,
      backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.borderBeige,
      padding: 16, marginBottom: 10,
    },
    rowActive: { borderColor: c.primaryGreen },
    rowTitle: { fontSize: 15, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", marginBottom: 3 },
    rowDesc: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
  });
}
