import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, TextInput, RefreshControl } from "react-native";
import { Stack, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { useAuth } from "@/contexts/AuthContext";
import {
  getMyFamilies, createFamily, respondToFamilyInvitation, FAMILY_ROLE_LABELS,
  type MyFamiliesResponse, FamilyApiError,
} from "@/lib/familyApi";
import { AppButton } from "@/components/ui";
import { showAlert } from "@/lib/alerts";
import { EvaluationModePicker, type EvaluationMode } from "@/components/learning/EvaluationModePicker";
import LeadershipTitlePicker from "@/components/leadership/LeadershipTitlePicker";
import { DEFAULT_CREATOR_TITLE, saveCreatorTitle, type TitleChoice } from "@/lib/leadershipApi";
import { IntroVideoGate } from "@/components/introVideo/useIntroVideo";


const ROLE_LABEL = FAMILY_ROLE_LABELS;

// MY FAMILIES — a user may belong to several families at once (a Member of
// one, a Shepherd of another), so this is a list of independent family
// relationships, not one combined family. Tapping a card opens that
// family's own detail screen (app/family/[familyId].tsx); nothing here
// merges data across families.
export default function MyFamiliesScreen() {
  const { colors: c } = useTheme();
  const styles = makeStyles(c);
  const router = useRouter();
  // Root cause of "Couldn't load your families — Unauthorized": this screen
  // previously fired its fetch unconditionally on mount, with no dependency
  // on AuthContext at all. On a fresh app/build launch, this effect could
  // run before Supabase's session restoration had finished, so authedFetch
  // (lib/familyApi.ts) built its request with no session yet and no
  // Authorization header attached, which the server correctly rejects with
  // 401 — every other data loader in this app (DataContext) already gates
  // on the auth context being ready before fetching; this screen was the
  // one place that didn't.
  const { isLoading: authLoading, user } = useAuth();
  // The creator's leadership title (display only — they are still the Family Shepherd).
  const [myTitle, setMyTitle] = useState<TitleChoice | null>(DEFAULT_CREATOR_TITLE.family);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [data, setData] = useState<MyFamiliesResponse | null>(null);
  const [creating, setCreating] = useState(false);
  const [newFamilyName, setNewFamilyName] = useState("");
  // Who evaluates participants in the new family (owner 2026-12-08) — leader-led is today's behaviour.
  const [newEvaluationMode, setNewEvaluationMode] = useState<EvaluationMode>("leader");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoadError(null);
      setData(await getMyFamilies());
    } catch (e: any) {
      const message = e instanceof FamilyApiError && e.status === 401
        ? "Please sign in again to view your Family Circles."
        : e.message ?? "Please try again.";
      setLoadError(message);
      showAlert("Couldn't load your Family Circles", message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return; // wait for session restoration before fetching
    if (!user) { setLoading(false); return; } // genuinely signed out — not this screen's job to redirect
    load();
  }, [authLoading, user, load]);

  async function handleCreateFamily() {
    if (!newFamilyName.trim()) return;
    setCreating(true);
    try {
      const family = await createFamily(newFamilyName.trim(), newEvaluationMode);
      await saveCreatorTitle("family", family.id, user?.id, myTitle);
      setNewFamilyName("");
      setShowCreateForm(false);
      await load();
      router.push({ pathname: "/family/[familyId]", params: { familyId: family.id } } as any);
    } catch (e: any) {
      showAlert("Couldn't create Family Circle", e.message ?? "Please try again.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRespond(invitationId: string, action: "accept" | "decline") {
    try {
      await respondToFamilyInvitation(invitationId, action);
      await load();
    } catch (e: any) {
      showAlert("Couldn't respond", e.message ?? "Please try again.");
    }
  }

  if (loading) {
    return (
      <View style={[styles.screen, { alignItems: "center", justifyContent: "center" }]}>
        <Stack.Screen options={{ title: "Family Circles" }} />
        <ActivityIndicator color={c.primaryGreen} />
      </View>
    );
  }

  const families = data?.families ?? [];
  const pendingInvitations = data?.pendingInvitations ?? [];

  return (
    <>
    <IntroVideoGate id="08" context="family_circle" />
    <View style={styles.screen}>
      <Stack.Screen options={{ title: "Family Circles" }} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={c.primaryGreen} />}
      >
        {pendingInvitations.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>INVITATIONS</Text>
            {pendingInvitations.map((inv) => (
              <View key={inv.id} style={styles.inviteCard}>
                <Text style={styles.inviteText}>You've been invited to join a Family Circle as {ROLE_LABEL[inv.role] ?? inv.role}.</Text>
                <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                  <AppButton label="Decline" onPress={() => handleRespond(inv.id, "decline")} variant="outline" style={{ flex: 1 }} />
                  <AppButton label="Accept" onPress={() => handleRespond(inv.id, "accept")} />
                </View>
              </View>
            ))}
          </View>
        )}

        {families.length > 0 && (
          <View style={{ gap: 10 }}>
            <Text style={styles.sectionTitle}>MY FAMILY CIRCLES</Text>
            {families.map(({ family, myRole, memberCount }) => (
              <TouchableOpacity
                key={family.id}
                style={styles.familyCard}
                onPress={() => router.push({ pathname: "/family/[familyId]", params: { familyId: family.id } } as any)}
                accessibilityRole="button"
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.familyCardName}>{family.name}</Text>
                  <Text style={styles.familyCardSub}>
                    {memberCount} {memberCount === 1 ? "person" : "people"} · {ROLE_LABEL[myRole] ?? myRole}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={c.textMuted} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {families.length === 0 && pendingInvitations.length === 0 && (
          loadError ? (
            // Distinct from the genuine-zero-families empty state below —
            // a failed load must never be presented as "you have no
            // families" (the exact confusable-states bug this screen had).
            <View style={styles.emptyCard}>
              <Ionicons name="alert-circle-outline" size={40} color={c.textMuted} />
              <Text style={styles.emptyTitle}>Couldn't load your Family Circles</Text>
              <Text style={styles.emptyText}>{loadError}</Text>
              <TouchableOpacity accessibilityRole="button" onPress={load} style={{ marginTop: 10 }}>
                <Text style={{ color: c.accentText!, fontWeight: "600" }}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Ionicons name="people-circle-outline" size={40} color={c.primaryGreen} />
              <Text style={styles.emptyTitle}>No Family Circles yet</Text>
              <Text style={styles.emptyText}>Create a Family Circle to gather, study, and pray together.</Text>
            </View>
          )
        )}

        {showCreateForm ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>CREATE A FAMILY CIRCLE</Text>
            <TextInput
              style={styles.input}
              placeholder="Family Circle name (e.g. The Johnsons)"
              placeholderTextColor={c.textMuted}
              value={newFamilyName}
              onChangeText={setNewFamilyName}
            />
            <View style={{ marginTop: 12 }}>
              <LeadershipTitlePicker kind="family" value={myTitle} onChange={setMyTitle} allowClear label="Your leadership title"
                help="How your family will see you. You'll still be the Family Shepherd, whatever title you choose." />
            </View>
            <View style={{ marginTop: 12 }}>
              <EvaluationModePicker mode={newEvaluationMode} canChange group="family" onChange={(m) => setNewEvaluationMode(m)} />
            </View>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
              <AppButton label="Cancel" onPress={() => { setShowCreateForm(false); setNewFamilyName(""); }} variant="outline" style={{ flex: 1 }} />
              <AppButton label="Create" onPress={handleCreateFamily} disabled={creating || !newFamilyName.trim()} loading={creating} />
            </View>
          </View>
        ) : (
          <TouchableOpacity style={styles.addFamilyRow} onPress={() => setShowCreateForm(true)} accessibilityRole="button">
            <Ionicons name="add-circle-outline" size={20} color={c.primaryGreen} />
            <Text style={styles.addFamilyText}>Start another Family Circle</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
    </>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    scroll: { padding: 16, paddingBottom: 40, gap: 14 },

    emptyCard: {
      backgroundColor: c.card, borderRadius: 18, borderWidth: 1, borderColor: c.borderBeige,
      padding: 22, alignItems: "center", gap: 8,
    },
    emptyTitle: { fontSize: 17, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold", marginTop: 4 },
    emptyText: { fontSize: 13, color: c.textMid, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 19 },

    input: {
      width: "100%", backgroundColor: c.lightCream, borderWidth: 1, borderColor: c.borderBeige, borderRadius: 12,
      paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: c.textDark, fontFamily: "Inter_400Regular", marginTop: 10,
    },

    section: {
      backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.borderBeige, padding: 16, gap: 6,
    },
    sectionTitle: { fontSize: 12, fontWeight: "700", color: c.textMuted, fontFamily: "Inter_700Bold", letterSpacing: 0.6, marginBottom: 6 },

    inviteCard: { backgroundColor: c.lightCream, borderRadius: 12, padding: 14, marginBottom: 8 },
    inviteText: { fontSize: 13, color: c.textDark, fontFamily: "Inter_400Regular", lineHeight: 19 },

    familyCard: {
      flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.card, borderRadius: 16,
      borderWidth: 1, borderColor: c.borderBeige, padding: 16,
    },
    familyCardName: { fontSize: 16, fontWeight: "700", color: c.textDark, fontFamily: "Inter_700Bold" },
    familyCardSub: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular", marginTop: 2 },

    addFamilyRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 12 },
    addFamilyText: { fontSize: 14, fontWeight: "600", color: c.primaryText!, fontFamily: "Inter_600SemiBold" },
  });
}
