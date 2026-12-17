import { supabase } from "@/contexts/AuthContext";

// Report a Missions post / Reel or a comment on one (migration 285). Goes into the same moderation queue as every
// other report (Admin Centre → Moderation). Returns null on success, or a message to show.
export async function reportMissionContent(kind: "mission_post" | "mission_comment", id: string, reason: string): Promise<string | null> {
  const { error } = await supabase.rpc("p2p_report_content", { p_content_type: kind, p_content_id: id, p_reason: reason });
  if (!error) return null;
  if (/invalid content type/i.test(error.message)) return "Reporting isn't available yet. Please try again later.";
  if (/not found/i.test(error.message)) return "This can no longer be reported.";
  return "The report couldn't be sent. Please try again.";
}

export const MISSION_REPORT_REASONS: [string, string][] = [
  ["Inappropriate or offensive", "inappropriate"],
  ["Harassment or hate", "harassment"],
  ["Scam, advertising or fundraising", "scam"],
  ["False or misleading", "misleading"],
  ["Puts someone at risk", "safety"],
  ["Copyright", "copyright"],
];
