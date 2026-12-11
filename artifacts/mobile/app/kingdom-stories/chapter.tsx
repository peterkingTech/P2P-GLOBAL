import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, Platform, KeyboardAvoidingView, Animated, Modal } from "react-native";
import { Stack, useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import type { AppColors } from "@/constants/themes";
import { baseContentLanguage, getKingdomStory, finishKingdomStoryChapter, markStoryOpened, getKingdomStoryMediaSignedUrl, type KingdomStory, type KingdomStoryChapter } from "@/lib/kingdomStoriesApi";
import { SCRIPTURE_FONT } from "@/lib/bibleReaderApi";
import { paragraphs, paragraphKind, illustrationSlots, lockedMessage, STATE_LABEL, chapterListenSections } from "@/lib/storybook";
import ListenPlayer, { ListenButton } from "@/components/listen/ListenPlayer";
import { listen, spokenLabels, useListenOwner, useListenState, type ListenContent } from "@/lib/listen";
import { loadNarration, type RecordedNarration } from "@/lib/listen/narration";
import { usePerfVisit } from "@/lib/perf";
import { loadCached, peekCached, qk } from "@/lib/query";
import { checkTitle, COMPREHENSIVE_CHECK } from "@/lib/terminology";
import StoryImage from "@/components/kingdom-stories/StoryImage";
import { ScriptureChips, ScriptureText } from "@/components/kingdom-stories/ScriptureLinks";
import { useReadingScale } from "@/components/kingdom-stories/useReadingScale";
import { useReadingPosition } from "@/components/kingdom-stories/useReadingPosition";
import { usePageTurn } from "@/components/kingdom-stories/usePageTurn";
// The Core Curriculum answer card: persisted drafts, text/audio/video,
// submission and peer-review status — reused, not re-implemented.
import { QuestionResponseCard } from "@/app/lesson/[id]";
import { SavedReflectionShare } from "@/components/reflections/ReflectionShareChoice";
import { AppButton, IconButton } from "@/components/ui";
import SharedStudySheet from "@/components/study/SharedStudySheet";
import { showAlert } from "@/lib/alerts";
import { useCurrentStory, storyStartGate } from "@/lib/storyGate";

// One chapter of a Kingdom Story, read like a page of an illustrated book.
// Order: opening illustration, title, Scripture, the narrative (further
// illustrations placed through it), "Lessons on This Chapter", Reflection
// (private), the Comprehensive Check (reviewed by a fellow peer), what is
// still needed, then previous / contents / next. Locked chapters never arrive
// here with their text — the server withholds it.
//
// Page turns: Previous / Next / the chapter list change the chapter IN PLACE
// (no remount, no story refetch): the story stays loaded, each chapter keeps
// its own reading position (useReadingPosition), private drafts stay in the
// answer cards, and a light page-turn plays unless Reduce Motion is on
// (usePageTurn). Navigation is buttons only, so vertical scrolling and text
// selection are never captured by a swipe. The Bible reader is separate.

// What each part of the account rests on, kept apart (never blended into one claim).
const EVIDENCE: { key: keyof KingdomStoryChapter["evidence"]; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { key: "documented", label: "Documented history", icon: "document-text-outline" },
  { key: "testimony", label: "Testimony", icon: "chatbubble-ellipses-outline" },
  { key: "tradition", label: "Tradition", icon: "library-outline" },
  { key: "disputed", label: "Disputed or uncertain", icon: "help-circle-outline" },
];

type Sub = Awaited<ReturnType<ReturnType<typeof useData>["getQuestionSubmissionsForLesson"]>>[number];


export default function KingdomStoryChapterScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors: c } = useTheme();
  const { getQuestionSubmissionsForLesson, getAssignmentQuestionSubmissionsForLesson } = useData();
  // Opened by chapter id (from the book) or by its lesson id (from generic learning screens).
  const { id, chapter: chapterParam, lesson: lessonParam } = useLocalSearchParams<{ id: string; chapter?: string; lesson?: string }>();
  const [chapterId, setChapterId] = useState<string | undefined>(chapterParam);
  const [studyOpen, setStudyOpen] = useState(false);
  useEffect(() => { setChapterId(chapterParam); }, [chapterParam]);
  const reading = useReadingScale();
  const s = useMemo(() => makeStyles(c, reading.scale), [c, reading.scale]);

  // The reader's content language: approved translations of the chapters come back in it (API).
  const { profile } = useAuth();
  const lang = baseContentLanguage(profile?.contentLanguage);
  // The story is shared with the story page (lib/query): opening a chapter from it shows at once.
  const [story, setStory] = useState<KingdomStory | null>(() => (id ? peekCached<KingdomStory>(qk.story(id, lang)) ?? null : null));
  const [loading, setLoading] = useState(() => !(id && peekCached(qk.story(id, lang))));
  const [error, setError] = useState<string | null>(null);
  const [reflSubs, setReflSubs] = useState<Map<string, Sub>>(new Map());
  const [checkSubs, setCheckSubs] = useState<Map<string, Sub>>(new Map());
  const [finishing, setFinishing] = useState(false);
  const position = useReadingPosition(chapterId, !!story);

  // The story (all chapters and their learning states) — on focus and after
  // finishing a chapter; NOT on every page turn.
  const chapterRef = React.useRef(chapterId);
  chapterRef.current = chapterId;
  // fresh: after finishing a chapter or answering (the learning states changed); otherwise
  // reuse a copy under 30 s old (coming back from the Bible, page turns, the story page).
  const load = useCallback(async (fresh = false) => {
    if (!id) return;
    try {
      const st = await loadCached(qk.story(id, lang), () => getKingdomStory(id, lang), { maxAgeMs: 30_000, fresh });
      setStory(st);
      setError(null);
      const cur = chapterRef.current;
      const ch = st.chapters?.find((x) => x.id === cur) ?? (lessonParam ? st.chapters?.find((x) => (x.lessonId ?? x.learning?.lessonId) === lessonParam) : undefined);
      if (ch && ch.id !== cur) setChapterId(ch.id);
    } catch (e: any) {
      setError(e?.message ?? "Couldn't open this chapter.");
    } finally {
      setLoading(false);
    }
  }, [id, lessonParam, lang]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // One story at a time (owner 2026-12-11): a chapter link (notification, share, old bookmark) can't START a second
  // story while another is unfinished — the story page then explains and offers the current story. Stories already
  // begun, and editors' previews, open as always.
  const { current: currentStory } = useCurrentStory();
  useEffect(() => {
    if (!story || story.status !== "published" || !currentStory) return;
    if (!storyStartGate(story.id, !!story.progress?.started || !!story.progress?.finished, currentStory).allowed) {
      router.replace({ pathname: "/kingdom-stories/[id]", params: { id: story.id } } as any);
    }
  }, [story, currentStory]); // eslint-disable-line react-hooks/exhaustive-deps

  // Per chapter: the resume point (never progress) and this reader's own answers.
  const loadedCh = story?.chapters?.find((x) => x.id === chapterId);
  const chLesson = loadedCh?.learning?.lessonId ?? null;
  const chState = loadedCh?.learning?.state ?? null;
  const loadAnswers = useCallback(async () => {
    if (!chLesson || chState === "locked" || chState === "preview") { setReflSubs(new Map()); setCheckSubs(new Map()); return; }
    const [r, a] = await Promise.all([getQuestionSubmissionsForLesson(chLesson), getAssignmentQuestionSubmissionsForLesson(chLesson)]);
    setReflSubs(new Map(r.map((x) => [x.questionId, x])));
    setCheckSubs(new Map(a.map((x) => [x.questionId, x])));
  }, [chLesson, chState, getQuestionSubmissionsForLesson, getAssignmentQuestionSubmissionsForLesson]);
  useEffect(() => { void loadAnswers().catch(() => {}); }, [loadAnswers]);
  useEffect(() => {
    if (story && loadedCh && story.status === "published" && loadedCh.learning?.state !== "locked") markStoryOpened(story.id, loadedCh.id);
  }, [story?.id, story?.status, loadedCh?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const reloadAll = useCallback(async () => { await load(true); await loadAnswers().catch(() => {}); }, [load, loadAnswers]);
  const pageTurn = usePageTurn();
  const [chaptersOpen, setChaptersOpen] = useState(false);

  const chapters = useMemo(() => [...(story?.chapters ?? [])].sort((a, b) => a.chapterNumber - b.chapterNumber), [story]);
  const index = chapters.findIndex((x) => x.id === chapterId);
  const ch: KingdomStoryChapter | undefined = chapters[index];
  usePerfVisit("story.chapter", "Story chapter", chapterId, !!ch);
  const prev = index > 0 ? chapters[index - 1] : null;
  const next = index >= 0 && index < chapters.length - 1 ? chapters[index + 1] : null;

  const go = (target: KingdomStoryChapter) => {
    if (target.learning?.state === "locked") return showAlert(`Chapter ${target.chapterNumber} is locked`, lockedMessage(chapters, target.id));
    if (target.id === chapterId) return;
    const forward = target.chapterNumber > (ch?.chapterNumber ?? 0);
    pageTurn.turn(forward ? "next" : "prev");
    setChapterId(target.id);
    // Keep the address in step (back/refresh/share) without remounting the reader.
    router.setParams({ chapter: target.id } as any);
  };
  const toContents = () => (router.canGoBack() ? router.back() : router.replace(`/kingdom-stories/${id}` as any));

  // Listen: the shared player reads the chapter as shown (lib/storybook
  // chapterListenSections), including the Reflection and Comprehensive Check
  // questions — never answers. Listening never finishes a chapter: that still
  // takes the normal submission. Previous / next only offer open chapters.
  useListenOwner("story");
  const listenState = useListenState();
  const autoListen = React.useRef(false);
  const mounted = React.useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  // Where this chapter's Personal Reflections / Comprehensive Check sit, for "Continue to …" after listening.
  const sectionY = React.useRef<{ reflection?: number; check?: number }>({});
  const scrollToSection = (key: "reflection" | "check") => {
    const y = sectionY.current[key];
    if (y != null) setTimeout(() => position.ref.current?.scrollTo({ y: Math.max(0, y - 12), animated: true }), 350);
  };
  // The story's cover as the listening artwork (signed URL, like the story page).
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  useEffect(() => {
    const cover = (story?.media ?? []).find((m) => m.mediaType === "image" && (m.isCover || m.role === "cover"));
    if (!cover) { setCoverUrl(null); return; }
    let live = true;
    getKingdomStoryMediaSignedUrl(cover.mediaPath).then((u) => { if (live) setCoverUrl(u ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [story?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The language the chapters actually came back in (a story without a translation stays English).
  const storyLang = story?.contentLanguage ?? "en";
  const listenContent = (target: KingdomStoryChapter): ListenContent | null => {
    if (!story || target.learning?.state === "locked") return null;
    const i = chapters.findIndex((x) => x.id === target.id);
    // Moving on is the listener's choice (a button in the player) — never automatic.
    // It plays directly (works after leaving this screen); if the chapter is still open here, the page follows.
    const link = (to: KingdomStoryChapter | undefined) => to && to.learning?.state !== "locked"
      ? { label: `Chapter ${to.chapterNumber}`, open: () => {
          void withNarration(to).then((next) => { if (next) void listen.play(next, "start", { present: listen.getState().presented }); });
          if (mounted.current) go(to);
        } } : null;
    const hasReflections = (target.learning?.reflectionQuestions?.length ?? 0) > 0 || target.reflections.length > 0;
    const hasCheck = !!target.learning?.check || !!target.assignment?.text;
    return {
      key: `story:${story.id}:${target.id}`,
      route: { pathname: "/kingdom-stories/chapter", params: { id: story.id, chapter: target.id } },
      owner: "story",
      kind: "story",
      highlight: "sentence",
      artwork: coverUrl ? { uri: coverUrl } : null,
      // The chapter's next learning step — on this screen, chosen by the reader.
      completionActions: [
        ...(hasReflections ? [{ label: "Continue to Personal Reflections", icon: "create-outline", open: () => scrollToSection("reflection") }] : []),
        ...(hasCheck ? [{ label: "Continue to Comprehensive Check", icon: "clipboard-outline", open: () => scrollToSection("check") }] : []),
        ...(!hasReflections && !hasCheck ? [{ label: "Return to the chapter", icon: "book-outline", open: () => {} }] : []),
      ],
      title: story.title,
      subtitle: `Chapter ${target.chapterNumber}: ${target.title}`,
      // The chapter's language: the reader's content language where it has been translated, else English.
      language: storyLang,
      // A studio recording when this chapter has one (the questions are still read by the phone's voice).
      narration: narrations.current.get(`${storyLang}:${target.id}`) ?? undefined,
      // The questions exactly as the chapter shows them (before activities are prepared: its own text).
      sections: chapterListenSections(target, {
        reflections: target.learning?.reflectionQuestions?.length ? target.learning.reflectionQuestions : target.reflections.map((q, k) => ({ id: `r${k}`, question: q })),
        check: target.learning?.check
          ? { title: checkTitle(target.learning.check.title), questions: target.learning.check.questions }
          : target.assignment?.text ? { title: COMPREHENSIVE_CHECK, questions: [{ id: "check", question: target.assignment.text }] } : null,
      }, spokenLabels(storyLang), story.title),
      previous: link(chapters[i - 1]),
      next: link(chapters[i + 1]),
    };
  };
  // Studio narration (lib/listen/narration): loaded for this chapter and its neighbours as soon as
  // they're open, so Listen and "next chapter" start in the narrator's voice. If it isn't there
  // within a moment (or the chapter has none), the phone's voice reads as before.
  const narrations = React.useRef(new Map<string, RecordedNarration | null>());
  useEffect(() => {
    if (!story) return;
    for (const t of [prev, ch, next]) {
      if (t && t.learning?.state !== "locked" && !narrations.current.has(`${storyLang}:${t.id}`)) {
        void loadNarration(story.id, t.id, storyLang).then((n) => { narrations.current.set(`${storyLang}:${t.id}`, n); });
      }
    }
  }, [story?.id, ch?.id, storyLang]); // eslint-disable-line react-hooks/exhaustive-deps
  const withNarration = async (target: KingdomStoryChapter): Promise<ListenContent | null> => {
    if (story && !narrations.current.has(`${storyLang}:${target.id}`)) {
      const n = await Promise.race([loadNarration(story.id, target.id, storyLang), new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
      if (n) narrations.current.set(`${storyLang}:${target.id}`, n);
    }
    return listenContent(target);
  };
  useEffect(() => {
    if (!autoListen.current || !ch) return;
    autoListen.current = false;
    void withNarration(ch).then((content) => { if (content) void listen.play(content, "start"); });
  }, [ch?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const listeningHere = !!story && !!ch && listenState.content?.key === `story:${story.id}:${ch.id}` && listenState.status !== "idle";
  const onListen = () => {
    if (!ch) return;
    if (listeningHere) return listen.present();
    void withNarration(ch).then((content) => { if (content) void listen.play(content, "saved"); });
  };

  if (loading && !story) return <View style={[s.screen, s.center]}><Stack.Screen options={{ headerShown: false }} /><ActivityIndicator color={c.accentGreen} /></View>;
  if (error || !story || !ch) {
    return (
      <View style={[s.screen, s.center, { padding: 24 }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text style={s.muted}>{error ?? "This chapter isn't available."}</Text>
        <AppButton label="Back to the story" onPress={toContents} variant="tertiary" style={{ marginTop: 8 }} />
      </View>
    );
  }

  const learning = ch.learning;
  const state = learning?.state ?? "available";
  const preview = state === "preview";
  const images = (story.media ?? []).filter((m) => m.chapterId === ch.id && m.mediaType === "image").sort((a, b) => a.displayOrder - b.displayOrder);
  const paras = paragraphs(ch.narrative);
  const slots = illustrationSlots(paras.length, images.length);
  const check = learning?.check ?? null;
  const reflections = learning?.reflectionQuestions ?? [];

  if (state === "locked") {
    return (
      <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[s.center, { flex: 1, padding: 24, gap: 12 }]}>
          <Ionicons name="lock-closed" size={32} color={c.textMuted} />
          <Text style={s.lockedTitle}>Chapter {ch.chapterNumber}: {ch.title}</Text>
          <Text style={s.mutedCenter}>{lockedMessage(chapters, ch.id)}</Text>
          <AppButton label="Back to contents" onPress={toContents} variant="tertiary" style={{ marginTop: 8 }} />
        </View>
      </View>
    );
  }

  async function finish() {
    if (!story || !ch || finishing) return;
    setFinishing(true);
    try { await finishKingdomStoryChapter(story.id, ch.id); await reloadAll(); }
    catch (e: any) { showAlert("Couldn't finish the chapter", e?.message ?? "Please try again."); }
    finally { setFinishing(false); }
  }

  const doneCount = chapters.filter((x) => x.learning?.state === "completed").length;
  const checkSub = check?.questions[0] ? checkSubs.get(check.questions[0].id) : undefined;
  const statusText = preview ? "Preview: the reflections and Comprehensive Check open for readers once the story is published."
    : state === "completed" ? (next ? `Chapter complete. Chapter ${next.chapterNumber} is open.` : "Chapter complete — you've finished this story.")
    : state === "awaiting_review" ? `Your Comprehensive Check is with a fellow peer for review.${next ? ` Chapter ${next.chapterNumber} is already open.` : ""}`
    : check ? `To open ${next ? `Chapter ${next.chapterNumber}` : "the end of the story"}, submit this chapter's Comprehensive Check.`
    : `When you have read this chapter, mark it finished${next ? ` to open Chapter ${next.chapterNumber}` : ""}.`;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[s.screen, { paddingTop: insets.top + 4 }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={s.header}>
          <IconButton icon="arrow-back" accessibilityLabel="Return to the story" onPress={toContents} color={c.textDark} />
          <TouchableOpacity style={s.headerMid} onPress={() => setChaptersOpen(true)} accessibilityRole="button"
            accessibilityLabel={`Chapter ${ch.chapterNumber} of ${chapters.length}: ${ch.title}. Choose a chapter`}>
            <Text style={s.headerTitle} numberOfLines={1}>{story.title} · {ch.chapterNumber} of {chapters.length}</Text>
            <View style={s.headerChapterRow}>
              <Text style={s.headerChapter} numberOfLines={1}>{ch.title}</Text>
              <Ionicons name="chevron-down" size={14} color={c.textMid} />
            </View>
          </TouchableOpacity>
          <View style={s.sizeRow}>
            <TouchableOpacity onPress={reading.smaller} disabled={!reading.canSmaller} style={[s.iconBtn, !reading.canSmaller && { opacity: 0.35 }]} accessibilityRole="button" accessibilityLabel="Smaller text">
              <Text style={s.sizeSmall}>A</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={reading.larger} disabled={!reading.canLarger} style={[s.iconBtn, !reading.canLarger && { opacity: 0.35 }]} accessibilityRole="button" accessibilityLabel="Larger text">
              <Text style={s.sizeLarge}>A</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={s.progressTrack} accessible accessibilityRole="progressbar"
          accessibilityLabel={`Reading progress: ${doneCount} of ${chapters.length} chapters complete`}
          accessibilityValue={{ min: 0, max: chapters.length, now: doneCount }}>
          <View style={[s.progressFill, { width: `${chapters.length ? Math.round((doneCount / chapters.length) * 100) : 0}%` as any }]} />
        </View>

        <ScrollView ref={position.ref} onScroll={position.onScroll} scrollEventThrottle={100} onContentSizeChange={position.onContentSizeChange}
          contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
          <Animated.View style={[s.page, pageTurn.pageStyle as any]}>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.shade, pageTurn.shadeStyle]} />
            {images[0] ? <StoryImage media={images[0]} /> : null}

            <Text style={s.kicker}>Chapter {ch.chapterNumber}</Text>
            <Text style={s.title} accessibilityRole="header">{ch.title}</Text>
            <View style={s.statePill} accessible accessibilityLabel={`Status: ${STATE_LABEL[state]}`}>
              <Text style={s.statePillText}>{STATE_LABEL[state]}</Text>
            </View>
            <View style={{ marginTop: 12, alignItems: "flex-start" }}>
              <ListenButton onPress={onListen} label={listeningHere ? "Open Read & Listen" : "Listen to this chapter"} />
              <TouchableOpacity onPress={() => setStudyOpen(true)} accessibilityRole="button" accessibilityLabel={`Study chapter ${ch.chapterNumber} together`} style={s.studyLink}>
                <Ionicons name="people-outline" size={16} color={c.accentGreen} />
                <Text style={s.studyLinkText}>Study this chapter together</Text>
              </TouchableOpacity>
              <SharedStudySheet visible={studyOpen} onClose={() => setStudyOpen(false)}
                content={{ type: "kingdom_story", id: story.id, title: `${story.title} — Chapter ${ch.chapterNumber}`, sectionId: ch.id }}
                onStarted={(sid) => { setStudyOpen(false); router.push(`/study-together/${sid}` as any); }} />
            </View>
            {!!ch.scriptureRefs && <View style={{ marginTop: 14 }}><ScriptureChips line={ch.scriptureRefs} /></View>}
            {[ch.dates, ch.places, ch.people].filter(Boolean).map((m, i) => <Text key={i} style={s.meta}>{m}</Text>)}

            <View style={s.narrative}>
              {paras.map((p, i) => {
                // Set by kind (sub-heading, numbered item, bold label, plain) — the words are never changed.
                const pk = paragraphKind(p);
                return (
                <React.Fragment key={i}>
                  {pk.kind === "heading" ? <Text style={s.subheading} accessibilityRole="header">{pk.text}</Text>
                    : pk.kind === "numbered" ? (
                      <View style={s.itemRow}>
                        <Text style={s.itemNum}>{pk.number}.</Text>
                        <ScriptureText text={pk.text} style={[s.paragraph, { flex: 1 }]} />
                      </View>
                    ) : pk.kind === "labelled" ? <ScriptureText text={pk.text} label={`${pk.label}:`} labelStyle={s.label} style={s.paragraph} />
                    : <ScriptureText text={p} style={s.paragraph} />}
                  {slots.map((slot, k) => slot === i ? <View key={k} style={{ marginVertical: 8 }}><StoryImage media={images[k + 1]} /></View> : null)}
                </React.Fragment>
                );
              })}
            </View>

            {EVIDENCE.some((e) => ch.evidence?.[e.key]) && (
              <View style={s.evidenceBox}>
                <Text style={s.evidenceLabel}>What this account rests on</Text>
                {EVIDENCE.filter((e) => ch.evidence?.[e.key]).map((e) => (
                  <View key={e.key} style={s.evidenceRow}>
                    <Ionicons name={e.icon} size={14} color={c.textMuted} style={{ marginTop: 3 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.evidenceKind}>{e.label}</Text>
                      <Text style={s.evidenceText}>{ch.evidence[e.key]}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            <Text style={s.ornament} accessibilityElementsHidden importantForAccessibility="no">❦</Text>

            {ch.lessons.length > 0 && (
              <View style={s.section}>
                <Text style={s.sectionTitle} accessibilityRole="header">Lessons on This Chapter</Text>
                {ch.lessons.map((l, i) => (
                  <View key={i} style={s.lessonRow}>
                    <Text style={s.lessonNum}>{i + 1}</Text>
                    <ScriptureText text={l} style={s.lessonText} />
                  </View>
                ))}
              </View>
            )}

            {reflections.length > 0 && (
              <View style={s.section} onLayout={(e) => { sectionY.current.reflection = e.nativeEvent.layout.y; }}>
                <Text style={s.sectionTitle} accessibilityRole="header">Reflection</Text>
                <View style={s.noteRow}>
                  <Ionicons name="lock-closed-outline" size={13} color={c.textMuted} />
                  <Text style={s.note}>Private — only you can see your reflections unless you choose to share one with a group. Unsent writing is kept as a private draft, on this device and your other devices, until you submit it.</Text>
                </View>
                {preview ? reflections.map((r, i) => <Text key={r.id} style={s.previewQ}>{i + 1}. {r.question}</Text>)
                  : reflections.map((r, i) => (
                    <View key={r.id}>
                      <QuestionResponseCard question={r} questionIndex={i} lessonId={learning!.lessonId!} existingSub={reflSubs.get(r.id)} kind="reflection" onSubmitted={reloadAll} />
                      {/* The writer's own choice to share this reflection with a group (private by default). */}
                      {reflSubs.get(r.id)?.id ? <SavedReflectionShare kind="submission" sourceId={reflSubs.get(r.id)!.id} /> : null}
                    </View>
                  ))}
              </View>
            )}
            {/* A preview before activities are prepared: the chapter's own questions as text. */}
            {preview && !reflections.length && ch.reflections.length > 0 && (
              <View style={s.section}>
                <Text style={s.sectionTitle}>Reflection</Text>
                {ch.reflections.map((r, i) => <Text key={i} style={s.previewQ}>{i + 1}. {r}</Text>)}
              </View>
            )}

            {(check || (preview && (ch.assignment?.text || ch.assignment?.title))) && (
              <View style={s.section} onLayout={(e) => { sectionY.current.check = e.nativeEvent.layout.y; }}>
                <Text style={s.sectionTitle} accessibilityRole="header">{COMPREHENSIVE_CHECK}</Text>
                {check && checkTitle(check.title) !== COMPREHENSIVE_CHECK && <Text style={s.checkTitle}>{checkTitle(check.title)}</Text>}
                {!check && !!ch.assignment?.title && <Text style={s.checkTitle}>{ch.assignment.title}</Text>}
                <View style={s.noteRow}>
                  <Ionicons name="people-outline" size={13} color={c.textMuted} />
                  <Text style={s.note}>A fellow peer who has finished this chapter reads your answer and responds — feedback comes from peers, not from AI. If no one has finished it yet, your answer is accepted so you can keep reading.</Text>
                </View>
                {preview || !check ? <Text style={s.previewQ}>{check?.questions[0]?.question ?? ch.assignment?.text}</Text>
                  : check.questions.map((q, i) => (
                    <QuestionResponseCard key={q.id} question={q} questionIndex={i} lessonId={learning!.lessonId!} existingSub={checkSubs.get(q.id)} kind="assignment" assignmentId={check.assignmentId} onSubmitted={reloadAll}
                      shareContext={{ storyTitle: story.title, chapterLabel: `Chapter ${ch.chapterNumber}: ${ch.title}` }} />
                  ))}
                {!!checkSub && checkSub.evaluationStatus === "approved" && <Text style={s.reviewed}>Reviewed and approved by a fellow peer{checkSub.feedback ? `: “${checkSub.feedback}”` : "."}</Text>}
              </View>
            )}

            {ch.sources.length > 0 && (
              <View style={s.section}>
                <Text style={s.evidenceLabel}>Chapter sources</Text>
                {ch.sources.map((src) => (
                  <View key={src.id} style={s.sourceRow}>
                    <Text style={s.evidenceKind}>{src.title}</Text>
                    {!!(src.publisher || src.citation) && <Text style={s.evidenceText}>{[src.publisher, src.citation].filter(Boolean).join(" · ")}</Text>}
                  </View>
                ))}
              </View>
            )}

            <View style={s.statusBox} accessibilityLiveRegion="polite">
              <Ionicons name={state === "completed" ? "checkmark-circle" : state === "awaiting_review" ? "people" : "flag-outline"} size={18} color={state === "completed" ? c.accentGreen : c.textMid} />
              <Text style={s.statusText}>{statusText}</Text>
            </View>
            {!preview && !check && state !== "completed" && learning?.lessonId && (
              <AppButton label="Finish chapter" onPress={finish} size="lg" disabled={finishing} loading={finishing} style={{ marginTop: 12 }} />
            )}

            <View style={s.navRow}>
              <TouchableOpacity style={[s.navBtn, !prev && { opacity: 0.35 }]} disabled={!prev} onPress={() => prev && go(prev)} accessibilityRole="button" accessibilityLabel={prev ? `Previous: Chapter ${prev.chapterNumber}` : "No previous chapter"}>
                <Ionicons name="chevron-back" size={16} color={c.textDark} /><Text style={s.navText}>Previous</Text>
              </TouchableOpacity>
              <AppButton label="Chapters" onPress={() => setChaptersOpen(true)} variant="outline" icon="list" accessibilityLabel="Choose a chapter" />
              <TouchableOpacity style={[s.navBtn, !next && { opacity: 0.35 }]} disabled={!next} onPress={() => next && go(next)} accessibilityRole="button"
                accessibilityLabel={next ? `Next: Chapter ${next.chapterNumber}${next.learning?.state === "locked" ? ", locked" : ""}` : "No next chapter"}>
                <Text style={s.navText}>Next</Text>
                <Ionicons name={next?.learning?.state === "locked" ? "lock-closed" : "chevron-forward"} size={16} color={c.textDark} />
              </TouchableOpacity>
            </View>
            {chapters.length > 1 && chapters.length <= 30 ? (
              <View style={s.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {chapters.map((x) => <View key={x.id} style={[s.dot, x.learning?.state === "completed" && s.dotDone, x.id === ch.id && s.dotHere]} />)}
              </View>
            ) : null}
            <AppButton label="Return to Story" onPress={toContents} variant="tertiary" style={{ alignSelf: "center", marginTop: 8 }} />
          </Animated.View>
        </ScrollView>
        <ListenPlayer owner="story" bottomInset={insets.bottom} />
      </View>

      <Modal visible={chaptersOpen} transparent animationType="fade" onRequestClose={() => setChaptersOpen(false)}>
        <TouchableOpacity accessibilityRole="button" style={s.overlay} activeOpacity={1} onPress={() => setChaptersOpen(false)} accessibilityLabel="Close chapters">
          <TouchableOpacity activeOpacity={1} style={s.sheet}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle} accessibilityRole="header">Chapters</Text>
              <IconButton icon="close" accessibilityLabel="Close" onPress={() => setChaptersOpen(false)} color={c.textDark} />
            </View>
            <ScrollView>
              {chapters.map((x) => {
                const st = x.learning?.state ?? "available";
                const here = x.id === ch.id;
                return (
                  <TouchableOpacity key={x.id} style={[s.chRow, here && s.chRowHere]} onPress={() => { setChaptersOpen(false); go(x); }}
                    accessibilityRole="button" accessibilityState={{ selected: here, disabled: st === "locked" }}
                    accessibilityLabel={`Chapter ${x.chapterNumber}: ${x.title}. ${STATE_LABEL[st]}`}>
                    <Text style={s.chNum}>{x.chapterNumber}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={s.chTitle} numberOfLines={2}>{x.title}</Text>
                      <Text style={s.chState}>{here ? "Reading now" : STATE_LABEL[st]}</Text>
                    </View>
                    <Ionicons name={st === "locked" ? "lock-closed" : st === "completed" ? "checkmark-circle" : "chevron-forward"} size={18} color={st === "completed" ? c.accentGreen : c.textMuted} />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function makeStyles(c: AppColors, k: number) {
  return StyleSheet.create({
    studyLink: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, alignSelf: "flex-start", paddingVertical: 6 },
    studyLinkText: { fontSize: 14 * k, color: c.accentText!, fontFamily: "Inter_600SemiBold" },
    screen: { flex: 1, backgroundColor: c.lightCream },
    center: { alignItems: "center", justifyContent: "center" },
    muted: { fontSize: 14, color: c.textMuted, fontFamily: "Inter_400Regular" },
    mutedCenter: { fontSize: 15, color: c.textMid, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22 },
    lockedTitle: { fontSize: 20, color: c.textDark, fontFamily: SCRIPTURE_FONT, fontWeight: "700", textAlign: "center" },
    linkText: { color: c.accentText!, fontSize: 15, fontFamily: "Inter_600SemiBold" },
    header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 6, gap: 4 },
    iconBtn: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
    headerMid: { flex: 1, alignItems: "center", minHeight: 44, justifyContent: "center" },
    headerTitle: { textAlign: "center", fontSize: 12, color: c.textMuted, fontFamily: "Inter_600SemiBold" },
    headerChapterRow: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" },
    headerChapter: { flexShrink: 1, fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    progressTrack: { height: 3, backgroundColor: c.progressTrack ?? c.borderBeige, marginTop: 2 },
    progressFill: { height: 3, backgroundColor: c.accentGreen },
    shade: { backgroundColor: "#000", zIndex: 1 },
    dots: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 18 },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.borderBeige },
    dotDone: { backgroundColor: c.lightGreen ?? c.accentGreen },
    dotHere: { backgroundColor: c.accentGreen, width: 18 },
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
    sheet: { maxHeight: "75%", width: "100%", maxWidth: 640, alignSelf: "center", backgroundColor: c.lightCream, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 16 },
    sheetHead: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingTop: 6 },
    sheetTitle: { flex: 1, fontSize: 17, color: c.textDark, fontFamily: "Inter_700Bold" },
    chRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 56 },
    chRowHere: { backgroundColor: c.card },
    chNum: { width: 26, fontSize: 16, color: c.accentText!, fontFamily: SCRIPTURE_FONT, fontWeight: "700", textAlign: "center" },
    chTitle: { fontSize: 15, color: c.textDark, fontFamily: "Inter_500Medium" },
    chState: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_400Regular" },
    sizeRow: { flexDirection: "row" },
    sizeSmall: { fontSize: 14, color: c.textDark, fontFamily: SCRIPTURE_FONT },
    sizeLarge: { fontSize: 20, color: c.textDark, fontFamily: SCRIPTURE_FONT },
    page: { paddingHorizontal: 16, paddingTop: 8, width: "100%", alignSelf: "center" },
    kicker: { marginTop: 20, fontSize: 12, color: c.accentText!, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 1, textAlign: "left" },
    title: { marginTop: 6, fontSize: 26 * k, lineHeight: 32 * k, color: c.textDark, fontFamily: SCRIPTURE_FONT, fontWeight: "700", textAlign: "left" },
    statePill: { alignSelf: "flex-start", marginTop: 10, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    statePillText: { fontSize: 11, color: c.textMid, fontFamily: "Inter_600SemiBold" },
    meta: { marginTop: 6, fontSize: 13, color: c.textMuted, fontFamily: "Inter_500Medium", textAlign: "left" },
    narrative: { marginTop: 20, gap: 16 },
    paragraph: { fontSize: 18 * k, lineHeight: 30 * k, color: c.textDark, fontFamily: SCRIPTURE_FONT, textAlign: "left" },
    subheading: { marginTop: 10, fontSize: 19 * k, lineHeight: 26 * k, color: c.textDark, fontFamily: SCRIPTURE_FONT, fontWeight: "700", textAlign: "left" },
    label: { fontFamily: SCRIPTURE_FONT, fontWeight: "700", color: c.textDark },
    itemRow: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
    itemNum: { minWidth: 22, fontSize: 18 * k, lineHeight: 30 * k, color: c.accentText!, fontFamily: SCRIPTURE_FONT, fontWeight: "700" },
    ornament: { textAlign: "center", fontSize: 22, color: c.textMuted, marginVertical: 26 },
    section: { gap: 12, marginBottom: 28 },
    sectionTitle: { fontSize: 20 * k, color: c.textDark, fontFamily: SCRIPTURE_FONT, fontWeight: "700" },
    lessonRow: { flexDirection: "row", gap: 12 },
    lessonNum: { width: 22, fontSize: 17 * k, lineHeight: 26 * k, color: c.accentText!, fontFamily: SCRIPTURE_FONT, fontWeight: "700" },
    lessonText: { flex: 1, fontSize: 16 * k, lineHeight: 26 * k, color: c.textDark, fontFamily: SCRIPTURE_FONT },
    noteRow: { flexDirection: "row", gap: 6, alignItems: "flex-start" },
    note: { flex: 1, fontSize: 12, lineHeight: 18, color: c.textMuted, fontFamily: "Inter_400Regular" },
    previewQ: { fontSize: 15 * k, lineHeight: 23 * k, color: c.textMid, fontFamily: SCRIPTURE_FONT },
    checkTitle: { fontSize: 16 * k, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    reviewed: { fontSize: 13, color: c.accentText!, fontFamily: "Inter_500Medium" },
    evidenceBox: { marginTop: 24, borderWidth: 1, borderColor: c.borderBeige, borderRadius: 14, padding: 14, gap: 10 },
    evidenceLabel: { fontSize: 12, color: c.textMuted, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.6 },
    evidenceRow: { flexDirection: "row", gap: 8 },
    evidenceKind: { fontSize: 13, color: c.textDark, fontFamily: "Inter_600SemiBold" },
    evidenceText: { fontSize: 14 * k, lineHeight: 21 * k, color: c.textMid, fontFamily: "Inter_400Regular" },
    sourceRow: { paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: c.borderBeige, gap: 2 },
    statusBox: { flexDirection: "row", gap: 10, alignItems: "flex-start", padding: 14, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    statusText: { flex: 1, fontSize: 14, lineHeight: 21, color: c.textDark, fontFamily: "Inter_500Medium" },
    navRow: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginTop: 24 },
    navBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: c.borderBeige },
    navText: { fontSize: 14, color: c.textDark, fontFamily: "Inter_600SemiBold" },
  });
}
