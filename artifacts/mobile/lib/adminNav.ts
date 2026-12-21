import { STUDIO_VIEW_ROLES } from "@/lib/studioModel";
import { IMPACT_REVIEWER_ROLES } from "@/lib/winsModerationModel";

// The Admin Centre's menu and its groups — one list read by the side menu (app/admin/_layout.tsx) and the dashboard's
// "Needs attention" tiles (app/admin/index.tsx), so both always show the same pages in the same order.

export const ADMIN_ROLES = new Set([
  "peer_guide",
  "church_leader",
  "regional_admin",
  "moderator",
  "super_admin",
  // Admin hierarchy roles (migration 069) — additive; none of the six above
  // are removed or renamed.
  "admin_supervisor",
  "admin_zone",
  "admin_national",
  "admin_content",
  "admin_translation",
  "admin_moderation",
  "admin_verification",
  "admin_help",
  "admin_username",
  "admin_finance",
  "admin_marketing",
  "admin_church",
]);

// Admin Centre menu, rearranged by job (owner 2026-12-16: "everything in order"). Order here = order on screen.
// Roles are unchanged from before — each one mirrors what the API enforces for that page (display only).
export const NAV_ITEMS = [
  // ── Overview
  { label: "Dashboard", path: "/admin", icon: "grid" as const, roles: Array.from(ADMIN_ROLES), section: "Overview" },

  // ── Learning & Content
  { label: "Content", path: "/admin/content", icon: "library" as const, roles: ["peer_guide", "church_leader", "regional_admin", "super_admin", "admin_content"], section: "Learning & Content" },
  // Publishing Studio — same role list as the API's STUDIO_VIEW_ROLES (display only; /api/studio enforces it).
  { label: "Publishing Studio", path: "/admin/studio", icon: "megaphone" as const, roles: STUDIO_VIEW_ROLES, section: "Learning & Content" },
  { label: "Kingdom Stories", path: "/admin/kingdom-stories", icon: "book" as const, roles: ["super_admin", "admin_content"], section: "Learning & Content" },
  { label: "Content Reviews", path: "/admin/content-reviews", icon: "clipboard" as const, roles: ["super_admin", "admin_content"], section: "Learning & Content" },
  { label: "Translations", path: "/admin/translations", icon: "language" as const, roles: ["peer_guide", "church_leader", "regional_admin", "super_admin", "admin_translation"], section: "Learning & Content" },
  // Official Kingdom Stories narration (P2P Voices, 2026-11-18): OWNER ONLY — the API requires super_admin on every action.
  { label: "Story Narration", path: "/admin/narrations", icon: "mic" as const, roles: ["super_admin"], section: "Learning & Content" },
  // P2P Voices usage (owner 2026-12-21): Speechify's monthly allowance + every provider's use — owner only (display; API requires an admin).
  { label: "P2P Voices Usage", path: "/admin/voices", icon: "pulse" as const, roles: ["super_admin"], section: "Learning & Content" },
  // About P2P introduction videos (2026-11-26): language review — the API enforces review/publish roles (routes/introVideos).
  { label: "About P2P Videos", path: "/admin/intro-videos", icon: "film" as const, roles: ["super_admin", "admin_content", "admin_translation"], section: "Learning & Content" },
  // Bible licences (owner 2026-11-19): OWNER ONLY — the API requires super_admin (routes/bibleTranslationsAdmin).
  { label: "Bible Licences", path: "/admin/bible-licences", icon: "shield-checkmark" as const, roles: ["super_admin"], section: "Learning & Content" },

  // ── Missions
  { label: "P2P Missions Team", path: "/admin/missions-team", icon: "globe-outline" as const, roles: ["super_admin", "admin_content", "admin_marketing"], section: "Missions" },
  // Mission Spotlights (281) — same roles as the API (SPOTLIGHT_ADMIN_ROLES); verification itself needs admin_verification.
  { label: "Mission Spotlights", path: "/admin/mission-spotlights", icon: "sparkles" as const, roles: ["super_admin", "admin_content", "admin_verification", "admin_moderation"], section: "Missions" },
  { label: "Missions Map Reports", path: "/admin/mission-map", icon: "map" as const, roles: ["super_admin", "admin_content", "admin_moderation"], section: "Missions" },

  // ── Communication
  { label: "Announcement Centre", path: "/admin/broadcasts", icon: "megaphone-outline" as const, roles: ["super_admin", "admin_marketing", "admin_help"], section: "Communication" },
  { label: "P2P Official Mail", path: "/admin/email-inbox", icon: "mail" as const, roles: ["admin_help", "admin_marketing", "super_admin"], section: "Communication" },

  // ── People & Communities
  { label: "Registrations", path: "/admin/registrations", icon: "people" as const, roles: ["church_leader", "regional_admin", "super_admin"], section: "People & Communities" },
  { label: "Verification", path: "/admin/verification", icon: "shield-checkmark" as const, roles: ["moderator", "church_leader", "regional_admin", "super_admin", "admin_verification"], section: "People & Communities" },
  { label: "Usernames", path: "/admin/usernames", icon: "at" as const, roles: ["moderator", "church_leader", "regional_admin", "super_admin", "admin_username"], section: "People & Communities" },
  // Church Portal (verification queue, stats) — the API requires admin_church (super_admin passes).
  { label: "Churches", path: "/admin/churches", icon: "business" as const, roles: ["super_admin", "admin_church"], section: "People & Communities" },
  // Kingdom Wins review (held posts, P2P Impact, posting restrictions) — the API's IMPACT_REVIEWER_ROLES (display only; enforced server-side).
  { label: "Kingdom Wins Review", path: "/admin/kingdom-wins-review", icon: "sparkles" as const, roles: IMPACT_REVIEWER_ROLES, section: "People & Communities" },

  // ── Safety & Care
  { label: "Help Requests", path: "/admin/help-requests", icon: "medkit" as const, roles: ["peer_guide", "church_leader", "regional_admin", "moderator", "super_admin", "admin_help"], section: "Safety & Care" },
  { label: "Moderation", path: "/admin/moderation", icon: "flag" as const, roles: ["moderator", "church_leader", "regional_admin", "super_admin", "admin_moderation"], section: "Safety & Care" },

  // ── Discipleship & Growth: milestones, relationship corrections, Peer Evaluation oversight (all checked on the server).
  { label: "Discipleship & Growth", path: "/admin/discipleship", icon: "leaf" as const, roles: ["super_admin", "admin_supervisor", "regional_admin", "admin_zone", "admin_national"], section: "Discipleship & Growth" },
  { label: "Peer Evaluations", path: "/evaluation/admin", icon: "checkmark-done" as const, roles: ["super_admin", "admin_supervisor"], section: "Discipleship & Growth" },

  // ── Platform: administrators, sessions, permissions and the append-only audit (migration 238).
  { label: "Team", path: "/admin/team", icon: "people-circle" as const, roles: ["super_admin", "admin_supervisor"], section: "Platform" },
  { label: "Access & Audit", path: "/admin/access", icon: "key" as const, roles: ["super_admin", "admin_supervisor"], section: "Platform" },
  // Admin Recycle Bin (migration 214) — the roles whose admin screens delete content (Kingdom School,
  // Kingdom Stories). The API lists only the types each role may restore and enforces it.
  { label: "Recycle Bin", path: "/admin/recycle-bin", icon: "trash" as const, roles: ["peer_guide", "church_leader", "regional_admin", "super_admin", "admin_content"], section: "Platform" },
];

// The areas of the Admin Centre, in order. Groupings only — each screen keeps its own server-side checks.
export const ADMIN_SECTIONS = ["Overview", "Learning & Content", "Missions", "Communication", "People & Communities", "Safety & Care", "Discipleship & Growth", "Platform"];
export type AdminNavItem = (typeof NAV_ITEMS)[number];
