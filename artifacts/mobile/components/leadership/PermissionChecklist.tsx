// What a leadership responsibility may DO — kept separate from its title (owner brief 2026-12-09 §4–5). Only the
// permissions this community really supports are shown, and only those the manager may give can be ticked.
import React, { useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import type { Capability, TitleLibrary } from "@/lib/leadershipApi";

const AREAS = ["community", "learning", "evaluation", "administration"] as const;
const AREA_LABEL: Record<(typeof AREAS)[number], string> = { community: "Community", learning: "Learning", evaluation: "Evaluation", administration: "Administration" };

export default function PermissionChecklist({ library, supported, grantable, value, onChange, fullAccess }: {
  library: TitleLibrary | null;
  supported: Capability[];
  grantable: Capability[];
  value: Capability[];
  onChange: (next: Capability[]) => void;
  /** The person already has everything through their existing role (owner / administrator). */
  fullAccess?: boolean;
}) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  if (fullAccess) {
    return (
      <View style={s.note}>
        <Ionicons name="shield-checkmark-outline" size={18} color={c.primaryGreen} />
        <Text style={[s.small, { flex: 1 }]}>{t("leadership.perms.full", { defaultValue: "Full access through their role in this community. Their title doesn't change that." })}</Text>
      </View>
    );
  }
  const info = new Map((library?.capabilities ?? []).map((x) => [x.key, x]));
  const toggle = (k: Capability) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.small}>{t("leadership.perms.help", { defaultValue: "Optional. A title on its own gives no extra permissions — tick only what this person needs." })}</Text>
      {AREAS.map((area) => {
        const caps = supported.filter((k) => info.get(k)?.area === area);
        if (!caps.length) return null;
        return (
          <View key={area} style={{ gap: 4 }}>
            <Text style={s.area}>{t(`leadership.area.${area}`, { defaultValue: AREA_LABEL[area] })}</Text>
            {caps.map((k) => {
              const on = value.includes(k);
              const can = grantable.includes(k);
              return (
                <TouchableOpacity key={k} onPress={() => toggle(k)} disabled={!can && !on} style={[s.item, on && s.itemOn, !can && !on && { opacity: 0.5 }]}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !can && !on }} accessibilityLabel={info.get(k)?.label ?? k}>
                  <Ionicons name={on ? "checkbox" : "square-outline"} size={20} color={on ? c.primaryGreen : c.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemTitle}>{t(`leadership.cap.${k}.label`, { defaultValue: info.get(k)?.label ?? k })}</Text>
                    <Text style={s.small}>{t(`leadership.cap.${k}.description`, { defaultValue: info.get(k)?.description ?? "" })}</Text>
                    {!can ? <Text style={s.small}>{t("leadership.perms.cannotGive", { defaultValue: "Only the community's owner or administrators can give this." })}</Text> : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

/** A short summary of permissions for lists ("Invite members · Preview lessons"). */
export function permissionSummary(perms: Capability[] | undefined, library: TitleLibrary | null): string {
  if (!perms?.length) return "";
  const info = new Map((library?.capabilities ?? []).map((x) => [x.key, x.label]));
  return perms.map((p) => info.get(p) ?? p).join(" · ");
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
    area: { fontSize: 11.5, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 4 },
    item: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: c.borderBeige, backgroundColor: c.card },
    itemOn: { borderColor: c.primaryGreen, backgroundColor: `${c.primaryGreen}0D` },
    itemTitle: { fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    note: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: 10, backgroundColor: `${c.primaryGreen}12` },
  });
}
