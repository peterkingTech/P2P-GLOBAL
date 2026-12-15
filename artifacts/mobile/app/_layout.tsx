// Content-loading measurements (development / measurement builds only) — first, so it sees every request.
import "@/lib/perf";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient, setContentCacheOwner } from "@/lib/query";
import { Stack, useRouter, useSegments, usePathname, useGlobalSearchParams } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import SplashIntro, { splashIntroPending } from "@/components/SplashIntro";
import React, { useEffect, useRef } from "react";
import { Alert, AppState, I18nManager, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

// Real-device forensic fix for the Android 7.1/API 25 (Nox) launch crash
// — see index.js for the actual fix and why it has to live there, not
// here. Calling enableScreens(false) at the top of this file was tried
// first (simpler, more localized) and confirmed via real-device retest
// to NOT resolve the crash: expo-router/entry already finishes
// initializing react-native-screens' native navigator before this
// module is ever evaluated, so the call landed too late to matter.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { registerForPushNotificationsAsync, pathForNotification, registerVoipTokenAsync, setPushRecipient } from "@/lib/push";
import { flushPendingConversationReads } from "@/lib/conversationNotifications";
import { syncStudyReminders } from "@/lib/studyReminders";
import { syncDailyReminders } from "@/lib/dailyReminders";
import WidgetSyncHost from "@/components/widgets/WidgetSyncHost";
import { ListenHost } from "@/components/listen/ListenPlayer";
import { createNotificationTapHandler } from "@/lib/notificationTap";
import {
  callSystemActive, callSystemInstalled, configureCallSystem, flushPendingCallSystemEvents,
  getVoipToken, reportSystemIncomingCall, subscribeCallSystemEvents,
} from "@/lib/callSystem";
import { getApiUrl } from "@/lib/apiUrl";
import Constants from "expo-constants";
import { ACCEPT_ACTION, DECLINE_ACTION, dismissCallNotifications, sweepStaleCallNotifications } from "@/lib/callNotifications";
import { getLaunchNotificationResponse } from "@/lib/launchNotification";
import { supabase } from "@/contexts/AuthContext";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { GrowthToast } from "@/components/GrowthToast";
import { CircleSessionBanner } from "@/components/CircleSessionBanner";
import { FamilyWorshipBanner } from "@/components/FamilyWorshipBanner";
import { MessageBanner } from "@/components/MessageBanner";
import { ModuleCelebrationModal } from "@/components/ModuleCelebrationModal";
import { FruitCelebrationModal } from "@/components/FruitCelebrationModal";
import { CategoryCompletionModal } from "@/components/CategoryCompletionModal";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { AppVersionGate } from "@/components/AppVersionGate";
import { ClientBuildReporter } from "@/components/ClientBuildReporter";
import { DataProvider, useData } from "@/contexts/DataContext";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { PageFrame } from "@/components/PageFrame";
import { getStageFromPoints, stageByName } from "@/constants/stages";
import i18n, { SUPPORTED_LANGUAGES, deviceLanguage, loadLocale, setAppLanguage } from "@/lib/i18n";
import { usePresenceHeartbeat } from "@/lib/presence";
import "@/lib/offline/handlers"; // queued offline changes are sent whichever screen is open

SplashScreen.preventAutoHideAsync();


// Screens inside (auth) that authenticated users are allowed to stay on
// (post-signup setup flows). "goals-onboarding" and "journey" were missing
// here before — an authenticated user landing on either got immediately
// bounced back to /(tabs) by the effect below (isAuthenticated && inAuth &&
// !inSetupFlow), since AUTH_SETUP_SCREENS didn't know about them yet.
// Routes whose screen renders its own header bar (see the Stack below).
const OWN_HEADER_ROUTES = [
  "plan/[id]", "plans/pre-plan-questions",
  "church/create-cohort", "church/grove", "church/join", "church/member-profile", "church/register",
  "church/studies/index", "church/studies/[studyId]",
  "circles/create", "family/studies/[studyId]",
  "missions/create", "missions/reels", "missions/feed", "missions/hub/[area]", "review/index", "announcement/[id]", "announcements", "review/[id]", "missions/map", "missions/field/[slug]", "community-policy",
  "missions/profile/new", "missions/profile/[id]", "missions/post/new", "missions/post/[id]", "missions/post/edit/[id]", "missions/project/new", "missions/project/[id]",
  "missions/manage/[id]", "missions/invitations", "missions/collection/[id]", "missions/focus/[focus]", "missions/go", "missions/learn", "missions/story/[id]",
  "prayer/availability", "prayer/build-confession", "prayer/discover", "prayer/gathering/[id]", "prayer/invitation/[id]",
  "prayer/journal", "prayer/library/index", "prayer/my-prayer", "prayer/paths/index", "prayer/pray-the-word/index",
  "prayer/pray-with-me", "prayer/requests", "prayer/sinners-prayer",
  "prayer/pray-the-word/topics", "prayer/word/[id]", "prayer/word/category/[key]", "prayer/request/new", "prayer/request/[id]",
  "prayer/testimony/feed", "prayer/testimony/record", "prayer/testimony/[id]",
  "bible/index", "bible/search", "bible/library", "bible/versions", "bible/languages", "resources/[scope]/[groupId]",
  "mail/index", "mail/[id]", "mail/compose",
  "groups/create", "groups/[id]", "groups/community/[id]", "groups/invitations", "groups/join",
  "fruit-harvest", "growth-timeline", "my-growth", "growth",
  "plans/index", "plans/learning", "plans/builder", "plans/discover", "plans/group", "plans/together", "study-plan/[id]", "study-plan/session",
  "deep-study/index", "commentaries/index", "commentaries/[id]", "commentaries/read", "study-tools/index", "study-tools/lexicon", "study-tools/word/[strongs]", "dictionary/index", "dictionary/term/[key]", "dictionary/occurrences/[strongs]", "dictionary/article/[id]", "botanical/index",
];

const AUTH_SETUP_SCREENS = new Set(["profile-setup", "intake", "goals-onboarding", "journey", "username-setup"]);

function AuthGate() {
  // Native headers follow the app theme (light/dark) instead of the
  // platform's default white bar above a dark screen.
  const { colors: themeColors } = useTheme();
  const { isAuthenticated, isLoading, profile, isPasswordRecovery, accountStatus } = useAuth();
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();
  // Deep link (lesson/plan/category) opened while signed out — the effect
  // below bounces to onboarding before expo-router can land on that route,
  // so the intended path is saved here and replayed once auth completes.
  const pendingDeepLinkPath = useRef<string | null>(null);

  const RTL_LANGUAGES = new Set(["ar", "he", "fa", "ur"]);

  // The content language’s strings too (Listen’s spoken signposts use them), loaded on demand.
  useEffect(() => { if (profile?.contentLanguage) void loadLocale(profile.contentLanguage); }, [profile?.contentLanguage]);

  useEffect(() => {
    const lang = profile?.appLanguage;
    if (!lang) return;

    if (SUPPORTED_LANGUAGES.includes(lang as any) && i18n.language !== lang) {
      void setAppLanguage(lang);
    }

    // RTL layout — requires an app reload to take effect in React Native.
    // I18nManager.isRTL reflects the PREVIOUS session's setting until reload.
    // On web, I18nManager has no effect on layout direction (CSS handles it),
    // so skip this block entirely to prevent an infinite reload loop.
    if (Platform.OS !== "web") {
      const shouldBeRTL = RTL_LANGUAGES.has(lang);
      if (shouldBeRTL !== I18nManager.isRTL) {
        I18nManager.allowRTL(shouldBeRTL);
        I18nManager.forceRTL(shouldBeRTL);
        Alert.alert(
          shouldBeRTL ? "Right-to-Left Layout" : "Left-to-Right Layout",
          "The app layout direction has changed. Please restart the app to apply the new direction.",
          [{ text: "OK" }]
        );
      }
    }
  }, [profile?.appLanguage]);

  useEffect(() => {
    if (isLoading) return;
    // Forgot Password — a recovery session is a real, authenticated Supabase
    // session (isAuthenticated is true), but the user must land on and stay
    // on reset-password.tsx, not get swept into /(tabs) or the onboarding/
    // journey gates below like a normal login would. isPasswordRecovery is
    // only ever true from the SDK's own PASSWORD_RECOVERY event (see
    // AuthContext), never a guess.
    if (isPasswordRecovery) return;
    const inAuth = segments[0] === "(auth)";
    const screenName = segments[1] as string | undefined;
    const inSetupFlow = inAuth && !!screenName && AUTH_SETUP_SCREENS.has(screenName);
    // All /admin/* routes are guarded by the admin layout which handles
    // its own redirect to /admin/login — the root AuthGate must not
    // intercept them and send the user to onboarding instead.
    const isAdminRoute = segments[0] === "admin";

    if (!isAuthenticated && !inAuth && !isAdminRoute) {
      // Only worth replaying a path that isn't just the default landing
      // screen a fresh, link-free launch would already end up on.
      if (pathname && pathname !== "/" && !pathname.startsWith("/(tabs)")) {
        pendingDeepLinkPath.current = pathname;
      }
      router.replace("/(auth)/onboarding");
      return;
    }
    if (!isAuthenticated || isAdminRoute) return;
    // Wait for the profile fetch to resolve before deciding where an
    // authenticated user belongs — deciding early (while profile is still
    // null) risks a flicker-route to /(tabs) immediately followed by a
    // bounce back into /journey once the real profile arrives.
    if (!profile) return;

    // Account on a break or scheduled for deletion (server-written status, see
    // AuthContext): the only place to go is the paused screen, which offers
    // Reactivate / Keep my account and Sign out. Waits for the status read so
    // an active user never flickers.
    if (!accountStatus) return;
    const onPausedScreen = inAuth && screenName === "account-paused";
    if (accountStatus.status !== "active") {
      if (!onPausedScreen) router.replace("/(auth)/account-paused" as any);
      return;
    }

    // Existing accounts created before the @username system (or accounts an
    // admin has force-flagged via Admin > Usernames) must pick/change a
    // username before doing anything else — checked ahead of the journey
    // gate since it blocks even users who already finished onboarding.
    const onUsernameSetupScreen = inAuth && screenName === "username-setup";
    const needsUsernameSetup = !profile.username || profile.usernameChangeRequired;

    if (needsUsernameSetup && !onUsernameSetupScreen) {
      router.replace("/(auth)/username-setup" as any);
      return;
    }

    const onJourneyScreen = inAuth && screenName === "journey";
    const journeyIncomplete = !profile.onboardingJourneyCompletedAt;

    if (journeyIncomplete && !inSetupFlow && !onJourneyScreen) {
      router.replace("/(auth)/journey" as any);
    } else if (!journeyIncomplete && inAuth && !inSetupFlow) {
      const target = pendingDeepLinkPath.current;
      pendingDeepLinkPath.current = null;
      router.replace((target ?? "/(tabs)") as any);
    }
  }, [isAuthenticated, isLoading, segments, profile, pathname, router, accountStatus]);

  return (
    <Stack
      // Large screens: every screen's content sits in the shared fluid page
      // column (see PageFrame); phones and full-bleed routes are unchanged.
      screenLayout={({ route, children }) => <PageFrame routeName={route.name}>{children}</PageFrame>}
      screenOptions={{
        headerShown: true,
        headerTintColor: themeColors.accentGreen,
        headerTitleStyle: { fontFamily: "Inter_600SemiBold", color: themeColors.textDark },
        headerStyle: { backgroundColor: themeColors.lightCream },
        headerShadowVisible: false,
        // Safety net: a screen that sets no title shows a blank header title
        // instead of Expo Router's fallback, the route name ("plan/[id]").
        title: "",
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      <Stack.Screen name="admin" options={{ headerShown: false }} />
      {/* Screens that draw their own header (back button + title, with
          their own safe-area padding). They predate this Stack — the root
          used to be a header-less <Slot /> — so without this they showed
          the native header too, titled with the route name. */}
      {OWN_HEADER_ROUTES.map((name) => (
        <Stack.Screen key={name} name={name} options={{ headerShown: false }} />
      ))}
      <Stack.Screen name="church/index" options={{ title: "Church" }} />
      <Stack.Screen name="prayer/complete/[id]" options={{ title: "Prayer" }} />
    </Stack>
  );
}

function GrowthCelebrationHost() {
  const {
    toastEvent, celebrationEvent, dismissToastEvent, dismissCelebrationEvent,
    fruitCelebrationQueue, dismissCurrentFruitCelebration,
    categoryCompletionQueue, dismissCurrentCategoryCompletion,
  } = useData();
  const router = useRouter();

  // Fruit celebrations take priority over the growth toast/module modal —
  // they're queued one at a time (see DataContext), so only ever one shows.
  const currentFruitCelebration = fruitCelebrationQueue[0] ?? null;
  const currentCategoryCompletion = categoryCompletionQueue[0] ?? null;

  return (
    <>
      {toastEvent && (
        <GrowthToast label={toastEvent.label} onDismiss={dismissToastEvent} />
      )}
      {celebrationEvent && (
        <ModuleCelebrationModal
          label={celebrationEvent.label.replace(/ completed$/i, "")}
          stage={celebrationEvent.eventType === "stage_reached" ? stageByName(celebrationEvent.label) : undefined}
          onWatchGrowth={() => {
            dismissCelebrationEvent();
            // A new growth stage opens the growth journey; a module opens the Living Tree.
            if (celebrationEvent.eventType === "stage_reached") { router.push("/stages" as any); return; }
            const prevStage = getStageFromPoints(celebrationEvent.scoreBefore);
            router.push({
              pathname: "/living-tree",
              params: { prevStage: String(prevStage) },
            });
          }}
          onDismiss={dismissCelebrationEvent}
        />
      )}
      {currentFruitCelebration && (
        <FruitCelebrationModal
          celebration={currentFruitCelebration}
          onViewFruits={() => {
            dismissCurrentFruitCelebration();
            router.push("/fruit");
          }}
          onContinue={dismissCurrentFruitCelebration}
        />
      )}
      {!currentFruitCelebration && currentCategoryCompletion && (
        <CategoryCompletionModal
          completion={currentCategoryCompletion}
          onContinue={dismissCurrentCategoryCompletion}
        />
      )}
    </>
  );
}

// Incoming call detection — DataContext sets incomingCall the instant a
// p2p_incoming_calls row targeting this user arrives over realtime (see the
// subscription there). This just navigates to the ringing screen, the same
// pattern GrowthCelebrationHost uses for fruit celebrations — it works
// regardless of which screen the user is currently on, since it's mounted
// once at the root alongside the rest of the app.
// Screens that mean "already on (or being rung for) a call". A second
// ordinary call never interrupts one of these — there's no call waiting —
// it's marked "busy" instead, which the caller's screen shows as "Busy".
const BUSY_CALL_PATHS = ["/call/audio", "/call/video", "/call/group", "/call/church", "/call/room", "/call/prayer", "/call/incoming"];

function IncomingCallHost() {
  const { incomingCall, dismissIncomingCall } = useData();
  const router = useRouter();
  const pathname = usePathname();
  const routeParams = useGlobalSearchParams<{ callId?: string }>();
  const shownForCallId = useRef<string | null>(null);

  useEffect(() => {
    if (!incomingCall || shownForCallId.current === incomingCall.callId) return;
    shownForCallId.current = incomingCall.callId;
    // Already on screen for this very call (e.g. opened from its push, then
    // realtime's catch-up read delivered it again) — nothing to do.
    if (routeParams.callId === incomingCall.callId) { dismissIncomingCall(); return; }
    const busy = incomingCall.callType !== "crisis" && BUSY_CALL_PATHS.some((p) => pathname?.startsWith(p));
    if (busy) {
      console.log("CALL INCOMING TRACE: busy, not ringing", { callId: incomingCall.callId, pathname });
      void supabase.from("p2p_incoming_calls")
        .update({ status: "busy", responded_at: new Date().toISOString() })
        .eq("id", incomingCall.callId).eq("status", "ringing")
        .then(() => dismissCallNotifications(incomingCall.callId));
      dismissIncomingCall();
      return;
    }
    // Native phone-call integration (lib/callSystem.ts). iOS always rings
    // through CallKit (its own UI, foreground included). Android rings
    // natively when the app isn't on screen; on screen, the app's ringing
    // screen below shows it and Telecom is only told about it. Crisis calls
    // (can't be declined) and group invitations keep the app's screen.
    if (callSystemActive() && incomingCall.callType !== "crisis" && !incomingCall.invitationId) {
      const info = {
        callId: incomingCall.callId, channelName: incomingCall.channelName, callType: incomingCall.callType,
        callerId: incomingCall.callerId, callerName: incomingCall.callerName,
        conversationId: incomingCall.conversationId, callLogId: incomingCall.callLogId,
        callerPhotoUrl: incomingCall.callerPhotoUrl,
      };
      const ringNatively = Platform.OS === "ios" || AppState.currentState !== "active";
      reportSystemIncomingCall(info, ringNatively);
      if (ringNatively) { dismissIncomingCall(); return; }
    }
    // CALL INCOMING TRACE (automatic-second-call investigation).
    console.log("CALL INCOMING TRACE: IncomingCallHost navigating", {
      callId: incomingCall.callId, channelName: incomingCall.channelName,
      callerId: incomingCall.callerId, timestamp: new Date().toISOString(),
    });
    const navigate = incomingCall.callType === "crisis" ? router.replace : router.push;
    // Crisis calls interrupt whatever the recipient is doing — including an
    // active call screen — by replacing the current route instead of
    // stacking on top of it; every other call type still pushes so the
    // recipient can dismiss back to where they were.
    navigate({
      pathname: "/call/incoming",
      params: {
        callId: incomingCall.callId,
        channelName: incomingCall.channelName,
        callType: incomingCall.callType,
        callerId: incomingCall.callerId,
        callerName: incomingCall.callerName,
        conversationId: incomingCall.conversationId ?? "",
        callLogId: incomingCall.callLogId ?? "",
        invitationId: incomingCall.invitationId ?? "",
        callerPhotoUrl: incomingCall.callerPhotoUrl ?? "",
      },
    } as any);
    dismissIncomingCall();
    // pathname/routeParams are read, not watched: only a newly arriving
    // call is judged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingCall, dismissIncomingCall, router]);

  return null;
}

// Native phone-call integration (lib/callSystem.ts): configures the native
// side, registers the iOS VoIP token, and acts on native call events —
// including ones queued before JS started (Answer tapped on the lock screen
// while the app was launching).
function CallSystemHost() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isAuthenticated || !callSystemInstalled()) return;
    let cancelled = false;
    const apiUrl = getApiUrl();
    const scheme = (Constants.expoConfig?.scheme as string | undefined) || "p2pglobalbiblestudy";
    configureCallSystem(apiUrl, scheme, true);
    // Server switch (NATIVE_CALLS_ANDROID / NATIVE_CALLS_IOS) — off means
    // back to the plain push + in-app ringing path, no new build needed.
    fetch(`${apiUrl}/calls/config`)
      .then((r) => r.json())
      .then((cfg) => {
        if (cancelled) return;
        const flags = cfg?.nativeCallSystem ?? {};
        configureCallSystem(apiUrl, scheme, (Platform.OS === "ios" ? flags.ios : flags.android) !== false);
      })
      .catch(() => { /* keep the default */ });

    const unsubscribe = subscribeCallSystemEvents((event) => {
      switch (event.type) {
        case "answered": {
          // CallKit Answer → the app's ringing screen settles and joins,
          // exactly like an in-app Accept.
          const c = event.call;
          router.replace({
            pathname: "/call/incoming",
            params: {
              callId: c.callId, channelName: c.channelName, callType: c.callType,
              callerId: c.callerId, callerName: c.callerName,
              conversationId: c.conversationId ?? "", callLogId: c.callLogId ?? "",
              callerPhotoUrl: c.callerPhotoUrl ?? "",
              invitationId: "", action: "accept",
            },
          } as any);
          break;
        }
        case "declined":
          // Native already told the server when it had the push's decline
          // token; a call that arrived over realtime has none, so settle it here.
          void supabase.from("p2p_incoming_calls")
            .update({ status: "declined", responded_at: new Date().toISOString() })
            .eq("id", event.callId).eq("status", "ringing");
          break;
        case "callBack":
          router.push({ pathname: "/call/callback", params: { peerId: event.peerId, peerName: event.peerName, callType: event.callType } } as any);
          break;
        case "voipToken":
          void registerVoipTokenAsync(event.token);
          break;
      }
    });
    flushPendingCallSystemEvents();
    const voipToken = getVoipToken();
    if (voipToken) void registerVoipTokenAsync(voipToken);
    return () => { cancelled = true; unsubscribe(); };
  }, [isAuthenticated, router]);

  return null;
}

// Peer Circle "Start Session" invite — unlike IncomingCallHost this doesn't
// auto-navigate (it's not a ringing call), it renders a dismissible banner
// the member can tap to join whenever they're ready.
function CircleSessionBannerHost() {
  const { circleSessionInvite, dismissCircleSessionInvite } = useData();
  const router = useRouter();

  if (!circleSessionInvite) return null;

  return (
    <CircleSessionBanner
      circleName={circleSessionInvite.circleName}
      onPress={() => {
        const invite = circleSessionInvite;
        dismissCircleSessionInvite();
        router.push({
          pathname: "/call/group",
          params: { circleId: invite.circleId, channelName: invite.channelName },
        } as any);
      }}
      onDismiss={dismissCircleSessionInvite}
    />
  );
}

// Family Worship invite — same non-navigating, dismissible-banner pattern
// as CircleSessionBannerHost above.
function FamilyWorshipBannerHost() {
  const { familyWorshipInvite, dismissFamilyWorshipInvite } = useData();
  const router = useRouter();

  if (!familyWorshipInvite) return null;

  return (
    <FamilyWorshipBanner
      hostName={familyWorshipInvite.hostName}
      onPress={() => {
        const invite = familyWorshipInvite;
        dismissFamilyWorshipInvite();
        router.push({
          pathname: "/family/worship/[sessionId]",
          params: { sessionId: invite.sessionId },
        } as any);
      }}
      onDismiss={dismissFamilyWorshipInvite}
    />
  );
}

// The Completion Moment (Prompt 6) — DataContext sets pendingCompletionMoment
// the instant a user's 12th Core Curriculum module is detected complete, but
// navigation must never interrupt a lesson mid-session. This host just waits
// until the user isn't on a lesson screen, then fires the one-time
// navigation and clears the flag so it can't re-fire.
function CompletionMomentHost() {
  const { pendingCompletionMoment, dismissPendingCompletionMoment } = useData();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (!pendingCompletionMoment) return;
    if (segments[0] === "lesson") return; // still mid-lesson — wait for the session to end
    dismissPendingCompletionMoment();
    router.push("/completion" as any);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCompletionMoment, segments]);

  return null;
}

// New message on a conversation the user isn't currently viewing — see
// handleIncomingMessageForBanner in DataContext, same host pattern as
// CircleSessionBannerHost above.
function MessageBannerHost() {
  const { incomingMessageBanner, dismissMessageBanner } = useData();
  const router = useRouter();

  if (!incomingMessageBanner) return null;

  return (
    <MessageBanner
      senderName={incomingMessageBanner.senderName}
      senderPhotoUrl={incomingMessageBanner.senderPhotoUrl}
      senderIsOfficial={incomingMessageBanner.senderIsOfficial}
      senderOfficialType={incomingMessageBanner.senderOfficialType}
      messageBody={incomingMessageBanner.messageBody}
      onPress={() => {
        const conversationId = incomingMessageBanner.conversationId;
        dismissMessageBanner();
        router.push(`/messages/${conversationId}` as any);
      }}
      onDismiss={dismissMessageBanner}
    />
  );
}

// Push notification device registration + tap handling. Registration only
// runs once a real session exists (registering to an anonymous auth.uid()
// would be meaningless); tap routing reuses pathForNotification's narrow
// map — a direct link for message-family types, the Notification Center
// for everything else, letting its existing handlePress logic (already
// built for the in-app row-tap case) do the "is this still valid" checks
// rather than duplicating them here. Cold-start taps (app was fully killed)
// arrive via getLastNotificationResponseAsync; taps while JS is already
// running (foreground or backgrounded-but-alive) arrive via the live
// listener — both funnel through the same handleResponse so a tap is never
// handled twice or missed depending on app state.
function PushNotificationHost() {
  const { isAuthenticated, profile } = useAuth();
  const { markNotificationRead, conversations } = useData();
  const router = useRouter();
  const registeredForUserId = useRef<string | null>(null);

  // Which account this phone is signed in as (pushes for another account aren't shown).
  useEffect(() => { setPushRecipient(isAuthenticated ? profile?.id ?? null : null); }, [isAuthenticated, profile?.id]);
  // Study reminders belong to the signed-in account: signing out clears them;
  // returning to the app re-applies them (e.g. after a time-zone change).
  useEffect(() => {
    const uid = isAuthenticated ? profile?.id ?? null : null;
    void syncStudyReminders(uid);
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") void syncStudyReminders(uid); });
    return () => sub.remove();
  }, [isAuthenticated, profile?.id]);
  // Daily prayer / journal reminders follow the Prayer settings on the profile
  // (and the Discipleship Journal reminder on this phone); signing out clears them.
  // The Daily Word (owner 2026-11-27) is scheduled day by day, so it is also refreshed whenever the app comes back
  // to the front — the next 14 days always carry their own verses.
  const dailyProfileRef = useRef(profile); dailyProfileRef.current = profile;
  useEffect(() => {
    const uid = isAuthenticated ? profile?.id ?? null : null;
    void syncDailyReminders(uid, uid ? profile : null);
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") void syncDailyReminders(uid, uid ? dailyProfileRef.current : null); });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, profile?.id, profile?.morningConfessionEnabled, profile?.morningConfessionTime, profile?.prayerJournalReminderEnabled, profile?.notificationsEnabled]);

  useEffect(() => {
    if (!isAuthenticated || !profile?.id) return;
    if (registeredForUserId.current === profile.id) return;
    registeredForUserId.current = profile.id;
    void registerForPushNotificationsAsync();
  }, [isAuthenticated, profile?.id]);

  // Latest auth/mark-read for the long-lived tap handler (created once).
  const canSyncRef = useRef(false);
  canSyncRef.current = isAuthenticated && !!profile?.id;
  const markReadRef = useRef(markNotificationRead);
  markReadRef.current = markNotificationRead;

  // lib/notificationTap.ts: navigate once per notification, mark ONLY the
  // tapped notification read (deferred until signed in, retried if it
  // fails), and clear the cold-start response so it can't replay.
  const tapHandler = useRef<ReturnType<typeof createNotificationTapHandler> | null>(null);
  if (!tapHandler.current) {
    tapHandler.current = createNotificationTapHandler({
      route: (input) => {
        const notificationType = (input.data?.notificationType as string | undefined) ?? null;
        const callAction = input.actionIdentifier === ACCEPT_ACTION ? "accept"
          : input.actionIdentifier === DECLINE_ACTION ? "decline" : undefined;
        // Incoming-call taps use replace, not push: IncomingCallHost below
        // already navigates to this exact same screen the instant realtime
        // detects the call (foreground/background-but-alive case) — a push
        // tap arriving after that already happened would otherwise stack a
        // second copy of the ringing screen instead of landing on the one
        // already there. Cold start has nothing to replace, so this is a
        // normal first navigation in that case.
        return { path: pathForNotification(notificationType, input.data, callAction), replace: notificationType === "incoming_call" };
      },
      navigate: (path, replace) => { if (replace) router.replace(path as any); else router.push(path as any); },
      markRead: (id) => markReadRef.current(id),
      canSync: () => canSyncRef.current,
      clearLaunchResponse: () => { if (Platform.OS !== "web") void Notifications.clearLastNotificationResponseAsync().catch(() => {}); },
    });
  }

  useEffect(() => {
    function handleResponse(response: Notifications.NotificationResponse) {
      void tapHandler.current!.handle({
        osIdentifier: response.notification.request.identifier,
        data: response.notification.request.content.data as Record<string, unknown> | undefined,
        actionIdentifier: response.actionIdentifier,
      });
    }

    // Native-only API (throws on web) — see lib/launchNotification.ts.
    void getLaunchNotificationResponse(Platform.OS, () => Notifications.getLastNotificationResponseAsync()).then((response) => {
      if (response) handleResponse(response);
    });
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    return () => subscription.remove();
  }, [router]);

  // A tap that arrived before the session was ready (cold start) or whose
  // mark-read failed (offline) is marked once signed in / back in front.
  useEffect(() => {
    if (!isAuthenticated || !profile?.id) return;
    void tapHandler.current?.flushPending();
    void flushPendingConversationReads();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") { void tapHandler.current?.flushPending(); void flushPendingConversationReads(); } });
    return () => sub.remove();
  }, [isAuthenticated, profile?.id]);

  // App-icon badge = unread chat MESSAGES only (the same per-chat counts the
  // Messages tab shows), not muted chats — never Notification Center items
  // (prayer, lessons, circles, system…), which piled up into a misleading
  // number. Cleared on sign-out. Native only. The server sends the same
  // count with each new-message push, so the icon stays right while closed.
  const unreadMessageBadge = conversations.reduce((sum, c) => sum + (c.isMuted ? 0 : c.unreadCount), 0);
  useEffect(() => {
    if (Platform.OS === "web") return;
    void Notifications.setBadgeCountAsync(isAuthenticated ? unreadMessageBadge : 0).catch(() => {});
  }, [unreadMessageBadge, isAuthenticated]);

  // A push can't be withdrawn server-side, so an "Incoming call" entry can
  // outlive its call while the app was backgrounded or closed. Clear any
  // such stale entry on launch and on every return to the foreground.
  useEffect(() => {
    if (!isAuthenticated) return;
    void sweepStaleCallNotifications(supabase);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void sweepStaleCallNotifications(supabase);
    });
    return () => sub.remove();
  }, [isAuthenticated]);

  return null;
}

function PresenceHost() {
  const { isAuthenticated, profile } = useAuth();
  usePresenceHeartbeat(isAuthenticated ? profile?.id : null);
  return null;
}

// Private content (progress, answers, saves) lives in the shared cache only for
// the person it was loaded for: a different user or signing out clears it all —
// memory and the screens saved on the device (lib/query "instant screens").
// Once the saved session has been checked, the signed-in person's saved screens
// are loaded straight away so Plans, Learning, Kingdom School … open instantly.
function ContentCacheGuard() {
  const { user, isLoading } = useAuth();
  React.useEffect(() => {
    if (isLoading) return; // still restoring the session: not "signed out" yet
    void setContentCacheOwner(user?.id ?? null);
  }, [user?.id, isLoading]);
  return null;
}

function RootLayoutNav() {
  return (
    <AuthProvider>
      <DataProvider>
        <AuthGate />
        <GrowthCelebrationHost />
        <IncomingCallHost />
        <CallSystemHost />
        <CircleSessionBannerHost />
        <FamilyWorshipBannerHost />
        <CompletionMomentHost />
        <MessageBannerHost />
        {/* Keeps the home-screen widgets current (no UI). */}
        <WidgetSyncHost />
        {/* Shared content cache: forgotten when the signed-in person changes or signs out. */}
        <ContentCacheGuard />
        {/* Listen: one session for the whole app — floating mini player + Read & Listen screen. */}
        <ListenHost />
        <PushNotificationHost />
        <PresenceHost />
        <ClientBuildReporter />
      </DataProvider>
    </AuthProvider>
  );
}

/** The app's outermost surface follows the chosen theme (true black in Dark, white in White) — it shows around the
 *  content on wide screens and between screens, so it must never stay the old fixed green. */
function ThemedRoot({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.lightCream }}>{children}</GestureHandlerRootView>;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      // On a fresh launch the video intro (components/SplashIntro) takes over from the native
      // splash itself, without a flash; otherwise hide it as before.
      if (!splashIntroPending()) SplashScreen.hideAsync();
      // Safety net: the native splash never outlives a broken intro.
      const t = setTimeout(() => { SplashScreen.hideAsync().catch(() => {}); }, 4000);
      return () => clearTimeout(t);
    }
  }, [fontsLoaded, fontError]);

  // Restore saved app language from AsyncStorage on every launch. With no saved choice yet (first opening), start in
  // the DEVICE's language — not saved, so it follows the device until the person picks a language themselves.
  useEffect(() => {
    AsyncStorage.getItem("@p2p/appLanguage").then((saved) => {
      const lng = saved && SUPPORTED_LANGUAGES.includes(saved as any) ? saved : deviceLanguage();
      if (i18n.language !== lng) void setAppLanguage(lng);
    }).catch(() => { const d = deviceLanguage(); if (i18n.language !== d) void setAppLanguage(d); });
  }, []);

  if (!fontsLoaded && !fontError) return null;

  return (
    <ThemeProvider>
      <SafeAreaProvider>
        <ErrorBoundary
          onError={(error, stackTrace) => {
            // The boundary previously caught render exceptions silently —
            // "Something went wrong" gave no clue which screen or provider
            // threw, or why. This logs the real error/component stack so it
            // shows up in Metro/device logs (and __DEV__'s own error-details
            // modal already surfaces it in the UI); no PII or tokens are
            // logged, just the error message and React's component stack.
            console.error("[ErrorBoundary] Uncaught render error:", error, "\nComponent stack:", stackTrace);
          }}
        >
          <QueryClientProvider client={queryClient}>
            <ThemedRoot>
              <KeyboardProvider>
                {/* Below the server's minimum supported build: update screen
                    instead of the app (migration 186). Never blocks while
                    checking, offline, or when anything is unknown. */}
                <AppVersionGate>
                  <RootLayoutNav />
                </AppVersionGate>
                {/* Fresh launch only: the video intro on top of the app, which starts normally underneath. */}
                <SplashIntro />
              </KeyboardProvider>
            </ThemedRoot>
          </QueryClientProvider>
        </ErrorBoundary>
      </SafeAreaProvider>
    </ThemeProvider>
  );
}
