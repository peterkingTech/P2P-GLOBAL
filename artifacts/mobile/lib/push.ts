import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform, AppState } from "react-native";
import { apiFetch } from "@/lib/apiClient";
import { registerNotificationCategories } from "@/lib/notificationCategories";
import { callSystemInstalled } from "@/lib/callSystem";
import { PRAYER_ROUTE } from "@/lib/moreRoutes";

const LAST_TOKEN_KEY = "p2p_last_push_token";

// Foreground behavior: DataContext already drives an in-app banner
// (MessageBannerHost, see app/_layout.tsx) for new messages while the app
// is open, so the OS banner/sound is suppressed whenever the app is
// active -- otherwise a foregrounded user would see the in-app banner AND
// hear/see the system notification for the exact same event. Background
// and killed states have no in-app banner to compete with, so the OS
// notification behaves normally there.
// An incoming call is the one exception to "still list it while open": the
// in-app ringing screen (IncomingCallHost) already handles it, so a tray
// entry would just be a duplicate that outlives the call.
// The account signed in on this phone right now (set by the app shell). A
// push addressed to a DIFFERENT account — an old token of someone who used
// this phone before, still mapped here — is never shown. The server also
// retires such tokens (routes/push.ts); this is the on-device safety net
// while the app is running.
let currentRecipientId: string | null = null;
export function setPushRecipient(userId: string | null) { currentRecipientId = userId; }
// The chat open on screen right now (set by app/messages/[id].tsx): its
// messages are being read live, so no tray entry is added for them.
let openConversationId: string | null = null;
export function setOpenConversation(conversationId: string | null) { openConversationId = conversationId; }
export function isForAnotherAccount(data: Record<string, unknown> | undefined, signedInUserId: string | null): boolean {
  const to = data?.recipientId;
  return typeof to === "string" && !!signedInUserId && to !== signedInUserId;
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    if (isForAnotherAccount(notification.request.content.data as Record<string, unknown> | undefined, currentRecipientId)) {
      return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
    }
    const isForeground = AppState.currentState === "active";
    const d = notification.request.content.data as Record<string, unknown> | undefined;
    if (isForeground && d?.notificationType === "new_message" && openConversationId && d.conversationId === openConversationId) {
      return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
    }
    const isIncomingCall = (notification.request.content.data as Record<string, unknown> | undefined)?.notificationType === "incoming_call";
    return {
      shouldShowBanner: !isForeground,
      shouldShowList: !(isForeground && isIncomingCall),
      shouldPlaySound: !isForeground,
      shouldSetBadge: false,
    };
  },
});

// Accept/Decline buttons (incoming_call) and, on iPhone, the long-press
// message view (p2p_message) — must exist before a push arrives.
void registerNotificationCategories();

export async function registerForPushNotificationsAsync(): Promise<string | null> {
  // Emulators/simulators without real push services (and web) can't get a
  // genuine Expo push token -- Device.isDevice is Expo's own check for
  // this, avoiding a guaranteed-to-fail native call.
  if (!Device.isDevice) return null;

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Default",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    // A separate, MAX-importance channel for incoming calls — the existing
    // "default" channel intentionally stays at DEFAULT importance for
    // everything else (messages, invitations, etc.), matching how every
    // other notification type in this app has always behaved. Only
    // incoming-call pushes (routes/calls.ts's /calls/start,
    // pushDispatch.ts sets channelId: "calls" for notification_type
    // "incoming_call") use this one, so ringing gets a heads-up
    // display/sound/vibration without changing anything else's behavior.
    await Notifications.setNotificationChannelAsync("calls", {
      name: "Incoming calls",
      importance: Notifications.AndroidImportance.MAX,
      sound: "default",
      vibrationPattern: [0, 400, 200, 400],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: false,
    });
  }

  const current = await Notifications.getPermissionsAsync();
  let finalStatus = current.status;
  if (current.status !== "granted") {
    // Never re-prompt after a real denial — canAskAgain is false once the
    // OS has decided the user must go to Settings instead (both Android
    // 13+ and iOS behave this way natively, but this guard also keeps our
    // own call from looking like a repeat nag on platforms/versions where
    // the OS would technically allow asking again).
    if (!current.canAskAgain) return null;
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }
  if (finalStatus !== "granted") return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return null;

  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    // The phone's native APNs/FCM token identifies this physical phone across
    // reinstalls and EAS projects, so the server can retire every other token
    // still delivering here (routes/push.ts). Optional: registration works without it.
    const nativeToken = await Notifications.getDevicePushTokenAsync()
      .then((t) => (typeof t.data === "string" ? t.data : null)).catch(() => null);
    const res = await apiFetch("/push/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token, platform: Platform.OS, deviceId: await getInstallId(),
        ...(nativeToken ? { nativeToken } : {}),
        // Builds with the native call system get silent call-state pushes.
        callSystem: callSystemInstalled(),
      }),
    });
    if (res.ok) await AsyncStorage.setItem(LAST_TOKEN_KEY, token);
    return token;
  } catch (e) {
    console.error("Push registration failed", e);
    return null;
  }
}

const INSTALL_ID_KEY = "p2p_install_id";

/**
 * A stable id for this app install. It ties this device's Expo push token to
 * its iOS VoIP token, so the server skips the ordinary incoming-call push on
 * a device that CallKit is already ringing.
 */
async function getInstallId(): Promise<string> {
  const existing = await AsyncStorage.getItem(INSTALL_ID_KEY);
  if (existing) return existing;
  const id = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
  await AsyncStorage.setItem(INSTALL_ID_KEY, id);
  return id;
}

/** iOS PushKit VoIP token — lets an incoming call ring through CallKit with the app closed. */
export async function registerVoipTokenAsync(token: string): Promise<void> {
  if (Platform.OS !== "ios" || !token) return;
  try {
    // 409 until migration 172 is applied — the server can't store it yet.
    await apiFetch("/push/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, platform: "ios_voip", deviceId: await getInstallId(), callSystem: true }),
    });
  } catch (e) {
    console.warn("VoIP token registration failed", e);
  }
}

// Called on logout, before the session is torn down (needs a valid JWT to
// authorize the unregister call). Reads back whichever token this device
// last successfully registered rather than re-requesting one from the OS —
// cheaper, and correct even if permissions changed since registration.
export async function unregisterCurrentPushToken(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(LAST_TOKEN_KEY);
    if (!token) return;
    await apiFetch("/push/unregister", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    await AsyncStorage.removeItem(LAST_TOKEN_KEY);
  } catch {}
}

// Section 8's deep-link map. Deliberately narrow: only types with a
// destination that can never "expire" (a conversation thread always
// exists) get a direct link. Everything else — Study Together's
// invitation/session family, admin/church events — lands on the
// Notification Center, reusing its existing handlePress logic (which
// already does the "is this session still live" check and falls back
// safely) instead of duplicating that validation here.
export function pathForNotification(
  notificationType: string | null,
  data: Record<string, unknown> | null | undefined,
  // Accept/Decline pressed on an incoming-call notification; the ringing
  // screen runs that action itself once it has confirmed the call is live.
  callAction?: "accept" | "decline",
): string {
  const conversationId = data?.conversationId as string | undefined;
  const contactMessageId = data?.messageId as string | undefined;

  // Personal study reminder (lib/studyReminders) — only to an approved route;
  // opening it never marks anything complete.
  if (notificationType === "study_reminder") {
    const route = typeof data?.route === "string" ? data.route : "";
    return ["/bible", "/plans", "/(tabs)/learn"].includes(route) ? route : "/(tabs)/learn";
  }
  // Scripture listening / memorisation reminder (lib/listeningReminders) — only to the
  // Library, a playlist or the memorisation list; opening it never starts playback.
  if (notificationType === "listening_reminder") {
    const route = typeof data?.route === "string" ? data.route : "";
    return /^\/(library|library\/memorise|scripture-collections\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(route) ? route : "/library";
  }
  // Learning Plan reminder (lib/planReminders) — only to that plan's own screen; opening it never marks anything.
  if (notificationType === "plan_reminder") {
    const route = typeof data?.route === "string" ? data.route : "";
    return /^\/study-plan\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(route) ? route : "/plans";
  }
  // Peer Evaluation Engine (migration 229): straight to the evaluation (ids checked).
  const evaluationId = typeof data?.evaluationId === "string" && /^[0-9a-f-]{36}$/i.test(data.evaluationId) ? data.evaluationId : null;
  const evalAssignmentId = typeof data?.assignmentId === "string" && /^[0-9a-f-]{36}$/i.test(data.assignmentId) ? data.assignmentId : null;
  if (notificationType === "evaluation_invitation") return evalAssignmentId ? `/evaluation/invitation/${evalAssignmentId}` : "/evaluation";
  // A new personal growth stage (the growth engine) → the growth journey; a Peer Guide relationship change → My relationships.
  if (notificationType === "growth_stage_reached") return "/stages";
  if (notificationType === "peer_guide_relationship_changed") return "/relationships";
  if (notificationType === "evaluation_unassigned" || notificationType === "evaluation_escalation") return "/evaluation/admin";
  if (notificationType === "evaluation_reminder" || notificationType === "evaluation_missed_deadline") return evaluationId ? `/evaluation/review/${evaluationId}` : "/evaluation";
  if (notificationType && notificationType.startsWith("evaluation_") && notificationType !== "evaluation_waiting" && notificationType !== "evaluation_resolved") return evaluationId ? `/evaluation/${evaluationId}` : "/evaluation";
  // Daily prayer / journal reminder (lib/dailyReminders) — only to an approved route.
  if (notificationType === "daily_reminder") {
    const route = typeof data?.route === "string" ? data.route : "";
    return ["/prayer/build-confession", "/prayer/journal", "/my-discipleship/journal", "/daily-word"].includes(route) ? route : PRAYER_ROUTE;
  }
  // New encouragement on my prayer request (migration 272) → that request; it re-checks access on open, so a
  // deleted or no-longer-shared request shows "no longer available" instead of its content.
  // Missions network (migrations 274/277): invitations → Invitations; account activity → that account's dashboard;
  // collaboration answers → the post; project answers → the project. Ids are checked; the screens re-check access.
  const missionId = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  if (notificationType === "mission_admin_invite" || notificationType === "mission_collab_invite" || notificationType === "mission_project_invite") return "/missions/invitations";
  if (notificationType === "mission_admin_update" || notificationType === "mission_account_activity") {
    const pid = missionId(data?.profileId);
    return pid ? `/missions/manage/${pid}` : "/missions/invitations";
  }
  // Content Review Portal: reviewers go to the review; admins (accepted / declined / feedback / finished) to the admin page.
  if (notificationType === "content_review_invite" || notificationType === "content_review_update" || notificationType === "content_review_closed") { const id = missionId(data?.reviewId); return id ? `/review/${id}` : "/review"; }
  if (["content_review_accepted", "content_review_declined", "content_review_feedback", "content_review_completed"].includes(notificationType ?? "")) { const id = missionId(data?.reviewId); return id ? `/admin/content-review/${id}` : "/admin/content-reviews"; }
  // Official P2P announcements (brief 2026-12-15): open the full announcement.
  if (notificationType === "p2p_announcement" || notificationType === "p2p_service_notice") { const id = missionId(data?.broadcastId); return id ? `/announcement/${id}` : "/notifications"; }
  if (notificationType === "mission_new_post") { const id = missionId(data?.postId); return id ? `/missions/post/${id}` : "/(tabs)/more?section=missions"; }
  if (notificationType === "mission_collab_update") { const id = missionId(data?.postId); return id ? `/missions/post/${id}` : "/missions/invitations"; }
  if (notificationType === "mission_project_update") { const id = missionId(data?.projectId); return id ? `/missions/project/${id}` : "/missions/invitations"; }
  if (notificationType === "prayer_request_comment") {
    const postId = typeof data?.postId === "string" && /^[0-9a-f-]{36}$/i.test(data.postId) ? data.postId : null;
    return postId ? `/prayer/request/${postId}` : PRAYER_ROUTE;
  }
  if ((notificationType === "new_message" || notificationType === "official_message_received") && conversationId) {
    return `/messages/${conversationId}`;
  }
  // P2P Mail and private Groups / Communities (migrations 244–245). Ids are checked before routing.
  const uuidOf = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  if (notificationType === "p2p_mail" || notificationType === "official_mail") {
    const threadId = uuidOf(data?.threadId);
    return threadId ? `/mail/${threadId}` : "/(tabs)/messages?section=mail";
  }
  if (notificationType === "group_added") {
    const gid = uuidOf(data?.conversationId);
    return gid ? `/messages/${gid}` : "/(tabs)/messages?section=groups";
  }
  if (notificationType === "group_invitation" || notificationType === "community_invitation") return "/groups/invitations";
  if (notificationType === "community_added") {
    const cid = uuidOf(data?.communityId);
    return cid ? `/groups/community/${cid}` : "/(tabs)/messages?section=groups";
  }
  if (notificationType === "contact_message_replied" && contactMessageId) {
    return `/messages/contact-thread/${contactMessageId}`;
  }
  // Incoming call — /calls/start (calls.ts) writes this notification's data
  // payload as the exact same field set IncomingCallHost (app/_layout.tsx)
  // passes to /call/incoming when it detects the call over realtime, so a
  // background/killed-app push tap reconstructs the identical ringing
  // screen a foreground user would already be looking at. call/incoming.tsx
  // itself decides whether the call is still live (a stale/answered/
  // declined/expired call is handled there, same as the realtime path) —
  // this function only routes, it never assumes the call is still ringing.
  if (notificationType === "incoming_call" && data?.callId) {
    const p = new URLSearchParams({
      callId: String(data.callId ?? ""), channelName: String(data.channelName ?? ""),
      callType: String(data.callType ?? "audio"), callerId: String(data.callerId ?? ""),
      callerName: String(data.callerName ?? ""), conversationId: String(data.conversationId ?? ""),
      callLogId: String(data.callLogId ?? ""), invitationId: String(data.invitationId ?? ""),
      callerPhotoUrl: String(data.callerPhotoUrl ?? ""),
    });
    if (callAction) p.set("action", callAction);
    return `/call/incoming?${p.toString()}`;
  }
  // Family Circle invite links (migration 192): a join request opens the
  // members screen where managers approve; an approval opens the family.
  const familyId = typeof data?.familyId === "string" && /^[0-9a-f-]{36}$/i.test(data.familyId) ? data.familyId : null;
  if (notificationType === "family_join_request" && familyId) return `/family/members?familyId=${familyId}`;
  if (notificationType === "family_join_approved" && familyId) return `/family/${familyId}`;
  // Custom lesson assignment reviewed / returned → that assignment.
  const assignmentId = typeof data?.assignmentId === "string" && /^[0-9a-f-]{36}$/i.test(data.assignmentId) ? data.assignmentId : null;
  const workScope = data?.scope === "family" || data?.scope === "church" ? data.scope : null;
  if (notificationType === "assignment_reviewed" && assignmentId && workScope) return `/learning/assignment/${assignmentId}?s=${workScope}`;
  // Study Together shared study (migration 216): invitation / accepted /
  // declined / group study started → that study (the screen re-checks access).
  const studyId = typeof data?.studyId === "string" && /^[0-9a-f-]{36}$/i.test(data.studyId) ? data.studyId : null;
  if (notificationType?.startsWith("shared_study_") && studyId) return `/study-together/${studyId}`;
  const collectionId = typeof data?.collectionId === "string" && /^[0-9a-f-]{36}$/i.test(data.collectionId) ? data.collectionId : null;
  if (notificationType === "scripture_collection_shared" || notificationType === "scripture_collection_updated") return collectionId ? `/scripture-collections/${collectionId}` : "/library";
  // Missed call — the thread holds the missed-call card (tap to call back);
  // history covers a call with no conversation.
  if (notificationType === "missed_call") {
    return conversationId ? `/messages/${conversationId}` : "/call/history";
  }
  return "/notifications";
}