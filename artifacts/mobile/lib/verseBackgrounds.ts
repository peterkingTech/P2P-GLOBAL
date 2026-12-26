import { apiRequest } from "@/lib/apiClient";
import { loadCached } from "@/lib/query";

// P2P pictures for Scripture image backgrounds (owner request 2026-12-15: "use either the images from the app, or
// upload yours"). These are P2P Global's own Creative Studios pictures — the symbolic, faceless Learning collection
// images the owner approved on 2026-12-02/03 — served from the public curriculum-media bucket. Nothing new is stored.
const BASE = "https://omkqkasniakcnmfcwrvs.supabase.co/storage/v1/object/public/curriculum-media/plan-collections/";

const PICS: [label: string, file: string][] = [
  ["Prayer", "prayer-2026-12-02.jpg"],
  ["Holy Spirit", "holy_spirit-2026-12-02.jpg"],
  ["Faith", "faith_kingdom-2026-12-02.jpg"],
  ["Spiritual growth", "spiritual_growth-2026-12-02.jpg"],
  ["Identity", "identity_salvation-2026-12-02.jpg"],
  ["Healing", "healing_freedom-2026-12-02.jpg"],
  ["Hope", "emotional_wellbeing_resilience_hope-2026-12-03.jpg"],
  ["Peace", "emotional_wellbeing_anxiety_fear-2026-12-03.jpg"],
  ["Rest", "emotional_wellbeing_stress_rest-2026-12-03.jpg"],
  ["Forgiveness", "emotional_wellbeing_forgiveness-2026-12-03.jpg"],
  ["Comfort", "emotional_wellbeing_grief_loss-2026-12-03.jpg"],
  ["New season", "emotional_wellbeing_transitions-2026-12-03.jpg"],
  ["Gospel", "evangelism_gospel_foundations-2026-12-03.jpg"],
  ["Evangelism", "evangelism-2026-12-03.jpg"],
  ["Church", "church_community-2026-12-02.jpg"],
  ["Family", "family_relationships-2026-12-02.jpg"],
  ["Leadership", "ministry_leadership-2026-12-02.jpg"],
  ["Purpose", "marketplace_purpose-2026-12-02.jpg"],
  ["Kingdom", "kingdom_influence-2026-12-02.jpg"],
  ["Well-being", "emotional_wellbeing-2026-12-03.jpg"],
  // Added 2026-12-15 (owner: "add more of the P2P photos we generated"). The sports-grid collage is left out — a
  // five-panel picture crops badly as a background.
  ["Freedom", "emotional_wellbeing_addiction-2026-12-03.jpg"],
  ["Courage", "emotional_wellbeing_depression-2026-12-03.jpg"],
  ["Worth", "emotional_wellbeing_identity_worth-2026-12-03.jpg"],
  ["Belonging", "emotional_wellbeing_loneliness-2026-12-03.jpg"],
  ["Restoration", "emotional_wellbeing_trauma_healing-2026-12-03.jpg"],
  ["Apologetics", "evangelism_apologetics_for_evangelism-2026-12-03.jpg"],
  ["Campus", "evangelism_campus_evangelism-2026-12-03.jpg"],
  ["Nations", "evangelism_cross_cultural_evangelism-2026-12-03.jpg"],
  ["Digital", "evangelism_digital_evangelism-2026-12-03.jpg"],
  ["New believers", "evangelism_discipling_new_believers-2026-12-03.jpg"],
  ["Mission leaders", "evangelism_evangelism_leadership-2026-12-03.jpg"],
  ["Compassion", "evangelism_evangelism_through_compassion-2026-12-03.jpg"],
  ["Spirit-led", "evangelism_holy_spirit_evangelism-2026-12-03.jpg"],
  ["Workplace", "evangelism_marketplace_evangelism-2026-12-03.jpg"],
  ["Sharing faith", "evangelism_personal_evangelism-2026-12-03.jpg"],
  ["Outreach", "evangelism_specialized_outreach-2026-12-03.jpg"],
  ["Streets", "evangelism_street_evangelism-2026-12-03.jpg"],
  ["Arts", "kingdom_influence_arts_media-2026-12-02.jpg"],
  ["Business", "kingdom_influence_business-2026-12-02.jpg"],
  ["Education", "kingdom_influence_education-2026-12-02.jpg"],
  ["Home", "kingdom_influence_family-2026-12-02.jpg"],
  ["Public service", "kingdom_influence_government-2026-12-02.jpg"],
  ["Ministry", "kingdom_influence_religion-2026-12-02.jpg"],
  ["Science", "kingdom_influence_science_technology-2026-12-02.jpg"],
  ["Athlete", "kingdom_influence_sports_part1-2026-12-03.jpg"],
  ["Character", "kingdom_influence_sports_part2-2026-12-03.jpg"],
  ["Training", "kingdom_influence_sports_part3-2026-12-03.jpg"],
  ["Strength", "kingdom_influence_sports_part4-2026-12-03.jpg"],
  ["Recovery", "kingdom_influence_sports_part5-2026-12-03.jpg"],
  ["Team", "kingdom_influence_sports_part6-2026-12-03.jpg"],
  ["Competition", "kingdom_influence_sports_part7-2026-12-03.jpg"],
  ["Sports ministry", "kingdom_influence_sports_part8-2026-12-03.jpg"],
];
export const VERSE_BACKGROUNDS = PICS.map(([label, file]) => ({ key: file, label, uri: BASE + file }));

// 2026-12-25 (owner: "add all the good images we have ... every time we make new images, always add it"): the full
// list now comes from the server (GET /verse-backgrounds) — every published P2P Global | Creative Studios picture
// (collections, journeys, plans, modules), so new pictures appear without an app update. The 52 above stay as the
// offline fallback and lead the list.
export type VerseBackground = { key: string; label: string; uri: string };
export async function loadVerseBackgrounds(): Promise<VerseBackground[]> {
  try {
    const r = await loadCached(["verse-backgrounds"], () => apiRequest<{ pictures: VerseBackground[] }>("/verse-backgrounds"), { maxAgeMs: 10 * 60 * 1000 });
    const seen = new Set(VERSE_BACKGROUNDS.map((b) => b.uri));
    return [...VERSE_BACKGROUNDS, ...(r?.pictures ?? []).filter((p) => p?.uri && !seen.has(p.uri))];
  } catch {
    return VERSE_BACKGROUNDS;
  }
}
