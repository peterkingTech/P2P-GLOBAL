// SHOW FEATURES AS PEOPLE GROW (simplification phase 3, owner-approved 2026-12-21: "build phase 1, 2 and 3").
//
// A new member (Seed) sees the essentials: Daily Word, the next lesson, the Bible, prayer, finding a peer and joining
// groups. Tools for LEADING others — starting a circle or a live room — appear from Sprout on, or straight away for
// people who already lead (Peer Guides, ministry and church leaders, staff). My Evaluations appears on Learning only
// when something waits (app/(tabs)/learn.tsx).
//
// Rules: this only decides what is SHOWN. No route is blocked, no data or progress is touched, and a link someone
// already has keeps working. Every rule lives here so the whole picture can be read (and changed) in one place.
import { useAuth } from "@/contexts/AuthContext";
import { useGrowthStage } from "@/hooks/useGrowthStage";

/** 0 Seed · 1 Sprout · 2 Young Tree · 3 Fruitful Tree · 4 Forest Builder (constants/stages). */
export const SPROUT = 1;

export type DisclosedFeature =
  /** Start a Peer Circle (finding and joining circles is always shown). */
  | "startCircle"
  /** Start a live room (joining live rooms is always shown). */
  | "startLiveRoom";

const FROM_STAGE: Record<DisclosedFeature, number> = {
  startCircle: SPROUT,
  startLiveRoom: SPROUT,
};

/** Pure rule (testable): may this feature be shown to someone at this stage, with this standing? */
export function featureShown(feature: DisclosedFeature, input: { stageIndex: number; leads: boolean; stageKnown: boolean }): boolean {
  if (input.leads) return true;
  // While the stage is still loading, wait: a button appearing is calmer than one vanishing (leaders see it at once).
  if (!input.stageKnown) return false;
  return input.stageIndex >= FROM_STAGE[feature];
}

/** The person's disclosure state for screens. */
export function useDisclosure(): (feature: DisclosedFeature) => boolean {
  const { profile } = useAuth();
  const { stageIndex, loading } = useGrowthStage();
  const role = String(profile?.role ?? "student");
  const leads = role !== "student" || !!profile?.isMinistryLeader || !!profile?.isPeerGuideEligible;
  return (feature) => featureShown(feature, { stageIndex, leads, stageKnown: !loading });
}
