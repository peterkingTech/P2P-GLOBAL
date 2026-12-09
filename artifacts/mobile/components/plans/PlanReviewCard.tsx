// The Learning Plan review (owner brief 2026-12-08 §1): one calm, premium card that shows EVERYTHING the plan will be
// made from — every Scripture, every subject, the whole journey, the recommended length and why — so the participant
// knows exactly what they are confirming. Each part opens its own step to change it. P2P's forest green and gold,
// theme colours only (light and dark), no cards inside cards.
import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { passageText } from "@/lib/studyPlansUi";
import type { Selection } from "@/lib/planOrganiserApi";
import type { PlanInput } from "@/lib/studyPlansApi";

type Session = PlanInput["sessions"][number];
type Step = 1 | 2 | 3 | 4 | 5;
const SHOW = 10;

export default function PlanReviewCard(p: {
  title: string; objective: string; description: string | null; startingPoint: string | null;
  selections: Selection[]; sessions: Session[]; followsCurriculum: string | null;
  supportingCount: number; questionsCount: number;
  lengthLabel: string; recommended: { label: string; reason: string; matches: boolean } | null;
  paceLabel: string; startLabel: string; workload: string | null; modeLabel: string;
  onEdit: (step: Step) => void;
}) {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [allSessions, setAllSessions] = useState(false);
  const passages = p.selections.filter((x): x is Extract<Selection, { kind: "passage" }> => x.kind === "passage");
  const subjects = p.selections.filter((x): x is Extract<Selection, { kind: "subject" }> => x.kind === "subject");
  // Every Scripture in the plan: the ones chosen, then any other passages the journey's sessions study.
  const chosen = new Set(passages.map((x) => passageText(x)));
  const sessionPassages = [...new Set(p.sessions.flatMap((x) => x.passages.map(passageText)))].filter((x) => !chosen.has(x));
  const shown = allSessions ? p.sessions : p.sessions.slice(0, SHOW);

  const Section = ({ icon, title, step, children }: { icon: keyof typeof Ionicons.glyphMap; title: string; step?: Step; children: React.ReactNode }) => (
    <View style={s.section}>
      <View style={s.sectionHead}>
        <Ionicons name={icon} size={17} color={c.accentGreen} />
        <Text style={s.sectionTitle} accessibilityRole="header">{title}</Text>
        {step ? (
          <TouchableOpacity onPress={() => p.onEdit(step)} accessibilityRole="button" accessibilityLabel={t("plansReview.change", { defaultValue: "Change {{part}}", part: title })} hitSlop={8} style={s.editHit}>
            <Text style={s.edit}>{t("p2pPlans.builder.edit")}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {children}
    </View>
  );
  const Pill = ({ text, kind }: { text: string; kind: "scripture" | "subject" | "more" }) => (
    <View style={[s.pill, kind === "scripture" ? s.pillScripture : kind === "subject" ? s.pillSubject : s.pillMore]}>
      <Ionicons name={kind === "scripture" ? "book-outline" : kind === "subject" ? "bulb-outline" : "link-outline"} size={13} color={kind === "subject" ? c.amber : c.accentGreen} />
      <Text style={s.pillText}>{text}</Text>
    </View>
  );

  return (
    <View style={s.card}>
      {/* Hero: what this plan is */}
      <View style={s.hero}>
        <Text style={s.kicker}>{t("plansReview.kicker", { defaultValue: "Your learning plan" })}</Text>
        <Text style={s.title} accessibilityRole="header">{p.title}</Text>
        {p.objective && p.objective !== p.title ? (
          <View style={s.objective}>
            <View style={s.goldBar} />
            <Text style={s.objectiveText}>{p.objective}</Text>
          </View>
        ) : null}
        {p.description ? <Text style={s.description}>{p.description}</Text> : null}
        <View style={s.stats}>
          <Stat icon="book-outline" value={String(passages.length + sessionPassages.length)} label={t("plansReview.scriptures", { defaultValue: "Scriptures" })} s={s} c={c} />
          <Stat icon="bulb-outline" value={String(subjects.length)} label={t("plansReview.subjects", { defaultValue: "Subjects" })} s={s} c={c} />
          <Stat icon="list-outline" value={p.followsCurriculum ? "—" : String(p.sessions.length)} label={t("plansReview.sessions", { defaultValue: "Sessions" })} s={s} c={c} />
          <Stat icon="hourglass-outline" value={p.lengthLabel} label={t("plansReview.length", { defaultValue: "Length" })} s={s} c={c} wide />
        </View>
      </View>

      {/* 1 What you'll study — every Scripture and subject */}
      <Section icon="compass-outline" title={t("plansReview.whatYouStudy", { defaultValue: "What you'll study" })} step={1}>
        {p.startingPoint ? <Text style={s.meta}>{t("plansReview.startingPoint", { defaultValue: "Starting point: {{x}}", x: p.startingPoint })}</Text> : null}
        {passages.length || sessionPassages.length ? (
          <>
            <Text style={s.group}>{t("plansReview.scriptures", { defaultValue: "Scriptures" })}</Text>
            <View style={s.pills}>
              {passages.map((x) => <Pill key={passageText(x)} text={passageText(x)} kind="scripture" />)}
              {sessionPassages.map((x) => <Pill key={x} text={x} kind="more" />)}
            </View>
            {sessionPassages.length && passages.length ? <Text style={s.small}>{t("plansReview.fromJourney", { defaultValue: "Lighter ones were added by your journey." })}</Text> : null}
          </>
        ) : null}
        {subjects.length ? (
          <>
            <Text style={s.group}>{t("plansReview.subjectsAndTopics", { defaultValue: "Subjects and topics" })}</Text>
            <View style={s.pills}>{subjects.map((x) => <Pill key={x.label} text={x.label} kind="subject" />)}</View>
          </>
        ) : null}
        {!passages.length && !sessionPassages.length && !subjects.length ? <Text style={s.small}>{t("plansReview.questionOnly", { defaultValue: "Your question above is the focus of this plan." })}</Text> : null}
        {p.selections.length > 1 ? <Text style={s.small}>{t("plansReview.together", { defaultValue: "All of these are studied together as one connected journey." })}</Text> : null}
      </Section>

      {/* 2 The journey — every session */}
      <Section icon="map-outline" title={t("plansReview.journey", { defaultValue: "Your journey" })} step={2}>
        {p.followsCurriculum ? <Text style={s.body}>{p.followsCurriculum}</Text> : p.sessions.length ? (
          <View style={{ gap: 2 }}>
            {shown.map((x, i) => (
              <View key={`${i}-${x.title}`} style={s.sessionRow}>
                <Text style={s.sessionN}>{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.sessionTitle} numberOfLines={2}>{x.title}</Text>
                  {x.passages.length ? <Text style={s.small} numberOfLines={1}>{x.passages.map(passageText).join(" · ")}</Text> : null}
                </View>
              </View>
            ))}
            {p.sessions.length > SHOW ? (
              <TouchableOpacity onPress={() => setAllSessions((v) => !v)} accessibilityRole="button" style={s.moreHit}>
                <Text style={s.edit}>{allSessions ? t("plansReview.showFewer", { defaultValue: "Show fewer" }) : t("plansReview.showAll", { defaultValue: "Show all {{count}} sessions", count: p.sessions.length })}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : <Text style={s.small}>{t("p2pPlans.builder.noSessions")}</Text>}
        {p.supportingCount || p.questionsCount ? (
          <Text style={s.meta}>
            {[p.supportingCount ? t("plansReview.supporting", { defaultValue: "{{count}} supporting resources", count: p.supportingCount }) : null,
              p.questionsCount ? t("plansReview.withQuestions", { defaultValue: "{{count}} sessions with questions", count: p.questionsCount }) : null].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
      </Section>

      {/* 3 Length and rhythm — with the recommendation and why */}
      <Section icon="time-outline" title={t("plansReview.lengthRhythm", { defaultValue: "Length and rhythm" })} step={4}>
        <Text style={s.bodyStrong}>{p.lengthLabel} · {p.paceLabel} · {t("plansReview.from", { defaultValue: "from {{date}}", date: p.startLabel })}</Text>
        {p.workload ? <Text style={s.meta}>{p.workload}</Text> : null}
        {p.recommended ? (
          <View style={s.recommend}>
            <View style={s.row}>
              <Ionicons name={p.recommended.matches ? "checkmark-circle" : "sparkles-outline"} size={16} color={c.amber} />
              <Text style={s.recommendTitle}>{p.recommended.matches ? t("plansReview.recommendedChosen", { defaultValue: "P2P's recommended length" }) : t("plansReview.recommendedOther", { defaultValue: "P2P recommends {{x}}", x: p.recommended.label })}</Text>
            </View>
            <Text style={s.meta}>{p.recommended.reason}</Text>
          </View>
        ) : null}
      </Section>

      {/* 4 How you'll study */}
      <Section icon="people-outline" title={t("plansReview.how", { defaultValue: "How you'll study" })} step={4}>
        <Text style={s.body}>{p.modeLabel}</Text>
      </Section>
    </View>
  );
}

function Stat({ icon, value, label, s, c, wide }: { icon: keyof typeof Ionicons.glyphMap; value: string; label: string; s: ReturnType<typeof makeStyles>; c: AppColors; wide?: boolean }) {
  return (
    <View style={[s.stat, wide && s.statWide]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Ionicons name={icon} size={15} color={c.amber} />
      <Text style={s.statValue} numberOfLines={1}>{value}</Text>
      <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    card: { borderRadius: 20, backgroundColor: c.card, overflow: "hidden", borderWidth: 1, borderColor: c.borderBeige },
    hero: { padding: 18, gap: 10, backgroundColor: c.primaryGreen },
    kicker: { fontSize: 11, color: c.brightYellow, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 1 },
    title: { fontSize: 22, lineHeight: 28, color: "#FFFFFF", fontFamily: "Inter_700Bold" },
    objective: { flexDirection: "row", gap: 10, alignItems: "stretch" },
    goldBar: { width: 3, borderRadius: 2, backgroundColor: c.brightYellow },
    objectiveText: { flex: 1, fontSize: 15, lineHeight: 21, color: "rgba(255,255,255,0.92)", fontFamily: "Inter_500Medium", fontStyle: "italic" },
    description: { fontSize: 13.5, lineHeight: 19, color: "rgba(255,255,255,0.85)", fontFamily: "Inter_400Regular" },
    stats: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
    stat: { minWidth: 72, flexGrow: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.12)", gap: 2 },
    statWide: { flexBasis: "100%" },
    statValue: { fontSize: 16, color: "#FFFFFF", fontFamily: "Inter_700Bold" },
    statLabel: { fontSize: 11, color: "rgba(255,255,255,0.8)", fontFamily: "Inter_600SemiBold" },
    section: { paddingHorizontal: 18, paddingVertical: 16, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderBeige },
    sectionHead: { flexDirection: "row", alignItems: "center", gap: 8 },
    sectionTitle: { flex: 1, fontSize: 15, color: c.textDark, fontFamily: "Inter_700Bold" },
    editHit: { minHeight: 32, minWidth: 44, alignItems: "flex-end", justifyContent: "center" },
    edit: { fontSize: 13, color: c.accentGreen, fontFamily: "Inter_700Bold" },
    group: { fontSize: 11.5, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 4 },
    pills: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    pill: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 16, maxWidth: "100%" },
    pillScripture: { backgroundColor: `${c.accentGreen}18` },
    pillSubject: { backgroundColor: `${c.amber}1F` },
    pillMore: { backgroundColor: c.cardBeige },
    pillText: { fontSize: 13, color: c.textDark, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
    sessionRow: { flexDirection: "row", gap: 10, paddingVertical: 6, alignItems: "flex-start" },
    sessionN: { width: 22, height: 22, borderRadius: 11, overflow: "hidden", textAlign: "center", lineHeight: 22, fontSize: 11.5, color: c.primaryGreen, backgroundColor: `${c.accentGreen}1A`, fontFamily: "Inter_700Bold" },
    sessionTitle: { fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold", lineHeight: 19 },
    moreHit: { minHeight: 36, justifyContent: "center" },
    recommend: { marginTop: 4, padding: 12, gap: 4, borderRadius: 12, backgroundColor: `${c.amber}14` },
    recommendTitle: { fontSize: 13.5, color: c.textDark, fontFamily: "Inter_700Bold" },
    row: { flexDirection: "row", alignItems: "center", gap: 6 },
    body: { fontSize: 14, color: c.textMid, fontFamily: "Inter_400Regular", lineHeight: 20 },
    bodyStrong: { fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold", lineHeight: 20 },
    meta: { fontSize: 13, color: c.textMid, fontFamily: "Inter_400Regular", lineHeight: 18 },
    small: { fontSize: 12.5, color: c.textMuted, fontFamily: "Inter_400Regular", lineHeight: 17 },
  });
}
