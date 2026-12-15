import React from "react";
import { View, Text, Image, Linking, TouchableOpacity, StyleSheet, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMissionStyles } from "@/components/missions/ui";
import { withAlpha } from "@/lib/colorUtils";
import { MISSION_CATEGORIES } from "@/lib/missionCategories";
import { SOCIAL_NETWORKS, spotlightKindIcon, spotlightKindLabel, spotlightStatusLine, type Spotlight } from "@/lib/missionSpotlightsApi";

// The Spotlight's own information: cover, picture, name, type, who manages it, verification, about, vision, focus,
// places, links, public contact and — for P2P-curated profiles — a clear attribution that it is NOT an endorsement.
// Used on the profile page and as the live preview before publishing (same component → the preview is exact).

export type SpotlightLike = Pick<Spotlight, "name" | "kind" | "description" | "focus" | "countryCode" | "region" | "website" | "verified" | "verification"
  | "logoUrl" | "coverUrl" | "biography" | "vision" | "yearEstablished" | "socialLinks" | "areas" | "attribution" | "contact" | "curated">;

export default function SpotlightHeader({ s: sp, compact = false }: { s: SpotlightLike; compact?: boolean }) {
  const { colors, s } = useMissionStyles();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const st = styles(colors);
  const open = (u: string) => { void Linking.openURL(u).catch(() => {}); };
  const place = [sp.region, sp.countryCode].filter(Boolean).join(", ");
  const isPerson = sp.kind === "individual";
  const links = Object.entries(sp.socialLinks ?? {}).filter(([, u]) => !!u);

  return (
    <View>
      <View style={[st.cover, { height: compact ? 110 : wide ? 220 : 150 }]}>
        {sp.coverUrl ? <Image source={{ uri: sp.coverUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(colors.accentGreen, 0.14), alignItems: "center", justifyContent: "center" }]}>
            <Ionicons name="earth-outline" size={42} color={withAlpha(colors.accentGreen, 0.5)} />
          </View>
        )}
      </View>
      <View style={{ flexDirection: "row", gap: 14, alignItems: "flex-end", marginTop: -38, paddingHorizontal: 4 }}>
        {sp.logoUrl ? <Image source={{ uri: sp.logoUrl }} style={[st.avatar, { borderColor: colors.lightCream }]} accessibilityLabel={`${sp.name} picture`} /> : (
          <View style={[st.avatar, { borderColor: colors.lightCream, backgroundColor: colors.cardBeige, alignItems: "center", justifyContent: "center" }]}>
            <Ionicons name={spotlightKindIcon(sp.kind) as any} size={32} color={colors.accentGreen} />
          </View>
        )}
        <View style={{ flex: 1, paddingBottom: 4 }}>
          <Text style={s.badge}>{spotlightKindLabel(sp.kind)}</Text>
        </View>
      </View>
      <View style={{ marginTop: 10, gap: 4 }}>
        <Text style={s.title} accessibilityRole="header">
          {sp.name || "Spotlight name"}{sp.verified ? " " : ""}
          {sp.verified ? <Ionicons name="checkmark-circle" size={19} color={colors.accentGreen} accessibilityLabel="Verified by P2P" /> : null}
        </Text>
        <Text style={s.muted}>{spotlightStatusLine(sp)}</Text>
        {place || sp.yearEstablished ? <Text style={s.muted}>{[place, !isPerson && sp.yearEstablished ? `Established ${sp.yearEstablished}` : null].filter(Boolean).join(" · ")}</Text> : null}
      </View>

      {sp.description ? <Text style={[s.text, { marginTop: 12 }]}>{sp.description}</Text> : null}

      {sp.curated ? (
        <View style={[st.note, { borderColor: colors.borderBeige, backgroundColor: colors.card }]} accessibilityRole="text">
          <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
          <Text style={[s.help, { flex: 1 }]}>
            P2P Global put this profile together to showcase {isPerson ? "this person's" : "this"} mission work. It doesn't mean they endorse P2P Global or are part of it.
            {sp.attribution ? ` Source: ${sp.attribution}` : ""}
          </Text>
        </View>
      ) : null}

      {!compact && (sp.biography || sp.vision || sp.focus?.length || sp.areas?.length || links.length || sp.website || sp.contact) ? (
        <View style={{ marginTop: 14, gap: 14, flexDirection: wide ? "row" : "column", alignItems: "flex-start" }}>
          <View style={{ flex: wide ? 3 : undefined, gap: 14, width: wide ? undefined : "100%" }}>
            {sp.biography ? <Block title={isPerson ? "Biography" : "Background"}><Text style={s.text}>{sp.biography}</Text></Block> : null}
            {sp.vision ? <Block title="Mission vision"><Text style={s.text}>{sp.vision}</Text></Block> : null}
          </View>
          <View style={{ flex: wide ? 2 : undefined, gap: 14, width: wide ? undefined : "100%" }}>
            {sp.focus?.length ? (
              <Block title="Mission focus">
                <View style={s.chips}>{sp.focus.map((f) => <View key={f} style={s.chip}><Text style={s.chipText}>{MISSION_CATEGORIES.find((c) => c.key === f)?.label ?? f}</Text></View>)}</View>
              </Block>
            ) : null}
            {sp.areas?.length ? <Block title="Where they serve"><Text style={s.text}>{sp.areas.join(" · ")}</Text></Block> : null}
            {sp.website || links.length ? (
              <Block title="Links">
                {sp.website ? <LinkRow icon="globe-outline" label={sp.website.replace(/^https?:\/\//, "").replace(/\/$/, "")} onPress={() => open(sp.website!)} /> : null}
                {links.map(([k, u]) => <LinkRow key={k} icon={k === "youtube" ? "logo-youtube" : k === "instagram" ? "logo-instagram" : k === "facebook" ? "logo-facebook" : k === "linkedin" ? "logo-linkedin" : k === "tiktok" ? "logo-tiktok" : k === "x" ? "logo-twitter" : "link-outline"} label={SOCIAL_NETWORKS.find((n) => n.key === k)?.label ?? k} onPress={() => open(u)} />)}
              </Block>
            ) : null}
            {sp.contact && (sp.contact.email || sp.contact.phone) ? (
              <Block title={sp.contact.public ? "Contact" : "Contact (only managers see this)"}>
                {sp.contact.email ? <LinkRow icon="mail-outline" label={sp.contact.email} onPress={() => open(`mailto:${sp.contact!.email}`)} /> : null}
                {sp.contact.phone ? <LinkRow icon="call-outline" label={sp.contact.phone} onPress={() => open(`tel:${sp.contact!.phone!.replace(/\s/g, "")}`)} /> : null}
              </Block>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );

  function Block({ title, children }: { title: string; children: React.ReactNode }) {
    return <View style={[s.card, { width: "100%" }]}><Text style={s.label}>{title}</Text>{children}</View>;
  }
  function LinkRow({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
    return (
      <TouchableOpacity onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 }} accessibilityRole="link" accessibilityLabel={label}>
        <Ionicons name={icon as any} size={17} color={colors.accentGreen} />
        <Text style={[s.text, { color: colors.accentText ?? colors.accentGreen, flex: 1 }]} numberOfLines={1}>{label}</Text>
      </TouchableOpacity>
    );
  }
}

const styles = (c: any) => StyleSheet.create({
  cover: { borderRadius: 16, overflow: "hidden", backgroundColor: c.cardBeige },
  avatar: { width: 84, height: 84, borderRadius: 42, borderWidth: 3 },
  note: { flexDirection: "row", gap: 8, alignItems: "flex-start", marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1 },
});
