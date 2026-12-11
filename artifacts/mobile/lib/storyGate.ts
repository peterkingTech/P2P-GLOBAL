import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { invalidateCached, loadCached, peekCached, qk } from "@/lib/query";
import { getDiscoverHome, saveStory, type DiscoverHome, type StoryCard } from "@/lib/kingdomStoriesApi";
import { currentStoryOf } from "./storyGateRules";
export * from "./storyGateRules";

// Kingdom Stories — the reader's current story (rules: lib/storyGateRules.ts). Read from the same Kingdom Stories home
// data the Discover screen already loads and caches (lib/query), so it costs no extra request there.

/** The current story (refreshed whenever the screen comes into view). `undefined` while it is still loading. */
export function useCurrentStory(): { current: StoryCard | null | undefined; refresh: () => void } {
  const [current, setCurrent] = useState<StoryCard | null | undefined>(() => {
    const home = peekCached<DiscoverHome>(qk.storiesHome());
    return home ? currentStoryOf(home.continueLearning) : undefined;
  });
  const load = useCallback((fresh = false) => {
    loadCached(qk.storiesHome(), () => getDiscoverHome(), { maxAgeMs: 30_000, fresh })
      .then((h) => setCurrent(currentStoryOf(h.continueLearning)))
      // Offline / failed: never block anyone on missing data.
      .catch(() => setCurrent((c) => (c === undefined ? null : c)));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return { current, refresh: () => load(true) };
}

/** "Can't continue it?" — set the current story aside (Saved for Later, progress kept) so another can be started. */
export async function setStoryAside(storyId: string): Promise<void> {
  await saveStory(storyId, "later");
  invalidateCached(qk.storiesHome());
}
