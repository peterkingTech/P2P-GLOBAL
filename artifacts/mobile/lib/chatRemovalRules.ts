// Delete Chat / Clear Chat — for me only, like WhatsApp (owner 2026-12-11; migration 271).
//
//   Delete chat: the chat leaves MY list and its earlier messages are cleared for me. Nothing is deleted: the other
//                people keep everything, nobody is removed from anything. The chat comes back by itself as soon as a
//                newer message exists (they write to me, or I write again).
//   Clear chat:  the chat stays in my list; I just no longer see the messages from before.
//
// Stored on the server in my own chat-settings row (hidden_at / cleared_at), so it holds after a refresh, logging out
// and in, and on my other devices. Until migration 271 is applied the columns don't exist: the app then simply doesn't
// offer the actions (chatRemovalAvailable() is false) and every chat keeps loading exactly as before.

let unavailable = false;
let known = false;
/** true once the server has shown it supports Delete/Clear chat (migration 271). */
export function chatRemovalAvailable(): boolean { return known && !unavailable; }
/** Called by the chat list after reading settings: did the new columns come back? */
export function noteChatRemovalSupport(supported: boolean) { known = true; unavailable = !supported; }
/** A Postgres/PostgREST "no such column / function" answer = the migration isn't applied yet. */
export function isMissingSchema(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42703" || err.code === "PGRST204" || err.code === "PGRST202" || err.code === "42883"
    || /hidden_at|cleared_at|p2p_chat_remove_for_me/.test(err.message ?? "");
}

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

/** Is this chat deleted for me? Yes while nothing newer than the moment I deleted it exists. */
export function isHiddenForMe(hiddenAt: string | null | undefined, lastMessageAt: string | null | undefined): boolean {
  const h = ms(hiddenAt);
  if (Number.isNaN(h)) return false;
  const last = ms(lastMessageAt);
  return Number.isNaN(last) || last <= h;
}

/** Do I still see a message created at `createdAt`, given when I last cleared the chat? */
export function visibleAfterClear(createdAt: string | null | undefined, clearedAt: string | null | undefined): boolean {
  const c = ms(clearedAt);
  if (Number.isNaN(c)) return true;
  const m = ms(createdAt);
  return Number.isNaN(m) || m > c;
}

export type ChatRemovalMode = "delete" | "clear";

/** Records that the server refused because the migration isn't applied. */
export function markChatRemovalUnavailable() { unavailable = true; known = true; }

/** The confirmation wording (owner's text), for one-to-one chats and groups. */
export function removalCopy(mode: ChatRemovalMode, isGroup: boolean) {
  if (mode === "delete") {
    return {
      title: "Delete this chat?",
      message: isGroup
        ? "This will remove the group chat from your chat list. You stay in the group, and other members will still have their messages and conversation history. It will appear again when someone sends a new message."
        : "This will remove the conversation from your chat list. Other participants will still have their messages and conversation history. It will appear again if a new message is sent.",
      confirm: "Delete Chat",
      done: "Chat deleted",
    };
  }
  return {
    title: "Clear this chat?",
    message: isGroup
      ? "This will remove the messages from your view of this group chat. The chat stays in your list, you stay in the group, and other members keep all their messages."
      : "This will remove the messages from your view of this chat. The chat stays in your list, and the other person keeps all their messages.",
    confirm: "Clear Chat",
    done: "Chat cleared",
  };
}
