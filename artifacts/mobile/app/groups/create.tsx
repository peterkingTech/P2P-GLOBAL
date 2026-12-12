import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton, IconButton } from "@/components/ui";
import PeoplePicker from "@/components/messages/PeoplePicker";
import { createCommunity, createGroup } from "@/lib/groupsApi";
import type { MailPerson } from "@/lib/mailApi";
import { EvaluationModePicker, type EvaluationMode } from "@/components/learning/EvaluationModePicker";
import { attachGroupPlan, startPlan, type GroupSchedule } from "@/lib/studyPlansApi";
import { newClientKey, todayIso } from "@/lib/studyPlansUi";
import { useAuth } from "@/contexts/AuthContext";
import LeadershipTitlePicker from "@/components/leadership/LeadershipTitlePicker";
import { DEFAULT_CREATOR_TITLE, saveCreatorTitle, type TitleChoice } from "@/lib/leadershipApi";
import TC from "@/constants/colors";

// New private group, a group inside a community (?communityId=…&communityName=…), or a new community
// (?kind=community). Always private: only the people added (or who accept an invitation) can see it.
// From a Learning Plan (?planId=…&planTitle=…&schedule=…&name=…&description=…, brief 2026-12-08 §4): the SAME screen
// and choices as any new group — name, description, members, posting, evaluation — with the plan carried along. The
// group is only created when the person confirms here; then the plan is attached and started together.
export default function CreateGroup() {
  const p = useLocalSearchParams<{ kind?: string; communityId?: string; communityName?: string; planId?: string; planTitle?: string; schedule?: string; name?: string; description?: string }>();
  const planId = p.planId ? String(p.planId) : null;
  const schedule = (() => { try { return p.schedule ? (JSON.parse(String(p.schedule)) as GroupSchedule) : null; } catch { return null; } })();
  const [evaluationMode, setEvaluationMode] = useState<EvaluationMode>("leader");
  const attachKey = React.useRef(newClientKey());
  const community = p.kind === "community";
  const { user } = useAuth();
  // The creator's leadership title (display only — creating it still makes them its owner / administrator).
  const [myTitle, setMyTitle] = useState<TitleChoice | null>(DEFAULT_CREATOR_TITLE[p.kind === "community" ? "community" : "private_group"]);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [name, setName] = useState(p.name ? String(p.name).slice(0, 80) : "");
  const [description, setDescription] = useState(p.description ? String(p.description).slice(0, 1000) : "");
  const [people, setPeople] = useState<MailPerson[]>([]);
  const [adminsOnly, setAdminsOnly] = useState(false);
  const [announcements, setAnnouncements] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true); setError(null);
    try {
      if (community) {
        const r = await createCommunity({ name: name.trim(), description: description.trim() || undefined, memberIds: people.map((x) => x.id), announcements });
        await saveCreatorTitle("community", r.id, user?.id, myTitle);
        router.replace(`/groups/community/${r.id}` as any);
      } else {
        const r = await createGroup({ name: name.trim(), description: description.trim() || undefined, memberIds: people.map((x) => x.id), communityId: p.communityId ? String(p.communityId) : null, posting: adminsOnly ? "admins" : "everyone", evaluationMode });
        // The title never decides who administers or evaluates — those stay with the role and the evaluation choice.
        await saveCreatorTitle("private_group", r.id, user?.id, myTitle);
        if (planId && schedule) {
          // Study Together from a Learning Plan: the group exists now — attach the plan and start it together.
          const a = await attachGroupPlan("private_group", r.id, { planId, schedule, clientKey: attachKey.current });
          await startPlan(planId, { mode: "together", sharedStudyId: a.studyId, ...schedule, startDate: schedule.startDate ?? todayIso() }).catch((e) => { if ((e as { status?: number }).status !== 409) throw e; });
          router.replace({ pathname: "/plans/group", params: { type: "private_group", id: r.id, invite: "1" } } as any);
          return;
        }
        router.replace(`/messages/${r.id}` as any);
      }
    } catch (e: any) { setError(e?.message ?? "That didn't work. Please try again."); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={[s.screen, { paddingTop: insets.top + 4 }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={s.header}>
        <IconButton icon="close" accessibilityLabel="Close" onPress={() => router.back()} color={c.textDark} />
        <Text style={s.title}>{community ? "New community" : p.communityName ? `New group in ${p.communityName}` : planId ? "New Study Together group" : "New group"}</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: insets.bottom + 110 }} keyboardShouldPersistTaps="handled">
        {planId ? (
          <View style={s.planBanner} accessibilityRole="summary">
            <Ionicons name="calendar-outline" size={18} color={c.primaryGreen} />
            <View style={{ flex: 1 }}>
              <Text style={s.planKicker}>Learning Plan for this group</Text>
              <Text style={s.planTitle} numberOfLines={2}>{p.planTitle ? String(p.planTitle) : "Your Learning Plan"}</Text>
              <Text style={s.hint}>It's attached when you create the group. Set the group up below, as with any group.</Text>
            </View>
          </View>
        ) : null}
        <View style={s.privacy}>
          <Ionicons name="lock-closed" size={16} color={c.primaryGreen} />
          <Text style={s.privacyText}>{community
            ? "Private. Only its members can see it. Belonging to the community doesn't give access to its groups — each group has its own members."
            : "Private. Only the people in it can see it, its members and its messages. It never appears in Discover or search."}</Text>
        </View>
        <View style={{ gap: 8 }}>
          <Text style={s.label}>Name</Text>
          <TextInput value={name} onChangeText={setName} placeholder={community ? "e.g. Grace Church Community" : "e.g. Youth Fellowship"} placeholderTextColor={c.textMuted} style={s.input} maxLength={80} accessibilityLabel="Name" />
        </View>
        <View style={{ gap: 8 }}>
          <Text style={s.label}>Description (optional)</Text>
          <TextInput value={description} onChangeText={setDescription} placeholder="What is it for?" placeholderTextColor={c.textMuted} style={[s.input, { minHeight: 80, textAlignVertical: "top" }]} multiline maxLength={1000} accessibilityLabel="Description" />
        </View>
        <LeadershipTitlePicker kind={community ? "community" : "private_group"} value={myTitle} onChange={setMyTitle} allowClear
          label="Your leadership title" help={community
            ? "How members will see you. You'll still be the community's owner, whatever title you choose. You can give other members titles later."
            : "How members will see you. You'll still be the group's administrator, whatever title you choose. You can give other members titles later."} />
        <View style={{ gap: 8 }}>
          <Text style={s.label}>{community ? "Members" : "Add members"}</Text>
          {p.communityId ? <Text style={s.hint}>Only members of {p.communityName ?? "the community"} can be added.</Text> : null}
          <PeoplePicker value={people} onChange={setPeople} max={100} />
        </View>
        {community ? (
          <TouchableOpacity style={s.option} onPress={() => setAnnouncements((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: announcements }}>
            <Ionicons name={announcements ? "checkbox" : "square-outline"} size={22} color={c.accentGreen} />
            <View style={{ flex: 1 }}><Text style={s.optionTitle}>Announcements group</Text><Text style={s.hint}>Every member reads it; only administrators post.</Text></View>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={s.option} onPress={() => setAdminsOnly((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: adminsOnly }}>
            <Ionicons name={adminsOnly ? "checkbox" : "square-outline"} size={22} color={c.accentGreen} />
            <View style={{ flex: 1 }}><Text style={s.optionTitle}>Only administrators can post</Text><Text style={s.hint}>Members can read. You can change this later.</Text></View>
          </TouchableOpacity>
        )}
        {!community ? (
          // Who evaluates participants — the same choice as Families, Churches and Circles; changeable later.
          <EvaluationModePicker mode={evaluationMode} canChange group="group" onChange={(m) => setEvaluationMode(m)} />
        ) : null}
        {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
        {/* Owner 2026-12-12: the P2P Community Policy is on from the moment a group is created. */}
        <Text style={s.policyNote}>
          The P2P Community Policy applies in every group from the start and can’t be switched off: no abuse, scams, money requests, advertising or selling.{" "}
          <Text style={s.policyLink} onPress={() => router.push("/community-policy" as any)} accessibilityRole="link">Read the policy</Text>
        </Text>
      </ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + 10 }]}>
        <AppButton label={community ? "Create community" : planId ? "Create group and start the plan" : "Create group"} onPress={create} loading={busy} disabled={!name.trim() || busy} />
      </View>
    </KeyboardAvoidingView>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingBottom: 6 },
    title: { flex: 1, fontSize: 18, color: c.textDark, fontFamily: "Inter_700Bold" },
    privacy: { flexDirection: "row", gap: 10, padding: 12, borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    privacyText: { flex: 1, fontSize: 13, color: c.textDark, fontFamily: "Inter_400Regular", lineHeight: 19 },
    label: { fontSize: 12, letterSpacing: 0.5, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase" },
    input: { minHeight: 46, fontSize: 15.5, color: c.textDark, fontFamily: "Inter_400Regular", borderWidth: 1, borderColor: c.borderBeige, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: c.card },
    hint: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 18 },
    option: { flexDirection: "row", gap: 12, alignItems: "flex-start", paddingVertical: 4 },
    optionTitle: { fontSize: 15, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    error: { fontSize: 13, color: TC.error!, fontFamily: "Inter_500Medium" },
    policyNote: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 18 },
    policyLink: { color: c.accentText ?? c.accentGreen, fontFamily: "Inter_600SemiBold", textDecorationLine: "underline" },
    planBanner: { flexDirection: "row", gap: 10, padding: 14, borderRadius: 14, backgroundColor: `${c.accentGreen}14`, borderLeftWidth: 3, borderLeftColor: c.amber },
    planKicker: { fontSize: 11, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4 },
    planTitle: { fontSize: 16, color: c.textDark, fontFamily: "Inter_700Bold", marginVertical: 2 },
    footer: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.borderBeige, backgroundColor: c.card },
  });
}
