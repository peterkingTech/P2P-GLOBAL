import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Ionicons } from "@expo/vector-icons";
import { DISCOVER_ROUTE } from "@/lib/moreRoutes";

// "How to use P2P" — a reopenable, step-by-step guide. Progress is stored
// per user on this device (AsyncStorage, same as other per-user UI state).

export type GetStartedStepId =
  | "learn" | "peer-evaluation" | "together"
  // Earlier guide steps (before 2026-12-21) — kept so saved progress still counts.
  | "understand" | "learning-path" | "bible" | "plans" | "connect" | "learn-together" | "pray" | "growth" | "help-grow" | "discover";

export interface GetStartedStep {
  id: GetStartedStepId;
  number: number;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  summary: string;
  points: string[];
  /** Where "Open" takes the user. Omitted when the step is read-only. */
  route?: string;
  actionLabel?: string;
  /**
   * When set, the step is finished only by ticking this statement (the participant confirms they
   * understood) — never by opening the route, and never inferred from activity.
   */
  acknowledgement?: string;
  /** Show whether the service behind this step is running (peer evaluation readiness). */
  showsServiceStatus?: boolean;
}

// Simplification 2026-12-21 (owner: "build phase 1, 2 and 3"): the guide is THREE steps instead of eleven. Learn and
// grow (Kingdom School, the Bible, plans, how growth works) · Learn together, help others grow (peer evaluation, still
// finished only by its acknowledgement) · Grow together (peers, groups, prayer, inviting). The earlier step ids stay in
// the type so progress people already saved still counts (see completedFromEarlier). New ids get new translation keys.
export const GET_STARTED_STEPS: GetStartedStep[] = [
  {
    id: "learn", number: 1, title: "Learn and grow", icon: "book-outline",
    summary: "Everyone is learning from someone and helping someone grow. Start with Kingdom School and the Bible.",
    points: [
      "Kingdom School walks you through the Bible step by step, at your own pace. Your reflections stay private.",
      "The Bible tab: read, listen, compare translations and study deeper.",
      "P2P Plans organise what you want to study — pausing never loses your place.",
      "Your growth stage moves forward through verified learning, application and service — never by points. My Growth shows what is next.",
    ],
    route: "/kingdom-school", actionLabel: "Open Kingdom School",
  },
  {
    // Peer evaluation: there is no sign-up and no volunteer list. Passing a resource through an
    // independent evaluation is what qualifies someone, for that exact resource only.
    id: "peer-evaluation", number: 2, title: "Learn Together. Help Others Grow.", icon: "people-circle-outline",
    summary: "How peer evaluation works — and how you'll be invited to help.",
    points: [
      "You learn through Kingdom School, Kingdom Stories, reading plans and other P2P resources.",
      "When you finish a Comprehensive Check, a peer who has already passed that same resource evaluates it.",
      "When your own work on a resource is approved by an independent peer, you automatically become able to evaluate others on that exact resource.",
      "You will only ever be invited for resources you have passed yourself — never for anything else.",
      "There is nothing to register for and no volunteer sign-up. Invitations come to you when someone needs a peer for a resource you passed.",
      "You never evaluate your own work, and you keep learning while you help others grow.",
    ],
    route: "/evaluation", actionLabel: "Open My Evaluations",
    acknowledgement: "I understand how peer evaluation works",
    showsServiceStatus: true,
  },
  {
    id: "together", number: 3, title: "Grow together", icon: "people-outline",
    summary: "Find people to grow with, pray together, and help someone else grow.",
    points: [
      "Discover (in More) helps you find peers, groups and your church.",
      "Messages keeps your conversations; you can call from any chat.",
      "Prayer (in More): bring requests, pray for others and share what God has done.",
      "Invite someone who could grow with you — your phone can help someone grow.",
    ],
    route: DISCOVER_ROUTE, actionLabel: "Open Discover",
  },
];

const keyFor = (userId: string) => `getStarted:${userId}`;

// ── The introduction after onboarding, and "what's new" (2026-11-18) ───────────
/** Raise when significant new features are added to the guide; list them in WHATS_NEW. */
export const GUIDE_VERSION = 2;
/** The guide steps that are new in each version — shown once to people who saw an earlier version. */
export const WHATS_NEW: Record<number, GetStartedStepId[]> = { 2: ["learn"] };
const introKey = (userId: string) => `getStarted:intro:${userId}`;
/** The guide version this person last saw as an introduction (0 = never). */
export async function loadIntroSeen(userId: string): Promise<number> {
  try { return Number(await AsyncStorage.getItem(introKey(userId))) || 0; } catch { return 0; }
}
export async function markIntroSeen(userId: string, version = GUIDE_VERSION): Promise<void> {
  try { await AsyncStorage.setItem(introKey(userId), String(version)); } catch {}
}
/** New steps to point out to someone who last saw version `seen` (never on a first introduction). */
export function whatsNewSince(seen: number, version = GUIDE_VERSION): GetStartedStepId[] {
  const out: GetStartedStepId[] = [];
  for (let v = Math.max(seen + 1, 2); v <= version; v++) out.push(...(WHATS_NEW[v] ?? []));
  return out;
}

export async function loadCompletedSteps(userId: string): Promise<Set<GetStartedStepId>> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    return new Set(raw ? (JSON.parse(raw) as GetStartedStepId[]) : []);
  } catch {
    return new Set();
  }
}

export async function markStepComplete(userId: string, stepId: GetStartedStepId): Promise<Set<GetStartedStepId>> {
  const done = await loadCompletedSteps(userId);
  done.add(stepId);
  try { await AsyncStorage.setItem(keyFor(userId), JSON.stringify([...done])); } catch {}
  return done;
}

// Steps the app can already confirm from real activity, so users are not
// asked to repeat something they have done.
export function inferCompletedSteps(input: { modulesStarted: number; hasInvited: boolean }): GetStartedStepId[] {
  const out: GetStartedStepId[] = [];
  if (input.modulesStarted > 0) out.push("learn");
  if (input.hasInvited) out.push("together");
  return out;
}

/** The three steps, finished in the earlier eleven-step guide: learning steps → "learn", people steps → "together". */
export function completedFromEarlier(done: Set<GetStartedStepId>): GetStartedStepId[] {
  const out: GetStartedStepId[] = [];
  if ((["understand", "learning-path", "bible", "plans", "growth"] as GetStartedStepId[]).some((id) => done.has(id))) out.push("learn");
  if ((["connect", "learn-together", "pray", "help-grow", "discover"] as GetStartedStepId[]).some((id) => done.has(id))) out.push("together");
  return out;
}
