import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { useStudySession, StudyProgress, OtherParticipant } from "@/hooks/useStudySession";
import type { GroupStudyProgress } from "@/lib/groupStudy";
import { confirmAction } from "@/lib/alerts";
import TC from "@/constants/colors";
import { themedStyles } from "@/lib/themedStyles";


export function StudyPeopleTab({
  session, myId, myName, otherParticipants,
}: {
  session: ReturnType<typeof useStudySession>;
  myId: string; myName: string; otherParticipants: OtherParticipant[];
}) {
  const [progress, setProgress] = useState<StudyProgress | null>(null);
  const [groupProgress, setGroupProgress] = useState<GroupStudyProgress>({});
  const [studyParticipantIds, setStudyParticipantIds] = useState<Set<string> | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const lessonId = session.lesson?.id;
  const isGroup = session.isGroup;

  useEffect(() => {
    if (!lessonId) return;
    if (isGroup) session.getGroupProgress(lessonId).then(setGroupProgress);
    else session.getStudyProgress(lessonId).then(setProgress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, isGroup]);

  // Study Together C6.1 — "Joined" (in the call, not yet in the study) vs
  // "Studying" (an active study participant), from the server-authoritative
  // roster rather than assuming every call participant has joined the study.
  useEffect(() => {
    if (!isGroup) return;
    session.checkActiveStudy().then((current) => {
      if (current?.participants) setStudyParticipantIds(new Set(current.participants.map((p) => p.userId)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGroup, session.currentSectionIndex]);

  function statusLabel(p?: { status: string; completed: boolean }): string {
    if (!p) return "Not started";
    return p.completed ? "Completed" : p.status.replace("_", " ");
  }

  function participantStateLabel(userId: string): string | null {
    if (!isGroup || !studyParticipantIds) return null;
    return studyParticipantIds.has(userId) ? "Studying" : "Joined";
  }

  async function handleRemove(userId: string, name: string) {
    confirmAction(`Remove ${name}?`, `Remove ${name} from this Study Together session?`, async () => {
      setRemovingId(userId);
      await session.removeParticipant(userId);
      setRemovingId(null);
    }, { confirmLabel: "Remove", destructive: true });
  }

  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Text style={styles.sectionLabel}>In This Session</Text>

      <View style={styles.personRow}>
        <View style={styles.avatarCircle}><Ionicons name="person" size={20} color={TC.textSecondary} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.personName}>{myName} {session.isLeader && <Text style={styles.hostTag}>· Study Leader</Text>}</Text>
          <Text style={styles.personSub}>{isGroup ? statusLabel(groupProgress[myId]) : statusLabel(progress?.mine)}</Text>
        </View>
      </View>

      {otherParticipants.map((p) => {
        const stateLabel = participantStateLabel(p.userId);
        return (
          <View key={p.userId} style={styles.personRow}>
            <View style={styles.avatarCircle}><Ionicons name="person" size={20} color={TC.textSecondary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.personName}>
                {p.name} {session.leaderId === p.userId && <Text style={styles.hostTag}>· Study Leader</Text>}
              </Text>
              <Text style={styles.personSub}>
                {stateLabel ? `${stateLabel} · ` : ""}{isGroup ? statusLabel(groupProgress[p.userId]) : statusLabel(progress?.theirs)}
              </Text>
            </View>
            {isGroup && session.isLeader && session.leaderId !== p.userId && (
              <TouchableOpacity accessibilityRole="button" onPress={() => handleRemove(p.userId, p.name)} disabled={removingId === p.userId}>
                <Text style={styles.removeLink}>{removingId === p.userId ? "…" : "Remove"}</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}

      {!isGroup && session.isLeader && otherParticipants[0] && (
        <TouchableOpacity accessibilityRole="button" style={styles.passLeadBtn} onPress={() => session.passLead(otherParticipants[0].userId)}>
          <Ionicons name="swap-horizontal" size={16} color={TC.accentText} />
          <Text style={styles.passLeadText}>Pass the Lead to {otherParticipants[0].name}</Text>
        </TouchableOpacity>
      )}

      {isGroup && (
        <Text style={styles.autoNote}>Leadership passes automatically if the leader leaves the call.</Text>
      )}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  sectionLabel: { color: TC.textMuted, fontSize: 11, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.5 },
  personRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: TC.surfaceElevated, borderRadius: 14, padding: 14 },
  avatarCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: TC.surfaceElevated, alignItems: "center", justifyContent: "center" },
  personName: { color: TC.textPrimary, fontSize: 14, fontWeight: "700", fontFamily: "Inter_700Bold" },
  hostTag: { color: TC.accentText, fontSize: 11, fontFamily: "Inter_600SemiBold" },
  personSub: { color: TC.textMuted, fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2, textTransform: "capitalize" },
  removeLink: { color: TC.error!, fontSize: 12, fontWeight: "700", fontFamily: "Inter_700Bold" },
  passLeadBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    borderWidth: 1, borderColor: TC.accentText, borderRadius: 10, paddingVertical: 12, marginTop: 4,
  },
  passLeadText: { color: TC.accentText, fontSize: 13, fontWeight: "700", fontFamily: "Inter_700Bold" },
  autoNote: { color: TC.textMuted, fontSize: 11, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 4 },
}));