import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppColors } from "@/constants/themes";
import { AppButton, IconButton } from "@/components/ui";
import { Attribution, SectionTitle, StudyState } from "@/components/study/StudyUI";
import { bookByCode } from "@/lib/bibleReaderApi";
import { commentaryChapter, commentaryIntroduction, studyResources, type CommentaryChapter, type Credit } from "@/lib/deepStudyApi";
import ListenPlayer from "@/components/listen/ListenPlayer";
import { listen, useListenOwner } from "@/lib/listen";
import { commentarySections } from "@/lib/listen/studyContent";
import { HighlightBarHost, useResourceHighlighter, type HighlightSource } from "@/components/study/ResourceHighlighter";
import { commentaryBlockNo, commentaryKey } from "@/lib/resourceHighlights";

// Reading one commentary on one chapter (or its introduction to a book) — the same records Deep Study shows.
// Each section names the verses it covers and can open them in Deep Study.
export default function CommentaryReadScreen() {
  return <HighlightBarHost><CommentaryRead /></HighlightBarHost>;
}

function CommentaryRead() {
  const p = useLocalSearchParams<{ id: string; book: string; chapter?: string; intro?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors: c } = useTheme();
  const { t } = useTranslation();
  const s = useMemo(() => makeStyles(c), [c]);
  const chapter = Number(p.chapter) || 0;
  const intro = p.intro === "1";
  const [d, setD] = useState<(CommentaryChapter | { introduction: string | null; credit: Credit; covered?: boolean; sections?: [] }) | null>(null);
  const [name, setName] = useState<string>("");
  const [direction, setDirection] = useState<"ltr" | "rtl">("ltr");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null); setD(null);
    const job = intro ? commentaryIntroduction(String(p.id), String(p.book)) : commentaryChapter(String(p.id), String(p.book), chapter);
    job.then(setD as never, (e) => setError(e?.message ?? "Couldn't load this commentary."));
    studyResources().then((r) => { const x = r.commentaries.find((y) => y.id === p.id); if (x) { setName(x.name); setDirection(x.direction); } }).catch(() => {});
  }, [p.id, p.book, chapter, intro]);
  useEffect(load, [load]);
  // P2P Listen (the shared player): this chapter, or the book introduction, read aloud in English.
  useListenOwner("commentary");
  const book = bookByCode(String(p.book));
  const onListen = () => {
    if (!d) return;
    const sections = commentarySections({ id: String(p.id), name: name || String(p.id), chapter, attribution: d.credit?.attribution, introduction: d.introduction,
      sections: "sections" in d && d.sections ? d.sections : [] });
    if (!sections.length) return;
    void listen.play({ key: `commentary:${p.id}:${p.book}:${intro ? "intro" : chapter}`, owner: "commentary", kind: "study", title: `${name} · ${book?.name ?? p.book}${intro ? "" : ` ${chapter}`}`,
      subtitle: t("deepStudy.readInEnglish", { defaultValue: "Read in English" }), language: "en", highlight: "sentence", sections,
      route: { pathname: "/commentaries/read", params: { id: String(p.id), book: String(p.book), ...(intro ? { intro: "1" } : { chapter: String(chapter) }) } } }, "saved");
  };
  const paras = (txt: string) => txt.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  // Highlighting (2026-12-01): the same personal highlights as the Bible, on this commentary's paragraphs. Block numbers
  // are shared with Deep Study's Commentaries tab (commentaryBlockNo), so a highlight shows in both places.
  const hlKey = commentaryKey(String(p.id), String(p.book), intro ? "intro" : chapter);
  const source = useMemo<HighlightSource | null>(() => {
    if (!d) return null;
    const blocks = [
      ...(d.introduction ? paras(d.introduction).map((text, i) => ({ no: commentaryBlockNo(null, i), text })) : []),
      ...("sections" in d && d.sections ? d.sections.flatMap((sec) => sec.paragraphs.map((text, i) => ({ no: commentaryBlockNo(sec.start, i), text }))) : []),
    ];
    return { key: hlKey, label: `${name || String(p.id)} · ${book?.name ?? p.book}${intro ? "" : ` ${chapter}`}`, blocks };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, hlKey, name]);
  const scrollRef = useRef<ScrollView>(null);
  const cardY = useRef(new Map<number, number>());   // section start verse (0 = introduction) -> its card's position
  const sources = useMemo(() => (source ? [source] : []), [source]);
  const hl = useResourceHighlighter(sources, {
    onJump: (_k, block) => { const y = cardY.current.get(Math.floor(block / 1000)); if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true }); },
  });
  return (
    <View style={[s.screen, { paddingTop: insets.top + 4 }]}>
      <View style={s.header}>
        <IconButton icon="chevron-back" accessibilityLabel={t("deepStudy.back", { defaultValue: "Back" })} onPress={() => router.back()} color={c.textDark} />
        <View style={{ flex: 1 }}>
          <Text style={s.kicker} numberOfLines={1}>{name}</Text>
          <Text style={s.title} numberOfLines={1} accessibilityRole="header">{book?.name ?? p.book}{intro ? ` · ${t("deepStudy.introduction", { defaultValue: "Introduction" })}` : ` ${chapter}`}</Text>
        </View>
        {!intro ? <IconButton icon="layers-outline" accessibilityLabel={t("deepStudy.studyChapter", { defaultValue: "Study this chapter in Deep Study" })}
          onPress={() => router.push({ pathname: "/deep-study", params: { book: String(p.book), chapter: String(chapter), tab: "commentaries" } } as any)} color={c.textDark} /> : null}
      </View>
      <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 40 }}>
        {!d || error ? <StudyState loading={!d && !error} error={error} onRetry={load} /> : (
          <>
            <StudyState offline={(d as { offline?: boolean }).offline} />
            {d.introduction || ("sections" in d && d.sections?.length) ? (
              <AppButton label={t("deepStudy.listen", { defaultValue: "Listen" })} icon="headset-outline" variant="secondary" size="sm" onPress={onListen} />
            ) : null}
            {"covered" in d && d.covered === false ? <StudyState empty={t("deepStudy.notCovered", { defaultValue: "Doesn't cover this book or chapter." })} /> : null}
            {d.introduction ? (
              <View style={s.card} onLayout={(e) => cardY.current.set(0, e.nativeEvent.layout.y)}>
                {!intro ? <SectionTitle>{t("deepStudy.chapterIntro", { defaultValue: "Chapter introduction" })}</SectionTitle> : null}
                {paras(d.introduction).map((_x, i) => <React.Fragment key={i}>{hl.renderBlock(hlKey, commentaryBlockNo(null, i), [s.text, { writingDirection: direction }])}</React.Fragment>)}
              </View>
            ) : intro ? <StudyState empty={t("deepStudy.noIntro", { defaultValue: "This commentary has no introduction to this book." })} /> : null}
            {"sections" in d && d.sections?.map((sec) => (
              <View key={sec.start} style={s.card} onLayout={(e) => cardY.current.set(sec.start, e.nativeEvent.layout.y)}>
                <SectionTitle>{chapter}:{sec.start}{sec.end && sec.end > sec.start ? `–${sec.end}` : ""}</SectionTitle>
                {sec.paragraphs.map((_x, i) => <React.Fragment key={i}>{hl.renderBlock(hlKey, commentaryBlockNo(sec.start, i), [s.text, { writingDirection: direction }])}</React.Fragment>)}
                <AppButton label={t("deepStudy.studyVerses", { defaultValue: "Study these verses" })} variant="tertiary" size="sm"
                  onPress={() => router.push({ pathname: "/deep-study", params: { book: String(p.book), chapter: String(chapter), v: String(sec.start), ve: String(sec.end ?? sec.start) } } as any)} />
              </View>
            ))}
            <Attribution credit={d.credit} />
          </>
        )}
      </ScrollView>
      <ListenPlayer owner="commentary" bottomInset={insets.bottom} />
    </View>
  );
}

function makeStyles(c: AppColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.lightCream },
    header: { flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 8, paddingBottom: 6 },
    kicker: { fontSize: 11.5, color: c.accentGreen, fontFamily: "Inter_700Bold" },
    title: { fontSize: 17, color: c.textDark, fontFamily: "Inter_700Bold" },
    card: { padding: 14, gap: 8, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.borderBeige },
    text: { fontSize: 15, color: c.textDark, fontFamily: "Inter_400Regular", lineHeight: 23 },
  });
}
