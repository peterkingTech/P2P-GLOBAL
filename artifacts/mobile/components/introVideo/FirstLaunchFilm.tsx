import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import LanguageFlag from "@/components/language/LanguageFlag";
import { LANGUAGE_DISPLAY, type SupportedLanguage } from "@/lib/i18n";
import IntroVideoPlayer from "@/components/introVideo/IntroVideoPlayer";
import { fetchIntroManifest, loadIntroViews, logIntroEvent, type IntroVideoInfo, type IntroView } from "@/lib/introVideos";

const LOGO = require("@/assets/images/logo.png");
const GOLD = "#E9C27A", CREAM = "#F6F1E7", MUTED = "#BFD3DE";

// First opening of P2P on this phone (brief §3A): choose the app language, then the Movement Film (Video 01) plays
// in full — no skip — before registration. Someone who already has an account can still sign in (they are not new
// to P2P). Watching is remembered on the phone and moved to the account at registration.
// If the film cannot be loaded (offline, or not yet published) registration is not blocked: it is shown next time.
// Fix 2026-12-10 (owner): a tap while the film was still LOADING used to skip it entirely. Now the button waits for the
// film ("Loading the film…"); only a real failure (error or 20 s timeout) offers Try again / Continue without the film.
export default function FirstLaunchFilm({ onLanguagePress, onSignIn, onCreateAccount, picker, children }: { onLanguagePress: () => void; onSignIn: () => void; onCreateAccount?: () => void; picker?: React.ReactNode; children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<"checking" | "welcome" | "playing" | "done">("checking");
  const [video, setVideo] = useState<IntroVideoInfo | null>(null);
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<IntroView | undefined>();
  const lang = (i18n.language || "en") as SupportedLanguage;

  useEffect(() => {
    let off = false;
    loadIntroViews(null).then(({ views }) => {
      if (off) return;
      if (views["01"]?.completedAt) { setState("done"); return; }
      setView(views["01"]); setState("welcome");
    }).catch(() => { if (!off) setState("done"); });
    return () => { off = true; };
  }, []);

  useEffect(() => {
    if (state !== "welcome") return;
    let off = false;
    setLoad("loading"); setVideo(null);
    const timer = setTimeout(() => { if (!off) { off = true; setLoad("failed"); } }, 20_000);
    fetchIntroManifest(lang)
      .then((m) => { if (off) return; clearTimeout(timer); setVideo(m.videos.find((v) => v.id === "01") ?? null); setLoad("ready"); })
      .catch(() => { if (off) return; clearTimeout(timer); setLoad("failed"); });
    return () => { off = true; clearTimeout(timer); };
  }, [state, lang, attempt]);

  if (state === "done") return <>{children}</>;
  if (state === "checking") return <View style={styles.root}><ActivityIndicator color={GOLD} /></View>;

  const begin = () => {
    if (load === "loading") return;                      // still loading: wait, never skip the film by accident
    if (!video?.media) { setState("done"); return; }   // loaded, but this film isn't published yet: never block registration
    logIntroEvent("01", "intro_shown", { context: "first_launch", language: lang });
    setState("playing");
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Image source={LOGO} style={styles.logo} resizeMode="contain" accessibilityIgnoresInvertColors />
      <Text style={styles.kicker}>{t("introVideos.welcomeKicker", "Welcome to P2P Global")}</Text>
      <Text style={styles.title}>{t("introVideos.welcomeTitle", "Before you begin, watch our story")}</Text>
      <Text style={styles.body}>{t("introVideos.welcomeBody", "The Habakkuk 2:14 Movement. It shows why P2P exists and what God is doing through people who learn from someone and help someone grow.")}</Text>

      <Text style={styles.label}>{t("introVideos.chooseLanguage", "Choose your language first")}</Text>
      <Pressable style={styles.lang} onPress={onLanguagePress} accessibilityRole="button" accessibilityLabel={t("introVideos.chooseLanguage", "Choose your language first")}>
        <LanguageFlag language={lang} size={20} />
        <Text style={styles.langText}>{LANGUAGE_DISPLAY[lang]?.native ?? lang}</Text>
        <Ionicons name="chevron-down" size={16} color={MUTED} />
      </Pressable>

      {load === "failed" ? (
        <View style={styles.failBox} accessibilityLiveRegion="polite">
          <Text style={styles.failText}>{t("introVideos.loadFailed", "The film couldn't load. Check your connection and try again.")}</Text>
          <Pressable style={styles.begin} onPress={() => setAttempt((n) => n + 1)} accessibilityRole="button">
            <Ionicons name="refresh" size={18} color="#0B0F0C" />
            <Text style={styles.beginText}>{t("introVideos.tryAgain", "Try again")}</Text>
          </Pressable>
          <Pressable onPress={() => setState("done")} accessibilityRole="button" style={{ padding: 10 }}>
            <Text style={styles.signIn}>{t("introVideos.continueWithout", "Continue without the film")}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable style={[styles.begin, load === "loading" && styles.dim]} onPress={begin} disabled={load === "loading"} accessibilityRole="button"
          accessibilityState={{ disabled: load === "loading", busy: load === "loading" }}>
          {load === "loading" ? <ActivityIndicator size="small" color="#0B0F0C" /> : <Ionicons name="play" size={18} color="#0B0F0C" />}
          <Text style={styles.beginText}>
            {load === "loading" ? t("introVideos.loadingFilm", "Loading the film…")
              : `${view?.position ? t("introVideos.resumeFilm", "Continue the film") : t("introVideos.watchFilm", "Watch the film")}${video ? `  ·  ${Math.max(1, Math.round(video.duration / 60))} min` : ""}`}
          </Text>
        </Pressable>
      )}
      {/* Owner 2026-12-10: a direct way to create an account next to signing in. The film stays available
          (More → About P2P), and this welcome shows again until it has been watched. */}
      {onCreateAccount ? (
        <Pressable onPress={onCreateAccount} accessibilityRole="button" style={styles.create}>
          <Text style={styles.createText}>{t("introVideos.createAccount", "New to P2P? Create your account")}</Text>
        </Pressable>
      ) : null}
      <Pressable onPress={onSignIn} accessibilityRole="button" style={{ padding: 10 }}>
        <Text style={styles.signIn}>{t("introVideos.signIn", "Already have an account? Sign in")}</Text>
      </Pressable>

      <IntroVideoPlayer visible={state === "playing"} video={video} mode="required" context="first_launch" userId={null} view={view}
        onFinished={(r) => {
          if (r.completed) { setState("done"); return; }
          setState("welcome");
          // Back: pick up the saved place so the button reads "Continue the film" and resumes there.
          loadIntroViews(null).then(({ views }) => setView(views["01"])).catch(() => {});
        }} />
      {picker}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#050B08", alignItems: "center", justifyContent: "center", paddingHorizontal: 28, gap: 12 },
  logo: { width: 120, height: 84, marginBottom: 8 },
  kicker: { color: GOLD, fontFamily: "Inter_600SemiBold", fontSize: 12, letterSpacing: 1.6, textTransform: "uppercase" },
  title: { color: CREAM, fontFamily: "Inter_700Bold", fontSize: 24, textAlign: "center", maxWidth: 460 },
  body: { color: MUTED, fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 22, textAlign: "center", maxWidth: 460 },
  label: { color: CREAM, fontFamily: "Inter_600SemiBold", fontSize: 13, marginTop: 14 },
  lang: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 24, borderWidth: 1, borderColor: "rgba(233,194,122,0.45)", backgroundColor: "rgba(233,194,122,0.08)" },
  langText: { color: CREAM, fontFamily: "Inter_600SemiBold", fontSize: 16 },
  begin: { marginTop: 18, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: GOLD, paddingHorizontal: 26, paddingVertical: 14, borderRadius: 28 },
  dim: { opacity: 0.6 },
  beginText: { color: "#0B0F0C", fontFamily: "Inter_700Bold", fontSize: 16 },
  signIn: { color: MUTED, fontFamily: "Inter_500Medium", fontSize: 14, textDecorationLine: "underline" },
  create: { marginTop: 6, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 26, borderWidth: 1, borderColor: "rgba(233,194,122,0.6)" },
  createText: { color: CREAM, fontFamily: "Inter_600SemiBold", fontSize: 15 },
  failBox: { alignItems: "center", gap: 4, marginTop: 6, maxWidth: 460 },
  failText: { color: CREAM, fontFamily: "Inter_500Medium", fontSize: 14, textAlign: "center", lineHeight: 20 },
});
