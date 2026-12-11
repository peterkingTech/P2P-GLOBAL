// Kingdom Stories — one story at a time (owner 2026-12-11): people may browse, open and read about every story, but
// must finish the story they are reading before they START another. Pure rules (tested in tests/storyGate.test.mjs);
// the screens use lib/storyGate.ts.
//
//   • The CURRENT story = the most recently read story that is started and not finished (all chapters done, including
//     "finished · awaiting review", counts as finished). It comes from the storybook's own progress — no second
//     progress record.
//   • Continuing or reviewing a story is never blocked. Only starting a story that has no progress yet is.
//   • Existing readers with several stories already in progress keep every one of them: each can be continued; only a
//     brand-new start waits.
//   • A story the reader has set aside ("Saved for Later") doesn't block — the way out when a story can't be continued
//     (e.g. it fails to play), instead of trapping the reader. It stays in their library with its progress.

export interface GateStory {
  id: string;
  title: string;
  myProgress?: { totalChapters: number; doneChapters: number; started: boolean } | null;
  mine?: { favourite: boolean; later: boolean };
}

export function isUnfinished(s: GateStory): boolean {
  const p = s.myProgress;
  return !!p && !!p.started && p.totalChapters > 0 && p.doneChapters < p.totalChapters;
}

/** The reader's current story from "Continue Your Stories" (most recent first), or null. */
export function currentStoryOf<T extends GateStory>(continueLearning: T[] | null | undefined): T | null {
  return (continueLearning ?? []).find((s) => isUnfinished(s) && !s.mine?.later) ?? null;
}

/**
 * May the reader start / open the chapters of this story?
 *   targetStarted — the story already has progress (then it is always allowed: continue / review).
 */
export function storyStartGate<T extends GateStory>(targetId: string, targetStarted: boolean, current: T | null):
  { allowed: true } | { allowed: false; current: T } {
  if (targetStarted || !current || current.id === targetId) return { allowed: true };
  return { allowed: false, current };
}

export const GATE_MESSAGE = "Complete your current story before starting another.";

/** The state shown on a story card: what the reader can do with it right now. */
export type StoryCardState = "current" | "in_progress" | "completed" | "waiting" | "available";
export function storyCardState(s: GateStory & { myProgress?: { totalChapters: number; doneChapters: number; started: boolean } | null }, currentId: string | null): StoryCardState {
  if (currentId && s.id === currentId) return "current";
  const p = s.myProgress;
  if (p?.started && p.totalChapters > 0 && p.doneChapters >= p.totalChapters) return "completed";
  if (isUnfinished(s)) return "in_progress";
  return currentId ? "waiting" : "available";
}
export const CARD_STATE_LABEL: Record<StoryCardState, string | null> = {
  current: "Current story", in_progress: "In progress", completed: "Completed", waiting: null, available: null,
};
