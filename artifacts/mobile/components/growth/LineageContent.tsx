import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator, Pressable, TextInput, TouchableOpacity } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton } from "@/components/ui";
import { Avatar } from "@/components/Avatar";
import { confirmAction } from "@/lib/alerts";
import { getFlagEmoji } from "@/lib/countryGeo";

/** "🇬🇭 Ghana": only sent when the person shows their country on their profile. */
const place = (country?: string | null) => (country ? `${getFlagEmoji(country)} ${country}` : null);
import {
  changeRelationship, getBranch, getMyLineage, getMyRelationships, makePrimaryMentor, searchLineage, generationLabel,
  type LineagePerson, type MyLineage, type RelationshipCard,
} from "@/lib/genealogyApi";
import { getGrowthJourney, setShareCountryInCollective } from "@/lib/growthApi";

// DISCIPLESHIP LINEAGE (owner 2026-12-19) — the "My Forest" tab of Generational Forest (app/forest.tsx), replacing
// three screens (the old My Forest list, Discipleship lineage, My relationships). The centre is a generations picture like a family-tree pyramid: You (1) at
// the top, then each generation growing from you as a wider row of people with its count. Around it: the
// people who walk with me (with Pause / End / Make primary), the people I guide (each branch opens on a
// tap), search and development history. Forest of Nations is the Global tab; its "count my country" switch is
// CountryToggle below.
// Data: the same endpoints as before — relationships only (never connections, Family or Church). Nothing is
// computed on the phone beyond drawing the counts the server sends.

const STATUS: Record<RelationshipCard["status"], string> = { pending: "Asked — waiting for an answer", active: "Walking together", paused: "Paused", ended: "Ended" };
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const MAX_FIGURES = 240; // a row never draws more figures than this; the count says the rest

/** Row title for generation n (1 = the people I guide). */
const genTitle = (n: number) => (n === 1 ? "Your disciples" : n === 2 ? "Their disciples" : `Generation ${n}`);
/** Figure size shrinks as a row grows, like the picture. */
const figureSize = (people: number) => (people <= 4 ? 30 : people <= 12 ? 24 : people <= 32 ? 18 : people <= 80 ? 14 : 10);

export default function LineageContent({ refreshKey = 0 }: { refreshKey?: number }) {
  const router = useRouter();
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [data, setData] = useState<MyLineage | null>(null);
  const [rels, setRels] = useState<{ mentors: RelationshipCard[]; disciples: RelationshipCard[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LineagePerson[] | null>(null);
  const [showEnded, setShowEnded] = useState(false);

  const load = useCallback(async () => {
    const [a, r] = await Promise.allSettled([getMyLineage(), getMyRelationships()]);
    if (a.status === "fulfilled") { setData(a.value); setError(null); } else setError((a.reason as Error)?.message ?? "Couldn't load your lineage.");
    if (r.status === "fulfilled") setRels(r.value);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { if (refreshKey) load(); }, [refreshKey, load]);

  const runSearch = async (q: string) => {
    setQuery(q);
    if (q.trim().length < 2) { setResults(null); return; }
    try { setResults((await searchLineage(q.trim())).people); } catch { setResults([]); }
  };

  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    setBusy(key); setNotice(null);
    try { await run(); setNotice(done); await load(); } catch (e) { setNotice((e as Error).message); } finally { setBusy(null); }
  };

  /** One relationship with its actions (the server enforces every rule; the other person is told, never my reason). */
  const relCard = (r: RelationshipCard, iAmDisciple: boolean, branch?: LineagePerson) => {
    const who = r.person.name;
    const where = place((branch ?? data?.mentors.find((m) => m.id === r.person.id))?.country);
    return (
      <View key={r.linkId} style={[s.card, r.isPrimary && iAmDisciple && { borderColor: c.accentGreen }]}>
        <View style={s.head}>
          <Avatar photoUrl={r.person.photoUrl} name={who} size={40} />
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{who}</Text>
            <Text style={s.meta}>
              {STATUS[r.status]}{r.isPrimary ? (iAmDisciple ? " · Your primary mentor" : " · You are their primary mentor") : ""}
              {r.status === "ended" && r.endedAt ? ` · ${date(r.endedAt)}` : r.startedAt ? ` · since ${date(r.startedAt)}` : ""}
            </Text>
            {where ? <Text style={s.meta}>{where}</Text> : null}
          </View>
        </View>
        {r.status === "active" || r.status === "paused" ? (
          <View style={s.actions}>
            {iAmDisciple && r.status === "active" && !r.isPrimary ? (
              <AppButton label="Make primary" size="sm" variant="secondary" loading={busy === r.linkId + "p"} onPress={() => act(r.linkId + "p", () => makePrimaryMentor(r.linkId), `${who} is now your primary mentor.`)} />
            ) : null}
            {r.status === "active" ? (
              <AppButton label="Pause" size="sm" variant="tertiary" loading={busy === r.linkId + "pa"}
                onPress={() => confirmAction("Pause this relationship?", `${who} will be told it's paused. You can resume it any time.`, () => act(r.linkId + "pa", () => changeRelationship(r.linkId, "pause"), "Paused."), { confirmLabel: "Pause" })} />
            ) : (
              <AppButton label="Resume" size="sm" variant="secondary" loading={busy === r.linkId + "r"} onPress={() => act(r.linkId + "r", () => changeRelationship(r.linkId, "resume"), "Resumed.")} />
            )}
            <AppButton label="End" size="sm" variant="tertiary" loading={busy === r.linkId + "e"}
              onPress={() => confirmAction("End this relationship?", `${who} will be told it has ended. It stays in your history, and either of you can ask to walk together again later.`, () => act(r.linkId + "e", () => changeRelationship(r.linkId, "end"), "Ended. It stays in your history."), { confirmLabel: "End", destructive: true })} />
          </View>
        ) : null}
        {branch && (branch.disciples ?? 0) > 0 ? <BranchKids p={branch} c={c} s={s} /> : null}
      </View>
    );
  };

  const mentorsNow = rels?.mentors.filter((r) => r.status !== "ended") ?? [];
  const disciplesNow = rels?.disciples.filter((r) => r.status !== "ended") ?? [];
  const ended = [...(rels?.mentors.filter((r) => r.status === "ended") ?? []).map((r) => ({ r, iAmDisciple: true })),
    ...(rels?.disciples.filter((r) => r.status === "ended") ?? []).map((r) => ({ r, iAmDisciple: false }))];

  return (
    <View style={s.content}>
      <Text style={s.lead}>Who walked with you, whom you walk with, and the generations growing from them.</Text>
      {notice ? <Text style={s.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
      {!data && !error ? <ActivityIndicator color={c.accentGreen} style={{ marginTop: 24 }} accessibilityLabel="Loading your lineage" /> : null}

      {data ? (
        <>
          {/* ── Who walks with me ── */}
          <Text style={s.section} accessibilityRole="header">Who walks with me</Text>
          {[...data.lineAbove].reverse().map((p, i) => <PersonRow key={"a" + i} p={p} c={c} s={s} detail={`${p.generationsAbove} generations above you`} />)}
          {mentorsNow.length ? mentorsNow.map((r) => relCard(r, true)) : (
            <View style={s.card}>
              <Text style={s.meta}>No Peer Guide yet. A Peer Guide walks with you once you ask and they accept.</Text>
              <View style={s.actions}>
                <AppButton label="Find a Peer Guide" size="sm" onPress={() => router.push("/connect/smart-match" as any)} />
              </View>
            </View>
          )}

          {/* ── The generations picture (You at the top, each generation a wider row) ── */}
          <View style={s.pyramid} accessible accessibilityLabel={`Your lineage. You, then ${data.generations.length ? data.generations.map((g) => `${genTitle(g.generation)}: ${g.people}`).join(", ") : "no disciples yet"}. ${data.totalDescendants} people growing from you.`}>
            <Text style={s.pyramidKicker}>DISCIPLESHIP LINEAGE</Text>
            <View style={s.level}>
              <Text style={s.levelTitle}>You (1)</Text>
              <View style={s.meRing}><Avatar photoUrl={data.me.photoUrl} name={data.me.name} size={46} /></View>
              {data.me.stage || data.me.country ? <Text style={s.meta}>{[data.me.stage?.name, place(data.me.country)].filter(Boolean).join(" · ")}</Text> : null}
            </View>
            {data.generations.map((g) => {
              const size = figureSize(g.people);
              const drawn = Math.min(g.people, MAX_FIGURES);
              return (
                <View key={g.generation} style={s.level}>
                  <Text style={s.levelTitle}>{genTitle(g.generation)} ({g.people.toLocaleString()})</Text>
                  <View style={s.figures}>
                    {Array.from({ length: drawn }).map((_, i) => <Ionicons key={i} name="person" size={size} color={c.textDark} style={{ marginHorizontal: size > 14 ? 1 : 0 }} />)}
                  </View>
                  {g.people > drawn ? <Text style={s.meta}>+{(g.people - drawn).toLocaleString()} more</Text> : null}
                </View>
              );
            })}
            {/* The next generation is always shown, faded, so the picture says where it grows next. */}
            <View style={[s.level, { opacity: 0.45 }]}>
              <Text style={s.levelTitle}>{genTitle(data.generations.length + 1)} (0)</Text>
              <Ionicons name="person-outline" size={26} color={c.textDark} />
              <Text style={[s.meta, { textAlign: "center" }]}>
                {data.generations.length ? "Grows when the people above disciple someone." : "When someone you guide accepts your walk together, they appear here — and the people they go on to disciple."}
              </Text>
            </View>
            {data.totalDescendants ? (
              <Text style={s.pyramidTotal}>{data.totalDescendants.toLocaleString()} {data.totalDescendants === 1 ? "person" : "people"} growing from you across {data.generations.length} {data.generations.length === 1 ? "generation" : "generations"}</Text>
            ) : null}
          </View>

          {/* ── People I'm guiding (actions + their own branch) ── */}
          <Text style={s.section} accessibilityRole="header">People I&apos;m guiding</Text>
          {/* Requests from people who want me to guide them (moved here from My Discipleship Journey, owner 2026-12-19). */}
          <TouchableOpacity accessibilityRole="button" style={s.row} onPress={() => router.push("/peer-guide-requests" as any)}>
            <Ionicons name="people-circle-outline" size={22} color={c.primaryText!} />
            <View style={{ flex: 1 }}>
              <Text style={s.name}>Requests to guide someone</Text>
              <Text style={s.meta}>People who have asked you to walk with them.</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={c.textMuted} />
          </TouchableOpacity>
          {disciplesNow.length ? disciplesNow.map((r) => relCard(r, false, data.disciples.find((p) => p.id === r.person.id))) : <Text style={s.meta}>No one yet.</Text>}

          {ended.length ? (
            <>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showEnded }} onPress={() => setShowEnded((v) => !v)} style={s.disclosure}>
                <Text style={s.disclosureText}>{showEnded ? "Hide ended relationships" : `Ended relationships (${ended.length})`}</Text>
                <Ionicons name={showEnded ? "chevron-up" : "chevron-down"} size={15} color={c.primaryText!} />
              </TouchableOpacity>
              {showEnded ? ended.map(({ r, iAmDisciple }) => relCard(r, iAmDisciple)) : null}
            </>
          ) : null}

          {/* ── Find someone ── */}
          <View style={s.search}>
            <Ionicons name="search" size={18} color={c.textMuted} />
            <TextInput style={s.searchInput} value={query} onChangeText={runSearch} placeholder="Find someone in your lineage" placeholderTextColor={c.textMuted}
              accessibilityLabel="Find someone in your lineage" autoCapitalize="none" autoCorrect={false} />
          </View>
          {results ? (
            <View style={{ gap: 8 }}>
              {!results.length ? <Text style={s.meta}>No one in your lineage matches “{query.trim()}”.</Text> : results.map((p, i) => (
                <PersonRow key={(p.id ?? "p") + i} p={p} c={c} s={s} detail={p.generation ? generationLabel(p.generation, 1).split(" · ")[0] : undefined} />
              ))}
            </View>
          ) : null}

          <AppButton label="My development history" icon="time-outline" variant="secondary"
            onPress={() => router.push("/development-history" as any)} accessibilityLabel="My development history: Peer Guides with stages at each step, contributors and generations" />
        </>
      ) : null}

    </View>
  );
}

/** "Count my country in the Forest of Nations totals" — shown once, in the Global tab of Generational Forest. */
export function CountryToggle() {
  const { colors: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const [share, setShare] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { getGrowthJourney().then((j) => setShare(!!j.shareCountryInCollective), () => {}); }, []);
  if (share === null) return null;
  const toggle = async () => {
    setNote(null);
    try { await setShareCountryInCollective(!share); setShare(!share); setNote(share ? "Your country is no longer counted." : "Your country is now counted in the totals."); }
    catch (e) { setNote((e as Error).message); }
  };
  return (
    <View style={{ gap: 4 }}>
      <TouchableOpacity accessibilityRole="switch" accessibilityState={{ checked: share }} style={s.toggleRow} onPress={toggle}>
        <Ionicons name={share ? "checkbox" : "square-outline"} size={20} color={c.primaryText!} />
        <Text style={[s.meta, { flex: 1 }]}>Count my country in the Forest of Nations totals (only shown for countries with at least 5 people)</Text>
      </TouchableOpacity>
      {note ? <Text style={s.notice} accessibilityLiveRegion="polite">{note}</Text> : null}
    </View>
  );
}

function PersonRow({ p, c, s, detail }: { p: LineagePerson; c: AppColors; s: ReturnType<typeof makeStyles>; detail?: string }) {
  return (
    <View style={s.row} accessible accessibilityLabel={`${p.name}${detail ? `. ${detail}` : ""}${p.stage ? `. ${p.stage.name}` : ""}`}>
      {p.private ? <View style={s.privateDot}><Ionicons name="person" size={18} color={c.textMuted} /></View> : <Avatar photoUrl={p.photoUrl} name={p.name} size={36} />}
      <View style={{ flex: 1 }}>
        <Text style={s.name} numberOfLines={1}>{p.name}</Text>
        <Text style={s.meta} numberOfLines={1}>{[detail, p.stage ? p.stage.name : null, place(p.country), p.status === "paused" ? "Paused" : null].filter(Boolean).join(" · ")}</Text>
      </View>
    </View>
  );
}

/** "Their disciples" under one person I guide — loaded only when opened, so a large lineage never loads at once. */
function BranchKids({ p, c, s }: { p: LineagePerson; c: AppColors; s: ReturnType<typeof makeStyles> }) {
  const [open, setOpen] = useState(false);
  const [kids, setKids] = useState<LineagePerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const toggle = async () => {
    const next = !open; setOpen(next);
    if (next && !kids && p.id) { try { setKids((await getBranch(p.id)).people); setFailed(false); } catch { setFailed(true); } }
  };
  return (
    <View>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={toggle} style={s.disclosure}>
        <Text style={s.disclosureText}>{open ? "Hide" : "Show"} their disciples ({p.disciples})</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={15} color={c.primaryText!} />
      </TouchableOpacity>
      {open ? (failed ? <Text style={s.meta}>Couldn&apos;t open this branch.</Text>
        : !kids ? <ActivityIndicator color={c.accentGreen} style={{ marginVertical: 6 }} />
        : kids.map((k, i) => <Branch key={(k.id ?? "k") + i} p={k} depth={0} c={c} s={s} />)) : null}
    </View>
  );
}

/** One person further down; their own disciples open on a tap (loaded only then). */
function Branch({ p, depth, c, s }: { p: LineagePerson; depth: number; c: AppColors; s: ReturnType<typeof makeStyles> }) {
  const [open, setOpen] = useState(false);
  const [kids, setKids] = useState<LineagePerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const has = (p.disciples ?? 0) > 0 && !!p.id;
  const toggle = async () => {
    if (!has) return;
    const next = !open; setOpen(next);
    if (next && !kids) { try { setKids((await getBranch(p.id!)).people); setFailed(false); } catch { setFailed(true); } }
  };
  return (
    <View style={{ marginLeft: Math.min(depth, 6) * 14 }}>
      <Pressable onPress={toggle} disabled={!has} style={s.row} accessibilityRole={has ? "button" : undefined}
        accessibilityState={has ? { expanded: open } : undefined}
        accessibilityLabel={`${p.name}${p.stage ? `, ${p.stage.name}` : ""}${has ? `, disciples ${p.disciples} ${p.disciples === 1 ? "person" : "people"}` : ""}`}>
        {p.private ? <View style={s.privateDot}><Ionicons name="person" size={18} color={c.textMuted} /></View> : <Avatar photoUrl={p.photoUrl} name={p.name} size={36} />}
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>{p.name}</Text>
          <Text style={s.meta} numberOfLines={1}>
            {[p.stage ? p.stage.name : null, place(p.country), has ? `Disciples ${p.disciples}` : null, p.status === "paused" ? "Paused" : null].filter(Boolean).join(" · ") || " "}
          </Text>
        </View>
        {has ? <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={c.textMuted} /> : null}
      </Pressable>
      {open ? (
        failed ? <Text style={s.meta}>Couldn&apos;t open this branch.</Text>
          : !kids ? <ActivityIndicator color={c.accentGreen} style={{ marginVertical: 6 }} />
          : kids.map((k, i) => <Branch key={(k.id ?? "k") + i} p={k} depth={depth + 1} c={c} s={s} />)
      ) : null}
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    content: { gap: 10 },
    lead: { color: c.textMid, fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 21 },
    notice: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: c.accentText! },
    search: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingHorizontal: 12, borderRadius: 14, backgroundColor: c.card, marginTop: 8 },
    searchInput: { flex: 1, minHeight: 44, color: c.textDark, fontFamily: "Inter_400Regular", fontSize: 15 },
    section: { fontSize: 15, fontFamily: "Inter_700Bold", color: c.textDark, marginTop: 10 },
    card: { padding: 12, borderRadius: 16, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, gap: 10 },
    head: { flexDirection: "row", alignItems: "center", gap: 10 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, marginBottom: 6, minHeight: 56 },
    privateDot: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.borderBeige, alignItems: "center", justifyContent: "center" },
    title: { fontSize: 16, fontFamily: "Inter_700Bold", color: c.textDark },
    name: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: c.textDark },
    meta: { fontSize: 12, fontFamily: "Inter_400Regular", color: c.textMuted, lineHeight: 18 },
    verse: { fontSize: 12.5, fontStyle: "italic", color: c.primaryText!, fontFamily: "Inter_400Regular" },
    error: { color: c.textMid, fontFamily: "Inter_400Regular", fontSize: 13 },
    disclosure: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, alignSelf: "flex-start" },
    disclosureText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: c.primaryText! },
    pyramid: { marginTop: 12, paddingVertical: 16, paddingHorizontal: 12, borderRadius: 18, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, gap: 14, alignItems: "center" },
    pyramidKicker: { fontSize: 10, letterSpacing: 1.5, color: c.amber, fontFamily: "Inter_600SemiBold" },
    pyramidTotal: { fontSize: 13, fontFamily: "Inter_700Bold", color: c.textDark, textAlign: "center", marginTop: 2 },
    level: { alignItems: "center", gap: 6, width: "100%" },
    levelTitle: { fontSize: 13.5, fontFamily: "Inter_700Bold", color: c.textDark, textAlign: "center" },
    meRing: { borderWidth: 2, borderColor: c.accentGreen, borderRadius: 30, padding: 2 },
    figures: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", maxWidth: "100%" },
    collective: { marginTop: 18, padding: 14, borderRadius: 16, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige, gap: 6 },
    collectiveLabel: { fontSize: 10, letterSpacing: 1.5, color: c.amber, fontFamily: "Inter_600SemiBold" },
    stats: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
    stat: { flexGrow: 1, flexBasis: "40%", padding: 10, borderRadius: 12, backgroundColor: c.lightCream, alignItems: "center" },
    statN: { fontSize: 20, fontFamily: "Inter_700Bold", color: c.accentText! },
    statL: { fontSize: 12, fontFamily: "Inter_400Regular", color: c.textMid, textAlign: "center" },
    toggleRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, marginTop: 4 },
  });
}
