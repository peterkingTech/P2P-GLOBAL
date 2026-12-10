// Shared reflections — what members CHOSE to share with this group (owner 2026-12-09). Leaders see reflections shared
// with "the leaders" and with the group; members see only those shared with the group. Never the reader's own, and
// never a reflection that wasn't shared. Read-only: nothing here is evaluated.
import React, { useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton, IconButton } from "@/components/ui";
import { Avatar } from "@/components/Avatar";
import { withScreenBoundary } from "@/components/ScreenErrorBoundary";
import * as Linking from "expo-linking";
import { sharedReflections, type SharedReflection, type ShareGroupType } from "@/lib/reflectionSharingApi";

const TYPES: ShareGroupType[] = ["family", "church", "circle", "private_group"];

function SharedReflectionsScreen() {
  const p = useLocalSearchParams<{ type: string; id: string; name?: string }>();
  const type = (TYPES.includes(p.type as ShareGroupType) ? p.type : "private_group") as ShareGroupType;
  const id = String(p.id ?? "");
  const router = useRouter();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [d, setD] = useState<Awaited<ReturnType<typeof sharedReflections>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { sharedReflections(type, id).then((r) => { setD(r); setError(null); }, (e) => setError(e?.message ?? "")); }, [type, id]);
  useFocusEffect(load);

  const open = (r: SharedReflection) => {
    if (r.source.kind === "kingdom_story" && r.source.storyId) router.push({ pathname: "/kingdom-stories/[id]", params: { id: r.source.storyId } } as never);
    else if (r.source.kind === "plan_session" && r.source.planId && r.source.sessionId) router.push({ pathname: "/study-plan/session", params: { id: r.source.planId, session: r.source.sessionId } } as never);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: insets.bottom + 40 }}>
      <View style={s.header}>
        <IconButton icon="chevron-back" accessibilityLabel={t("common.back", { defaultValue: "Back" })} onPress={() => router.back()} color={c.textDark} />
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>{t("sharedRefl.title", { defaultValue: "Shared reflections" })}</Text>
          {d?.groupName || p.name ? <Text style={s.small} numberOfLines={1}>{d?.groupName ?? String(p.name)}</Text> : null}
        </View>
      </View>
      <View style={s.body}>
        <View style={s.note}>
          <Ionicons name="lock-closed-outline" size={16} color={c.primaryGreen} />
          <Text style={[s.small, { flex: 1 }]}>{d?.isLeader
            ? t("sharedRefl.leaderNote", { defaultValue: "Reflections members chose to share with this group or its leaders. Everything else stays private to the writer." })
            : t("sharedRefl.memberNote", { defaultValue: "Reflections members chose to share with this group. Everything else stays private to the writer." })}</Text>
        </View>
        {error ? <><Text style={s.error}>{error || t("sharedRefl.error", { defaultValue: "We couldn't load the shared reflections." })}</Text><AppButton size="sm" variant="secondary" label={t("common.retry", { defaultValue: "Try again" })} onPress={load} /></>
          : !d ? <ActivityIndicator color={c.primaryGreen} style={{ marginTop: 24 }} />
          : !d.available ? <Text style={s.small}>{t("sharedRefl.notYet", { defaultValue: "Sharing reflections is being prepared." })}</Text>
          : !d.reflections.length ? <Text style={s.small}>{t("sharedRefl.none", { defaultValue: "Nobody has shared a reflection with this group yet." })}</Text>
          : d.reflections.map((r) => (
            <View key={r.id} style={s.card}>
              <View style={s.top}>
                <Avatar photoUrl={r.author.photoUrl} name={r.author.name} size={34} />
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{r.author.name}</Text>
                  <Text style={s.small}>{new Date(r.writtenAt).toLocaleDateString()}{r.audience === "leaders" ? ` · ${t("sharedRefl.toLeaders", { defaultValue: "shared with leaders" })}` : ""}</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => open(r)} accessibilityRole="link" style={s.source}>
                <Ionicons name={r.source.kind === "kingdom_story" ? "book-outline" : "calendar-outline"} size={14} color={c.primaryGreen} />
                <Text style={s.sourceText} numberOfLines={2}>{r.source.title}{r.source.detail ? ` · ${r.source.detail}` : ""}</Text>
              </TouchableOpacity>
              {r.question ? <Text style={s.question}>{r.question}</Text> : null}
              {r.text ? <Text style={s.text}>{r.text}</Text> : null}
              {/* A recorded reflection: the server gives a link valid for an hour, only to people it was shared with. */}
              {r.mediaUrl ? <AppButton size="sm" variant="secondary" icon={r.type === "video" ? "videocam-outline" : "play-outline"}
                label={r.type === "video" ? t("sharedRefl.watch", { defaultValue: "Watch the reflection" }) : t("sharedRefl.listen", { defaultValue: "Listen to the reflection" })}
                onPress={() => void Linking.openURL(r.mediaUrl!)} /> : null}
            </View>
          ))}
      </View>
    </ScrollView>
  );
}
export default withScreenBoundary(SharedReflectionsScreen, "shared-reflections");

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingBottom: 4, width: "100%", maxWidth: 820, alignSelf: "center" },
    headerTitle: { fontSize: 20, color: c.textDark, fontFamily: "Inter_700Bold" },
    body: { padding: 16, gap: 12, width: "100%", maxWidth: 820, alignSelf: "center" },
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
    error: { fontSize: 13, color: c.amber, fontFamily: "Inter_600SemiBold" },
    note: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: `${c.primaryGreen}10` },
    card: { padding: 14, gap: 8, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    top: { flexDirection: "row", alignItems: "center", gap: 10 },
    name: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    source: { flexDirection: "row", alignItems: "center", gap: 6 },
    sourceText: { flex: 1, fontSize: 13, color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
    question: { fontSize: 13.5, color: c.textMid, fontFamily: "Inter_600SemiBold", fontStyle: "italic" },
    text: { fontSize: 14.5, color: c.textDark, fontFamily: "Inter_400Regular", lineHeight: 21 },
  });
}
