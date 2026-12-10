// Leadership — ONE screen for every community kind (owner brief 2026-12-09 §6, §8, §10). Opened from a Family, Church,
// Circle, Group or Community: /leadership/<type>/<id>?name=…
//
// Everyone in the community sees who leads it and their titles. Managers (the existing owner-level role, or someone
// given "Assign titles and permissions") also see and change titles, extra permissions, custom titles and history.
// The API enforces every rule again (nobody can give themselves more, a title never changes ownership).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton, IconButton, Collapsible } from "@/components/ui";
import { Avatar } from "@/components/Avatar";
import { withScreenBoundary } from "@/components/ScreenErrorBoundary";
import LeadershipTitlePicker from "@/components/leadership/LeadershipTitlePicker";
import PermissionChecklist, { permissionSummary } from "@/components/leadership/PermissionChecklist";
import {
  assignTitle, createCustomTitle, getLeadership, leadershipHistory, removeAssignment, renameCustomTitle, retireCustomTitle, titleLibrary, updateAssignment,
  type Capability, type CommunityKind, type Leadership, type LeadershipEvent, type LeaderTitle, type TitleChoice, type TitleLibrary,
} from "@/lib/leadershipApi";

const KINDS: CommunityKind[] = ["family", "church", "circle", "private_group", "community"];
const KIND_LABEL: Record<CommunityKind, string> = { family: "Family", church: "Church", circle: "Circle", private_group: "Group", community: "Community" };
const toChoice = (x: LeaderTitle): TitleChoice => (x.titleKey ? { kind: "standard", key: x.titleKey, title: x.title } : { kind: "custom", title: x.title, customTitleId: x.customTitleId ?? undefined });

function LeadershipScreen() {
  const p = useLocalSearchParams<{ type: string; id: string; name?: string }>();
  const type = (KINDS.includes(p.type as CommunityKind) ? p.type : "private_group") as CommunityKind;
  const id = String(p.id ?? "");
  const router = useRouter();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [d, setD] = useState<Leadership | null>(null);
  const [lib, setLib] = useState<TitleLibrary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Editing one title assignment, or adding a new one (for a chosen member).
  const [edit, setEdit] = useState<{ assignmentId: string | null; userId: string; choice: TitleChoice | null; permissions: Capability[] } | null>(null);
  const [memberQuery, setMemberQuery] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [rename, setRename] = useState<{ id: string; title: string } | null>(null);
  const [history, setHistory] = useState<LeadershipEvent[] | null>(null);

  const load = useCallback(async () => {
    try { setD(await getLeadership(type, id)); setError(null); }
    catch (e) { setError((e as Error)?.message || t("leadership.loadError", { defaultValue: "This community's leadership isn't available." })); }
  }, [type, id, t]);
  useEffect(() => { void load(); titleLibrary().then(setLib, () => {}); }, [load]);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setNotice(null);
    try { await fn(); setNotice(done); setEdit(null); await load(); }
    catch (e) { setNotice((e as Error)?.message || t("leadership.failed", { defaultValue: "That didn't work. Please try again." })); }
    finally { setBusy(false); }
  };

  if (error && !d) return (
    <View style={[s.screen, s.center, { paddingTop: insets.top }]}>
      <Ionicons name="lock-closed-outline" size={40} color={c.borderBeige} />
      <Text style={s.muted}>{error}</Text>
      <AppButton label={t("common.back", { defaultValue: "Back" })} variant="secondary" onPress={() => router.back()} />
    </View>
  );
  if (!d) return <View style={[s.screen, s.center]}><ActivityIndicator color={c.accentGreen} accessibilityLabel="Loading" /></View>;

  const manage = d.canManage;
  const personOf = (uid: string) => d.people.find((x) => x.userId === uid);
  const memberOf = (uid: string) => d.members?.find((x) => x.userId === uid);
  const editing = edit ? { person: personOf(edit.userId), member: memberOf(edit.userId) } : null;
  const fullAccess = !!(editing?.person?.fullAccess ?? editing?.member?.fullAccess);
  const heldBy = (uid: string, except?: string | null) => (personOf(uid)?.titles ?? []).filter((x) => x.id !== except).map((x) => x.title);
  const save = () => {
    if (!edit?.choice) return;
    const perms = fullAccess ? [] : edit.permissions;
    if (edit.assignmentId) void act(() => updateAssignment(type, id, edit.assignmentId!, { choice: edit.choice!, permissions: perms }), t("leadership.saved", { defaultValue: "Saved." }));
    else void act(() => assignTitle(type, id, edit.userId, edit.choice!, perms), t("leadership.given", { defaultValue: "Title given." }));
  };
  const kindLabel = t(`leadership.kind.${type}`, { defaultValue: KIND_LABEL[type] });
  const candidates = (d.members ?? []).filter((m) => !memberQuery.trim() || m.name.toLowerCase().includes(memberQuery.trim().toLowerCase())).slice(0, 30);

  const editor = edit ? (
    <View style={s.editor}>
      <Text style={s.cardTitle}>{edit.assignmentId ? t("leadership.editTitle", { defaultValue: "Change {{name}}'s responsibility", name: editing?.person?.name ?? editing?.member?.name ?? "" })
        : t("leadership.giveTitle", { defaultValue: "Give {{name}} a title", name: editing?.person?.name ?? editing?.member?.name ?? "" })}</Text>
      <LeadershipTitlePicker kind={type} value={edit.choice} onChange={(choice) => setEdit({ ...edit, choice })} customTitles={d.customTitles}
        label={t("leadership.title", { defaultValue: "Title" })} held={heldBy(edit.userId, edit.assignmentId)} />
      <Text style={s.label}>{t("leadership.permissions", { defaultValue: "Permissions" })}</Text>
      <PermissionChecklist library={lib} supported={d.supported} grantable={d.grantable} value={edit.permissions} fullAccess={fullAccess}
        onChange={(permissions) => setEdit({ ...edit, permissions })} />
      <View style={s.buttons}>
        <AppButton icon="checkmark" label={edit.assignmentId ? t("leadership.save", { defaultValue: "Save" }) : t("leadership.give", { defaultValue: "Give title" })} disabled={!edit.choice || busy} loading={busy} onPress={save} />
        <AppButton variant="tertiary" label={t("common.cancel", { defaultValue: "Cancel" })} onPress={() => setEdit(null)} />
      </View>
    </View>
  ) : null;

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
      <View style={s.header}>
        <IconButton icon="chevron-back" accessibilityLabel={t("common.back", { defaultValue: "Back" })} onPress={() => router.back()} color={c.textDark} />
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle} numberOfLines={1}>{t("leadership.heading", { defaultValue: "Leadership" })}</Text>
          {p.name ? <Text style={s.small} numberOfLines={1}>{kindLabel} · {String(p.name)}</Text> : null}
        </View>
      </View>
      <View style={s.body}>
        {!d.available ? <View style={s.note}><Ionicons name="time-outline" size={18} color={c.amber} /><Text style={[s.small, { flex: 1 }]}>{t("leadership.notYet", { defaultValue: "Leadership titles are being prepared. You'll be able to give titles here soon." })}</Text></View> : null}
        {notice ? <Text style={s.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}

        {/* Who leads */}
        <Text style={s.label}>{t("leadership.whoLeads", { defaultValue: "Who leads this {{kind}}", kind: kindLabel.toLowerCase() })}</Text>
        {d.people.length ? d.people.map((x) => (
          <View key={x.userId} style={s.person}>
            <View style={s.personTop}>
              <Avatar photoUrl={x.photoUrl} name={x.name} size={40} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.name}>{x.name}{x.isMe ? ` · ${t("leadership.you", { defaultValue: "You" })}` : ""}</Text>
                <View style={s.badges}>
                  {x.titles.map((ti) => (
                    <View key={ti.id} style={[s.badge, ti.retiredTitle && s.badgeRetired]}>
                      <Ionicons name="ribbon" size={12} color={c.amber} />
                      <Text style={s.badgeText}>{ti.title}{ti.retiredTitle ? ` (${t("leadership.retired", { defaultValue: "retired" })})` : ""}</Text>
                    </View>
                  ))}
                  {!x.titles.length && x.roleLabel ? <View style={s.badge}><Text style={s.badgeText}>{x.roleLabel}</Text></View> : null}
                </View>
                {x.titles.length && x.roleLabel ? <Text style={s.small}>{x.roleLabel}</Text> : null}
                {x.fullAccess ? <Text style={s.small}>{t("leadership.fullAccessShort", { defaultValue: "Full access through their role" })}</Text> : null}
                {!x.fullAccess && x.titles.some((ti) => ti.permissions) ? (
                  <Text style={s.small}>{x.titles.flatMap((ti) => ti.permissions ?? []).length
                    ? permissionSummary([...new Set(x.titles.flatMap((ti) => ti.permissions ?? []))], lib)
                    : t("leadership.titleOnly", { defaultValue: "Title only — no extra permissions" })}</Text>
                ) : null}
              </View>
            </View>
            {/* Managers edit; anyone may step down from their own title. */}
            {x.titles.length && (manage || x.isMe) ? (
              <View style={s.titleActions}>
                {x.titles.map((ti) => (
                  <View key={ti.id} style={s.buttons}>
                    <Text style={[s.small, { flex: 1 }]} numberOfLines={1}>{ti.title}</Text>
                    {manage ? <AppButton size="sm" variant="secondary" label={t("leadership.change", { defaultValue: "Change" })} onPress={() => setEdit({ assignmentId: ti.id, userId: x.userId, choice: toChoice(ti), permissions: ti.permissions ?? [] })} /> : null}
                    <AppButton size="sm" variant="tertiary" label={x.isMe && !manage ? t("leadership.stepDown", { defaultValue: "Step down" }) : t("leadership.remove", { defaultValue: "Remove title" })}
                      onPress={() => void act(() => removeAssignment(type, id, ti.id), t("leadership.removed", { defaultValue: "Title removed. Membership is unchanged." }))} />
                  </View>
                ))}
              </View>
            ) : null}
            {manage && d.available ? (
              <TouchableOpacity onPress={() => setEdit({ assignmentId: null, userId: x.userId, choice: null, permissions: [] })} style={s.addMore} accessibilityRole="button">
                <Ionicons name="add" size={16} color={c.primaryGreen} />
                <Text style={s.link}>{x.titles.length ? t("leadership.addAnother", { defaultValue: "Add another responsibility" }) : t("leadership.addTitle", { defaultValue: "Give a title" })}</Text>
              </TouchableOpacity>
            ) : null}
            {edit && edit.userId === x.userId ? editor : null}
          </View>
        )) : <Text style={s.small}>{t("leadership.none", { defaultValue: "No leadership titles yet." })}</Text>}

        {/* Add a leader (managers) */}
        {manage && d.available ? (
          <Collapsible title={t("leadership.addLeader", { defaultValue: "Add a leader" })} icon="person-add-outline" summary={t("leadership.addLeaderHelp", { defaultValue: "Give any member a title, with only the permissions they need." })}>
            <TextInput value={memberQuery} onChangeText={setMemberQuery} style={s.input} placeholder={t("leadership.findMember", { defaultValue: "Find a member" })} placeholderTextColor={c.textMuted}
              accessibilityLabel={t("leadership.findMember", { defaultValue: "Find a member" })} />
            {candidates.map((m) => (
              <View key={m.userId}>
                <TouchableOpacity style={[s.memberRow, edit?.userId === m.userId && !edit.assignmentId && s.memberOn]} onPress={() => setEdit({ assignmentId: null, userId: m.userId, choice: null, permissions: [] })} accessibilityRole="button">
                  <Avatar photoUrl={m.photoUrl} name={m.name} size={32} />
                  <Text style={[s.name, { flex: 1 }]}>{m.name}</Text>
                  {(personOf(m.userId)?.titles.length ?? 0) ? <Text style={s.small}>{personOf(m.userId)!.titles.map((x) => x.title).join(", ")}</Text> : null}
                  <Ionicons name="chevron-forward" size={16} color={c.textMuted} />
                </TouchableOpacity>
                {edit && edit.userId === m.userId && !edit.assignmentId && !personOf(m.userId) ? editor : null}
              </View>
            ))}
          </Collapsible>
        ) : null}

        {/* Custom titles (managers) */}
        {manage && d.available ? (
          <Collapsible title={t("leadership.customTitles", { defaultValue: "This community's custom titles" })} icon="pricetags-outline"
            summary={t("leadership.customHelp", { defaultValue: "Titles made for this community only. Retiring keeps them on people who already hold them." })}>
            {d.customTitles.length ? d.customTitles.map((ct) => (
              <View key={ct.id} style={s.customRow}>
                {rename?.id === ct.id ? (
                  <>
                    <TextInput value={rename.title} onChangeText={(v) => setRename({ id: ct.id, title: v })} maxLength={60} style={[s.input, { flex: 1 }]} accessibilityLabel={t("leadership.renameLabel", { defaultValue: "New name" })} />
                    <AppButton size="sm" label={t("leadership.save", { defaultValue: "Save" })} disabled={busy} onPress={() => void act(() => renameCustomTitle(type, id, ct.id, rename.title), t("leadership.renamed", { defaultValue: "Renamed." })).then(() => setRename(null))} />
                    <AppButton size="sm" variant="tertiary" label={t("common.cancel", { defaultValue: "Cancel" })} onPress={() => setRename(null)} />
                  </>
                ) : (
                  <>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.name, ct.retired && { color: c.textMuted }]}>{ct.title}{ct.retired ? ` · ${t("leadership.retired", { defaultValue: "retired" })}` : ""}</Text>
                      <Text style={s.small}>{t("leadership.inUse", { defaultValue: "Held by {{count}}", count: ct.inUse })}</Text>
                    </View>
                    {!ct.retired ? <AppButton size="sm" variant="tertiary" label={t("leadership.rename", { defaultValue: "Rename" })} onPress={() => setRename({ id: ct.id, title: ct.title })} /> : null}
                    <AppButton size="sm" variant="tertiary" label={ct.retired ? t("leadership.restore", { defaultValue: "Bring back" }) : t("leadership.retire", { defaultValue: "Retire" })}
                      onPress={() => void act(() => retireCustomTitle(type, id, ct.id, !ct.retired), ct.retired ? t("leadership.restored", { defaultValue: "Title brought back." }) : t("leadership.retiredDone", { defaultValue: "Title retired. People who hold it keep it." }))} />
                  </>
                )}
              </View>
            )) : <Text style={s.small}>{t("leadership.noCustom", { defaultValue: "No custom titles yet." })}</Text>}
            <View style={s.buttons}>
              <TextInput value={newTitle} onChangeText={setNewTitle} maxLength={60} style={[s.input, { flex: 1 }]} placeholder={t("leadership.newCustom", { defaultValue: "New title, e.g. Cell Leader" })} placeholderTextColor={c.textMuted}
                accessibilityLabel={t("leadership.newCustom", { defaultValue: "New custom title" })} />
              <AppButton size="sm" icon="add" label={t("leadership.add", { defaultValue: "Add" })} disabled={newTitle.trim().length < 2 || busy}
                onPress={() => void act(() => createCustomTitle(type, id, newTitle), t("leadership.customAdded", { defaultValue: "Custom title added." })).then(() => setNewTitle(""))} />
            </View>
          </Collapsible>
        ) : null}

        {/* History (managers) */}
        {manage && d.available ? (
          <Collapsible title={t("leadership.history", { defaultValue: "Leadership history" })} icon="time-outline">
            {history === null ? <AppButton size="sm" variant="secondary" label={t("leadership.showHistory", { defaultValue: "Show history" })} onPress={() => leadershipHistory(type, id).then((r) => setHistory(r.events), (e) => setNotice(e?.message ?? ""))} />
              : history.length ? history.map((e, i) => <Text key={i} style={s.small}>{historyLine(e, lib)}</Text>)
              : <Text style={s.small}>{t("leadership.noHistory", { defaultValue: "No changes yet." })}</Text>}
          </Collapsible>
        ) : null}

        <Text style={s.small}>{t("leadership.footer", { defaultValue: "Titles show how people serve this community. What anyone can do is set by permissions. Reflections stay private unless the writer chooses to share them, and private messages stay private. Assignments are seen only by the people chosen to evaluate them." })}</Text>
      </View>
    </ScrollView>
  );
}

function historyLine(e: LeadershipEvent, lib: TitleLibrary | null): string {
  const when = new Date(e.at).toLocaleDateString();
  const d = e.detail as Record<string, unknown>;
  const perms = (x: unknown) => permissionSummary(Array.isArray(x) ? (x as Capability[]) : [], lib) || "none";
  switch (e.event) {
    case "leader_assigned": return `${when} · ${e.actor} gave ${e.subject} the title “${d.title}”${Array.isArray(d.permissions) && d.permissions.length ? ` (${perms(d.permissions)})` : ""}`;
    case "leader_title_changed": return `${when} · ${e.actor} changed ${e.subject}'s title from “${d.previous}” to “${d.next}”`;
    case "leader_permissions_changed": return `${when} · ${e.actor} changed ${e.subject}'s permissions (${d.title}): ${perms(d.previous)} → ${perms(d.next)}`;
    case "leader_removed": return `${when} · ${e.actor} removed ${e.subject}'s title “${d.title}”`;
    case "leader_stepped_down": return `${when} · ${e.subject} stepped down as “${d.title}”`;
    case "title_created": return `${when} · ${e.actor} added the custom title “${d.title}”`;
    case "title_renamed": return `${when} · ${e.actor} renamed “${d.previous}” to “${d.next}”`;
    case "title_retired": return `${when} · ${e.actor} retired “${d.title}”`;
    case "title_restored": return `${when} · ${e.actor} brought back “${d.title}”`;
    default: return `${when} · ${e.event}`;
  }
}

export default withScreenBoundary(LeadershipScreen, "leadership");

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    center: { alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
    muted: { fontSize: 14, color: c.textMid, fontFamily: "Inter_400Regular", textAlign: "center" },
    header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingBottom: 4, width: "100%", maxWidth: 820, alignSelf: "center" },
    headerTitle: { fontSize: 20, color: c.textDark, fontFamily: "Inter_700Bold" },
    body: { padding: 16, gap: 12, width: "100%", maxWidth: 820, alignSelf: "center" },
    label: { fontSize: 11.5, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 6 },
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
    notice: { fontSize: 13, color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
    note: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: `${c.amber}14` },
    person: { padding: 12, gap: 8, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    personTop: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
    name: { fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    badge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: `${c.amber}1A`, borderWidth: 1, borderColor: `${c.amber}55` },
    badgeRetired: { opacity: 0.6 },
    badgeText: { fontSize: 12.5, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    titleActions: { gap: 4, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderBeige },
    buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
    addMore: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32 },
    link: { fontSize: 13.5, color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
    editor: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: c.lightCream, borderWidth: 1, borderColor: c.primaryGreen },
    cardTitle: { fontSize: 15.5, color: c.textDark, fontFamily: "Inter_700Bold" },
    input: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card, paddingHorizontal: 12, color: c.textDark, fontFamily: "Inter_400Regular", fontSize: 14 },
    memberRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    memberOn: { borderColor: c.primaryGreen },
    customRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borderBeige },
  });
}
