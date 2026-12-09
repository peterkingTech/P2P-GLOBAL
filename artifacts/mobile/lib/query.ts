// The shared content-loading foundation (React Query), used the same way on
// phones and web so no feature invents its own caching:
//   • identical requests made at the same time share ONE network call;
//   • content opened before shows at once from memory, and is refreshed in
//     the background when it's older than its `maxAge` (never shown as newer
//     than it is — the screen simply updates when fresh data arrives);
//   • private data (progress, answers, saves) is only ever kept for the person
//     it was loaded for: a different user or signing out clears it all. Licensed
//     Bible text is never written to storage here.
//   • INSTANT SCREENS (owner 2026-12-08 "very, very fast"): a short list of content
//     screens (PERSISTED below) is also saved on the device for the signed-in person,
//     so reopening the app shows them immediately — then they refresh in the
//     background as usual. Saved copies are removed on sign-out / account change.
// Screens keep their own state and simply ask `loadCached` instead of
// fetching directly; `peekCached` gives what's already known for an instant
// first paint.
import { QueryClient } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 30 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/** Cache keys — one place, so a feature and its screens always agree. */
export const qk = {
  /** A story as the reader sees it in their content language (English unless translated). */
  story: (id: string, lang: string = "en") => (lang === "en" ? ["kingdom-story", id] : ["kingdom-story", id, lang]) as readonly string[],
  storiesHome: () => ["kingdom-stories", "discover"] as const,
  storyCategories: () => ["kingdom-stories", "categories"] as const,
  lessonContent: (id: string) => ["lesson-content", id] as const,
  plan: (id: string, userId: string | null | undefined) => ["plan", id, userId ?? "anon"] as const,
  curriculumCatalog: (userId: string | null | undefined) => ["curriculum-catalog", userId ?? "anon"] as const,
  bibleTranslations: () => ["bible", "translations"] as const,
  myStudies: () => ["study-together", "mine"] as const,
  learningOverview: () => ["learning-centre", "overview"] as const,
  /** Plan collections (Find Plans), a collection's sub-collections, and a collection's plans for this person. */
  planCategories: () => ["plan-categories"] as const,
  subcategories: (categoryId: string) => ["plan-subcategories", categoryId] as const,
  categoryPlans: (categoryId: string, userId: string | null | undefined) => ["category-plans", categoryId, userId ?? "anon"] as const,
  /** One plan collection's details (title, picture, sub-collections). */
  planCategory: (categoryId: string) => ["plan-category", categoryId] as const,
};

// ── Instant screens: what is saved on the device ─────────────────────────────────────────────────────────────
// Only these key families (content screens). Never lesson answers, drafts or Bible text.
const PERSISTED = new Set(["kingdom-stories", "learning-centre", "curriculum-catalog", "study-together", "plan", "plan-categories", "plan-subcategories", "category-plans", "plan-category"]);
const STORE_PREFIX = "p2p.screens.v1.";
const MAX_ENTRY_CHARS = 600_000;     // one screen's saved copy (a few hundred KB at most)
const MAX_AGE_MS = 7 * 24 * 3600_000; // older copies are ignored and dropped
const OWNER_KEY = `${STORE_PREFIX}owner`; // whose screens are saved on this device (cleared on sign-out)
let owner: string | null = null;
/** Saves made before the person is known (screens load while the session is still being restored). */
const pending = new Map<string, { key: readonly unknown[]; data: unknown }>();
const isPersisted = (key: readonly unknown[]) => typeof key[0] === "string" && PERSISTED.has(key[0] as string);
const storeKey = (userId: string, key: readonly unknown[]) => `${STORE_PREFIX}${userId}.${JSON.stringify(key)}`;

function write(userId: string, key: readonly unknown[], data: unknown) {
  let text: string;
  try { text = JSON.stringify({ at: Date.now(), data }); } catch { return; }
  if (text.length > MAX_ENTRY_CHARS) return;
  AsyncStorage.setItem(storeKey(userId, key), text).catch(() => {});
}
function persist(key: readonly unknown[], data: unknown) {
  if (!isPersisted(key) || data === undefined) return;
  if (owner) write(owner, key, data);
  else pending.set(JSON.stringify(key), { key, data }); // written once the person is known, dropped on sign-out
}

async function removeSavedScreens() {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(STORE_PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch { /* nothing saved */ }
}

// At app start: whoever was signed in last on this device gets their saved screens loaded straight away — before
// the session check finishes — so the first screens can paint from them. If the check then finds nobody signed
// in, or someone else, setContentCacheOwner wipes everything (sign-out already removes the saved copies).
let decided = false;
const startup = (async () => {
  try {
    const last = await AsyncStorage.getItem(OWNER_KEY);
    if (last && !decided && owner === null) { owner = last; await hydrate(last); }
  } catch { /* storage unavailable */ }
})();

/**
 * The signed-in person (or null when signed out). Loads that person's saved screens into memory so they show at
 * once; a different person or signing out clears memory AND removes every saved copy from the device.
 */
export async function setContentCacheOwner(userId: string | null) {
  decided = true;
  await startup;
  if (owner === userId) { flushPending(); return; }
  const previous = owner;
  owner = userId;
  if (previous !== null || userId === null) {
    queryClient.clear();
    await removeSavedScreens();
  }
  if (!userId) { pending.clear(); return; }
  AsyncStorage.setItem(OWNER_KEY, userId).catch(() => {});
  flushPending();
  await hydrate(userId);
}

function flushPending() {
  if (!owner) return;
  for (const { key, data } of pending.values()) write(owner, key, data);
  pending.clear();
}

async function hydrate(userId: string) {
  try {
    const prefix = `${STORE_PREFIX}${userId}.`;
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix));
    if (!keys.length) return;
    const rows = await AsyncStorage.multiGet(keys);
    const stale: string[] = [];
    for (const [k, v] of rows) {
      if (owner !== userId) return; // signed out meanwhile
      try {
        const parsed = JSON.parse(v ?? "null") as { at?: number; data?: unknown } | null;
        if (!parsed || typeof parsed.at !== "number" || Date.now() - parsed.at > MAX_AGE_MS) { stale.push(k); continue; }
        const key = JSON.parse(k.slice(prefix.length)) as unknown[];
        // Marked with its real age: shown at once, and refreshed by the next loadCached as usual.
        if (queryClient.getQueryData(key) === undefined) queryClient.setQueryData(key, parsed.data, { updatedAt: parsed.at });
      } catch { stale.push(k); }
    }
    if (stale.length) AsyncStorage.multiRemove(stale).catch(() => {});
  } catch { /* storage unavailable: screens simply load as before */ }
}

/**
 * The content for `key`: from memory when it's younger than `maxAgeMs`,
 * otherwise fetched (once, even if several screens ask together).
 * `fresh: true` always fetches (after the person changed something).
 */
export function loadCached<T>(key: readonly unknown[], fetcher: () => Promise<T>, opts: { maxAgeMs?: number; fresh?: boolean } = {}): Promise<T> {
  const fetchAndSave = async () => { const data = await fetcher(); persist(key, data); return data; };
  return queryClient.fetchQuery({ queryKey: key, queryFn: fetchAndSave, staleTime: opts.fresh ? 0 : opts.maxAgeMs ?? 60_000 });
}

/** What's already loaded for `key` (possibly older), for an instant first paint. */
export function peekCached<T>(key: readonly unknown[]): T | undefined {
  return queryClient.getQueryData<T>(key);
}

/** Replace the cached value (after an edit) so other screens see it at once. */
export function setCached<T>(key: readonly unknown[], value: T) {
  queryClient.setQueryData(key, value);
  persist(key, value);
}

/** Mark content as outdated, so the next visit fetches it. */
export function invalidateCached(key: readonly unknown[]) {
  void queryClient.invalidateQueries({ queryKey: key });
}

/** Signed out, or another person signed in: forget everything (memory and saved screens). */
export function clearContentCache() {
  queryClient.clear();
  void removeSavedScreens();
}
