import type { MissionFocusTag } from "@/lib/missionsApi";

// Mission categories — ONE central list (owner brief 2026-12-12 "Missions Network Redesign", part 9; list widened
// 2026-12-14). Add a category here — screens read this list, nothing else is hard-coded.
// The 16 focus tags already stored on mission stories/fields are kept as they are (no data is rewritten); each one
// maps onto a category below so existing content appears in the right place. The order of the FIRST ten is kept:
// for older stories, the first category that lists a focus tag is the one shown.
// Custom categories (owner 2026-12-14): a member may type their own when nothing fits. It is stored as the typed text
// itself (the server keeps up to 40 characters — no database change) and shown as written.

export type MissionCategoryKey = string;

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
  // Added 2026-12-14 (owner: "add more categories")
  { key: "prayer_intercession", label: "Prayer and Intercession", icon: "hand-left-outline", focusTags: [] },
  { key: "unreached_peoples", label: "Unreached People Groups", icon: "compass-outline", focusTags: ["unreached_peoples"] },
  { key: "bible_translation", label: "Bible Translation", icon: "book-outline", focusTags: ["bible_translation"] },
  { key: "bible_distribution", label: "Bible Distribution", icon: "library-outline", focusTags: [] },
  { key: "cross_cultural", label: "Cross-Cultural Missions", icon: "globe-outline", focusTags: ["cross_cultural_missions"] },
  { key: "persecuted_church", label: "Persecuted Church", icon: "shield-outline", focusTags: ["persecuted_church"] },
  { key: "medical", label: "Medical Missions", icon: "medkit-outline", focusTags: ["medical_missions"] },
  { key: "disaster_relief", label: "Disaster Relief", icon: "thunderstorm-outline", focusTags: [] },
  { key: "refugees_migrants", label: "Refugees and Migrants", icon: "walk-outline", focusTags: ["refugees"] },
  { key: "street_homeless", label: "Street and Homeless Outreach", icon: "bed-outline", focusTags: [] },
  { key: "orphans_widows", label: "Orphans and Widows", icon: "hand-right-outline", focusTags: [] },
  { key: "prison", label: "Prison Ministry", icon: "lock-closed-outline", focusTags: [] },
  { key: "hospital_chaplaincy", label: "Hospital Visits and Chaplaincy", icon: "fitness-outline", focusTags: [] },
  { key: "rural_village", label: "Rural and Village Outreach", icon: "leaf-outline", focusTags: [] },
  { key: "urban", label: "Urban and City Missions", icon: "business-outline", focusTags: [] },
  { key: "community_development", label: "Community Development", icon: "construct-outline", focusTags: ["community_development"] },
  { key: "clean_water", label: "Clean Water", icon: "water-outline", focusTags: [] },
  { key: "food_relief", label: "Food and Feeding Programmes", icon: "restaurant-outline", focusTags: [] },
  { key: "education_literacy", label: "Education and Literacy", icon: "pencil-outline", focusTags: ["education"] },
  { key: "leadership_training", label: "Leadership Training", icon: "ribbon-outline", focusTags: ["leadership_development"] },
  { key: "women", label: "Women's Ministry", icon: "woman-outline", focusTags: [] },
  { key: "men", label: "Men's Ministry", icon: "man-outline", focusTags: [] },
  { key: "family_marriage", label: "Family and Marriage", icon: "heart-circle-outline", focusTags: [] },
  { key: "sports", label: "Sports Ministry", icon: "football-outline", focusTags: [] },
  { key: "digital_media", label: "Digital and Media Missions", icon: "phone-portrait-outline", focusTags: ["digital_missions"] },
  { key: "marketplace", label: "Marketplace and Workplace Missions", icon: "briefcase-outline", focusTags: [] },
  { key: "short_term", label: "Short-Term Mission Trips", icon: "airplane-outline", focusTags: [] },
  { key: "revival_crusade", label: "Crusades and Revival Meetings", icon: "flame-outline", focusTags: [] },
];

/** Longest custom category the server keeps. */
export const CUSTOM_CATEGORY_MAX = 40;

export function findCategory(key: string | null | undefined): MissionCategory | null {
  if (!key) return null;
  return MISSION_CATEGORIES.find((c) => c.key === key) ?? null;
}

/** True when the stored value is a member's own typed category (not one from the list). */
export function isCustomCategory(key: string | null | undefined): boolean {
  return !!key && !findCategory(key);
}

/** Label to show for a stored category: the list label, or the member's own words for a custom one. */
export function categoryLabel(key: string | null | undefined): string | null {
  if (!key) return null;
  return findCategory(key)?.label ?? key;
}

export function categoryForFocus(tag: MissionFocusTag | string | null | undefined): MissionCategory | null {
  if (!tag) return null;
  return MISSION_CATEGORIES.find((c) => c.key === tag || c.focusTags.includes(tag as MissionFocusTag)) ?? null;
}

// Map marker colours (Discovery Map, 2026-12-14): the main categories get distinct colours; the rest share P2P blue.
const MARKER_COLOURS: Record<string, string> = {
  evangelism: "#E5484D", church_planting: "#8E4EC6", discipleship: "#2F80ED", humanitarian: "#30A46C", campus: "#0091FF",
  youth: "#F76B15", children: "#FFB224", worship_creative: "#D6409F", missions_nations: "#12A594", testimonies: "#AB4ABA",
  medical: "#30A46C", disaster_relief: "#30A46C", refugees_migrants: "#30A46C", community_development: "#30A46C",
  prayer_intercession: "#6E56CF", bible_translation: "#12A594", unreached_peoples: "#12A594", cross_cultural: "#12A594",
};
export function categoryColour(key: string | null | undefined, fallback = "#1E6FD9"): string {
  return (key && MARKER_COLOURS[key]) || fallback;
}
