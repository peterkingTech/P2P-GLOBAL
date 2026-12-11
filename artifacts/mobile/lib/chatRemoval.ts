import { supabase } from "@/contexts/AuthContext";
import { isMissingSchema, markChatRemovalUnavailable, type ChatRemovalMode } from "./chatRemovalRules";
export * from "./chatRemovalRules";

// Delete Chat / Clear Chat for me — the server call (migration 271). The rules and wording are in chatRemovalRules.ts.

/** Deletes or clears a chat for the signed-in person only. Returns null on success, or a message to show. */
export async function removeChatForMe(conversationId: string, mode: ChatRemovalMode): Promise<{ error: string | null; at: string | null }> {
  const { data, error } = await supabase.rpc("p2p_chat_remove_for_me", { p_conversation_id: conversationId, p_mode: mode });
  if (!error) return { error: null, at: (data as string | null) ?? new Date().toISOString() };
  if (isMissingSchema(error)) { markChatRemovalUnavailable(); return { error: "This isn't available yet. Please try again after the next update.", at: null }; }
  if (error.code === "42501") return { error: error.message || "You can't do that for this chat.", at: null };
  return { error: "Couldn't do that right now. Check your connection and try again.", at: null };
}

