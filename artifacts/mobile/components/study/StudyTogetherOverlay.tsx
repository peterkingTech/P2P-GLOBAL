import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { useStudySession, StudyLessonMeta, StudySessionSummary as Summary } from "@/hooks/useStudySession";
import { StudyLessonTab } from "./StudyLessonTab";
import { StudyQuestionsTab } from "./StudyQuestionsTab";
import { StudyScriptureTab } from "./StudyScriptureTab";
import { StudyPeopleTab } from "./StudyPeopleTab";
import { StudyNotesTab } from "./StudyNotesTab";
import { showAlert, confirmAction } from "@/lib/alerts";
import TC from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";

type Tab = "lesson" | "questions" | "scripture" | "notes" | "people";
const TABS: { key: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: "lesson", label: "Lesson", icon: "book-outline" },
  { key: "questions", label: "Questions", icon: "help-circle-outline" },
  { key: "scripture", label: "Scripture", icon: "book" },
  { key: "notes", label: "Notes", icon: "create-outline" },
  { key: "people", label: "People", icon: "people-outline" },
];



// The dominant learning layout Study Together switches into — lesson primary,
// participants as a small strip (spec section 8). Doesn't know anything about
// Agora itself: the host screen (audio.tsx/video.tsx) passes in whatever
// mini call-control strip fits its own medium via `participantStrip`.
export function StudyTogetherOverlay({
  session, myId, myName, otherParticipants, participantStrip, onReturnToCall, onSessionEnded,
}: {
  session: ReturnType<typeof useStudySession>;
  myId: string; myName: string; otherParticipants: { userId: string; name: string }[];
  participantStrip: React.ReactNode;
  onReturnToCall: () => void;
  onSessionEnded: (summary: Summary | null) => void;
}) {
  const [tab, setTab] = useState<Tab>("lesson");

  // Study Together C6.3 — the removed client's own app acts on the
  // cooperative "participant_removed" signal (session.wasRemoved) by
  // returning to the plain call view; Agora itself gives no participant
  // authority over another client's media stream, so this does not force
  // an immediate Agora disconnect (same limitation the existing Break
  // Room/Peer Circle "removed" pattern already has).
  useEffect(() => {
    if (session.wasRemoved) {
      showAlert("Removed", "The study leader removed you from this Study Together session.");
      onReturnToCall();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.wasRemoved]);

  // C6.4 — distinct from "Return to Call" (a pure view toggle; you remain a
  // study participant) and from "End Study" (ends it for everyone). This
  // reuses the exact existing departure-reporting mechanism (C4.7) — a
  // voluntary self-report is authorized identically to an Agora-detected
  // departure, since the server only ever trusts the caller's own verified
  // identity, never who they claim to be.
  function handleLeaveStudy() {
    confirmAction("Leave Study Together?", "You'll remain in the call, but will stop following the group's shared lesson position.", async () => {
      await session.reportParticipantDeparture(myId);
      onReturnToCall();
    }, { cancelLabel: "Stay", confirmLabel: "Leave Study", destructive: true });
  }

  function handleEndStudy() {
    confirmAction("End Study Session?", "Ending study does not end the call.", async () => {
      const summary = await session.endStudy();
      onSessionEnded(summary);
    }, { cancelLabel: "Continue Call", confirmLabel: "End Study", destructive: true });
  }

  const moduleLessonLabel = session.lesson ? session.lesson.title : "";
  // C5.7 — group learning context stays visible but light-touch: who's
  // leading and the headcount, without turning the lesson screen into a
  // call-first layout (spec: "the lesson remains primary").
  const leaderName = session.leaderId === myId ? myName : otherParticipants.find((p) => p.userId === session.leaderId)?.name;
  const groupContextLine = session.isGroup
    ? `${leaderName ? `${leaderName} is leading` : "Leading"} · ${otherParticipants.length + 1} participants`
    : null;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>KINGDOM SCHOOL · STUDY TOGETHER</Text>
          <Text style={styles.title} numberOfLines={1}>{moduleLessonLabel}</Text>
          <Text style={styles.participants} numberOfLines={1}>{[myName, ...otherParticipants.map((p) => p.name)].join(" • ")}</Text>
          {groupContextLine && <Text style={styles.groupContext} numberOfLines={1}>{groupContextLine}</Text>}
        </View>
        <TouchableOpacity accessibilityRole="button" style={styles.returnBtn} onPress={onReturnToCall}>
          <Ionicons name="videocam-outline" size={16} color="#fff" />
          <Text style={styles.returnBtnText}>Return to Call</Text>
        </TouchableOpacity>
      </View>

      {participantStrip}

      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <TouchableOpacity accessibilityRole="button" key={t.key} style={[styles.tabBtn, tab === t.key && styles.tabBtnActive]} onPress={() => setTab(t.key)}>
            <Ionicons name={t.icon} size={16} color={tab === t.key ? TC.accentText : "rgba(255,255,255,0.55)"} />
            <Text style={[styles.tabLabel, tab === t.key && styles.tabLabelActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={{ flex: 1 }}>
        {tab === "lesson" && <StudyLessonTab session={session} />}
        {tab === "questions" && <StudyQuestionsTab session={session} otherParticipants={otherParticipants} />}
        {tab === "scripture" && <StudyScriptureTab session={session} />}
        {tab === "notes" && <StudyNotesTab session={session} />}
        {tab === "people" && <StudyPeopleTab session={session} myId={myId} myName={myName} otherParticipants={otherParticipants} />}
      </View>

      <View style={styles.bottomActions}>
        {session.isGroup && (
          <TouchableOpacity accessibilityRole="button" style={styles.leaveStudyBtn} onPress={handleLeaveStudy}>
            <Ionicons name="exit-outline" size={16} color={TC.textSecondary} />
            <Text style={styles.leaveStudyBtnText}>Leave Study Together</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity accessibilityRole="button" style={[styles.endStudyBtn, session.isGroup && { flex: 1 }]} onPress={handleEndStudy}>
          <Ionicons name="checkmark-done" size={16} color="#fff" />
          <Text style={styles.endStudyBtnText}>End Study</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export type { StudyLessonMeta };

const styles = themedStyles(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0B120E" },
  header: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10,
    borderBottomWidth: 1, borderBottomColor: TC.border,
  },
  eyebrow: { color: TC.accentText, fontSize: 10, fontWeight: "700", fontFamily: "Inter_700Bold", letterSpacing: 0.6 },
  title: { color: TC.textPrimary, fontSize: 16, fontWeight: "700", fontFamily: "Inter_700Bold", marginTop: 2 },
  participants: { color: TC.textMuted, fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  groupContext: { color: TC.accentText, fontSize: 11, fontFamily: "Inter_600SemiBold", marginTop: 3 },
  returnBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: TC.surfaceElevated, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8,
  },
  returnBtnText: { color: "#fff", fontSize: 11, fontWeight: "600", fontFamily: "Inter_600SemiBold" },
  tabBar: { flexDirection: "row", paddingHorizontal: 8, gap: 4, borderBottomWidth: 1, borderBottomColor: TC.border },
  tabBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 10 },
  tabBtnActive: { borderBottomWidth: 2, borderBottomColor: TC.accentText },
  tabLabel: { color: TC.textMuted, fontSize: 11, fontFamily: "Inter_600SemiBold" },
  tabLabelActive: { color: TC.accentText },
  bottomActions: {
    flexDirection: "row", borderTopWidth: 1, borderTopColor: TC.border,
  },
  endStudyBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    backgroundColor: TC.surface, paddingVertical: 12,
  },
  endStudyBtnText: { color: "#fff", fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold" },
  leaveStudyBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    backgroundColor: "#0B120E", paddingVertical: 12, borderRightWidth: 1, borderRightColor: "rgba(255,255,255,0.08)",
  },
  leaveStudyBtnText: { color: TC.textSecondary, fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold" },
}));