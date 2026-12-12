import type { MissionFocusTag } from "@/lib/missionsApi";

// Mission categories — ONE central list (owner brief 2026-12-12 "Missions Network Redesign", part 9).
// Add a category here (and its English label in locales) — screens read this list, nothing else is hard-coded.
// The 16 focus tags already stored on mission stories/fields are kept as they are (no data is rewritten); each one
// maps onto a category below so existing content appears in the right place.

export type MissionCategoryKey =
  | "evangelism" | "discipleship" | "church_planting" | "missions_nations" | "humanitarian"
  | "youth" | "campus" | "children" | "worship_creative" | "testimonies";

export interface MissionCategory { key: MissionCategoryKey; label: string; icon: string; focusTags: MissionFocusTag[] }

export const MISSION_CATEGORIES: MissionCategory[] = [
  { key: "evangelism", label: "Evangelism", icon: "megaphone-outline", focusTags: ["evangelism"] },
  { key: "discipleship", label: "Discipleship", icon: "people-outline", focusTags: ["discipleship", "leadership_development", "education"] },
  { key: "church_planting", label: "Church Planting", icon: "home-outline", focusTags: ["church_planting"] },
  { key: "missions_nations", label: "Missions and Nations", icon: "earth-outline", focusTags: ["unreached_peoples", "bible_translation", "persecuted_church", "cross_cultural_missions"] },
  { key: "humanitarian", label: "Humanitarian Outreach", icon: "heart-outline", focusTags: ["compassion", "medical_missions", "community_development", "refugees"] },
  { key: "youth", label: "Youth Missions", icon: "flash-outline", focusTags: ["youth"] },
  { key: "campus", label: "Campus Missions", icon: "school-outline", focusTags: [] },
  { key: "children", label: "Children's Missions", icon: "happy-outline", focusTags: ["children"] },
  { key: "worship_creative", label: "Worship and Creative Missions", icon: "musical-notes-outline", focusTags: ["digital_missions"] },
  { key: "testimonies", label: "Mission Testimonies", icon: "sparkles-outline", focusTags: [] },
];

export function categoryForFocus(tag: MissionFocusTag | string | null | undefined): MissionCategory | null {
  if (!tag) return null;
  return MISSION_CATEGORIES.find((c) => c.key === tag || c.focusTags.includes(tag as MissionFocusTag)) ?? null;
}
