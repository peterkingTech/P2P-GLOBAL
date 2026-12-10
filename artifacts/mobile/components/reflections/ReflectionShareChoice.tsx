// "Who can see this reflection?" — the writer's own choice (owner 2026-12-09). Private by default. Sharing goes to ONE
// group the writer belongs to: its leaders, or its members. Used for Kingdom Stories reflections and Learning Plan
// session reflections (the same three choices custom family / church lessons already offer).
//
// Controlled: the parent decides when to save (straight away for a submitted reflection; with the reflection for a
// new one). Changing it back to "Only me" stops sharing at once.
import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { setSharing, shareTargets, sharingFor, type ShareAudience, type ShareTarget, type Sharing } from "@/lib/reflectionSharingApi";

const KIND_LABEL: Record<ShareTarget["type"], string> = { family: "Family", church: "Church", circle: "Circle", private_group: "Group" };

export default function ReflectionShareChoice({ value, onChange, busy, disabled }: {
  value: Sharing;
  onChange: (next: Sharing) => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<ShareTarget[] | null>(null);
  const [pendingAudience, setPendingAudience] = useState<ShareAudience | null>(null);
  useEffect(() => { if (open && !targets) shareTargets().then((r) => setTargets(r.targets), () => setTargets([])); }, [open, targets]);

  const audience = pendingAudience ?? value.audience;
  const summary = value.audience === "private"
    ? t("reflShare.private", { defaultValue: "Only you can see this reflection." })
    : value.audience === "leaders"
      ? t("reflShare.leadersOf", { defaultValue: "Shared with the leaders of {{group}}.", group: value.groupName ?? t("reflShare.aGroup", { defaultValue: "a group" }) })
      : t("reflShare.membersOf", { defaultValue: "Shared with {{group}}.", group: value.groupName ?? t("reflShare.aGroup", { defaultValue: "a group" }) });
  const pick = (a: ShareAudience) => {
    if (a === "private") { setPendingAudience(null); onChange({ audience: "private" }); return; }
    // Keep the current group when switching between leaders and members; otherwise ask which group.
    if (value.groupId && value.groupType && value.audience !== "private") { setPendingAudience(null); onChange({ ...value, audience: a }); return; }
    setPendingAudience(a);
  };
  const chooseGroup = (g: ShareTarget) => { const a = pendingAudience ?? (value.audience === "private" ? "group" : value.audience); setPendingAudience(null); onChange({ audience: a, groupType: g.type, groupId: g.id, groupName: g.name }); };

  return (
    <View style={s.wrap}>
      <TouchableOpacity style={s.head} onPress={() => setOpen((v) => !v)} disabled={disabled} accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={`${t("reflShare.title", { defaultValue: "Who can see this?" })} ${summary}`}>
        <Ionicons name={value.audience === "private" ? "lock-closed-outline" : "people-outline"} size={16} color={value.audience === "private" ? c.textMuted : c.primaryGreen} />
        <Text style={[s.summary, value.audience !== "private" && { color: c.primaryText! }]} numberOfLines={2}>{summary}</Text>
        {busy ? <ActivityIndicator size="small" color={c.primaryGreen} /> : <Text style={s.change}>{open ? t("reflShare.done", { defaultValue: "Done" }) : t("reflShare.change", { defaultValue: "Change" })}</Text>}
      </TouchableOpacity>
      {open ? (
        <View style={{ gap: 6 }}>
          {(["private", "leaders", "group"] as ShareAudience[]).map((a) => {
            const on = audience === a;
            return (
              <TouchableOpacity key={a} style={[s.opt, on && s.optOn]} onPress={() => pick(a)} disabled={disabled || busy} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={18} color={on ? c.primaryGreen : c.textMuted} />
                <View style={{ flex: 1 }}>
                  <Text style={s.optTitle}>{a === "private" ? t("reflShare.onlyMe", { defaultValue: "Only me" }) : a === "leaders" ? t("reflShare.leaders", { defaultValue: "The leaders of a group" }) : t("reflShare.group", { defaultValue: "A group I belong to" })}</Text>
                  <Text style={s.small}>{a === "private" ? t("reflShare.onlyMeHelp", { defaultValue: "Private. Nobody else can see it." })
                    : a === "leaders" ? t("reflShare.leadersHelp", { defaultValue: "Only that group's leaders can read it." })
                    : t("reflShare.groupHelp", { defaultValue: "Every member of that group can read it." })}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
          {audience !== "private" ? (
            <View style={{ gap: 6 }}>
              <Text style={s.label}>{t("reflShare.whichGroup", { defaultValue: "Which group?" })}</Text>
              {!targets ? <ActivityIndicator color={c.primaryGreen} /> : targets.length ? (
                <View style={s.chips}>
                  {targets.map((g) => {
                    const on = value.groupId === g.id && value.audience !== "private" && !pendingAudience;
                    return (
                      <TouchableOpacity key={`${g.type}:${g.id}`} style={[s.chip, on && s.chipOn]} onPress={() => chooseGroup(g)} disabled={disabled || busy} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                        <Text style={[s.chipText, on && { color: "#fff" }]} numberOfLines={1}>{g.name}</Text>
                        <Text style={[s.chipKind, on && { color: "#fff" }]}>{t(`reflShare.kind.${g.type}`, { defaultValue: KIND_LABEL[g.type] })}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : <Text style={s.small}>{t("reflShare.noGroups", { defaultValue: "You're not in a family, church, circle or group yet, so this reflection stays private." })}</Text>}
            </View>
          ) : null}
          <Text style={s.small}>{t("reflShare.note", { defaultValue: "You can change this or stop sharing at any time. Leaders never see your reflections unless you share them." })}</Text>
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    wrap: { gap: 8, paddingTop: 6 },
    head: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 },
    summary: { flex: 1, fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_600SemiBold" },
    change: { fontSize: 13, color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
    small: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 16 },
    label: { fontSize: 11.5, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4 },
    opt: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    optOn: { borderColor: c.primaryGreen, backgroundColor: `${c.primaryGreen}0D` },
    optTitle: { fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 260, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    chipOn: { backgroundColor: c.primaryGreen, borderColor: c.primaryGreen },
    chipText: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
    chipKind: { fontSize: 11, color: c.textMuted, fontFamily: "Inter_400Regular" },
  });
}

/**
 * The sharing choice for a reflection that's ALREADY saved (e.g. a submitted Kingdom Stories reflection): loads the
 * writer's current choice and saves each change at once. Shows nothing until sharing is available on the server.
 */
export function SavedReflectionShare({ kind, sourceId }: { kind: "submission" | "journal"; sourceId: string }) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const [value, setValue] = useState<Sharing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    sharingFor(kind, [sourceId]).then((r) => { if (live && r.available !== false) setValue(r.sharing[sourceId] ?? { audience: "private" }); }, () => {});
    return () => { live = false; };
  }, [kind, sourceId]);
  if (!value) return null;
  const change = async (next: Sharing) => {
    if (next.audience !== "private" && !next.groupId) { setValue(next); return; }
    const before = value;
    setValue(next); setBusy(true); setError(null);
    try { await setSharing(kind, sourceId, next); }
    catch (e) { setValue(before); setError((e as Error)?.message || t("reflShare.failed", { defaultValue: "We couldn't change who can see it." })); }
    finally { setBusy(false); }
  };
  return (
    <View>
      <ReflectionShareChoice value={value} onChange={change} busy={busy} />
      {error ? <Text style={{ fontSize: 12.5, color: c.amber, fontFamily: "Inter_600SemiBold" }}>{error}</Text> : null}
    </View>
  );
}
