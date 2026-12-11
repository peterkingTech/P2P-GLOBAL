// Delete Chat / Clear Chat for me (owner 2026-12-11, "like modern WhatsApp"; migration 271).
// The real rules (lib/chatRemovalRules.ts, compiled with esbuild) + source checks of the screens that use them.
// The database side is tested on a real Postgres engine: scripts/chat-deletion-db-test/run.mjs.
// Run: node tests/chatDeletion.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (f) => readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${d}`); } };

const ts = createRequire(path.join(root, "package.json"))("typescript");
{
  const js = ts.transpileModule(src("lib/chatRemovalRules.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} }; new Function("module", "exports", js)(mod, mod.exports);
  const R = mod.exports;

  // ── Visibility rule ─────────────────────────────────────────────────────
  const T = "2026-12-11T10:00:00.000Z";
  ok("not deleted → shown", !R.isHiddenForMe(null, "2026-12-11T09:00:00Z"));
  ok("deleted, no newer message → hidden", R.isHiddenForMe(T, "2026-12-11T09:59:59Z"));
  ok("deleted, last message exactly at that moment → hidden", R.isHiddenForMe(T, T));
  ok("deleted, no messages at all → hidden", R.isHiddenForMe(T, null));
  ok("deleted, then a newer message → shown again (it comes back)", !R.isHiddenForMe(T, "2026-12-11T10:00:00.001Z"));
  ok("server microsecond timestamps compare correctly", !R.isHiddenForMe("2026-12-11T10:00:00.123456+00:00", "2026-12-11T10:00:00.200+00:00") && R.isHiddenForMe("2026-12-11T10:00:00.500+00:00", "2026-12-11T10:00:00.200+00:00"));
  ok("garbage hidden_at never hides a chat", !R.isHiddenForMe("not a date", null));
  // ── Cleared history ─────────────────────────────────────────────────────
  ok("no clear → every message visible", R.visibleAfterClear("2020-01-01T00:00:00Z", null));
  ok("message before the clear → not visible", !R.visibleAfterClear("2026-12-11T09:00:00Z", T));
  ok("message at the clear moment → not visible", !R.visibleAfterClear(T, T));
  ok("message after the clear → visible", R.visibleAfterClear("2026-12-11T10:00:01Z", T));
  // ── Availability (migration not applied yet → actions not offered) ──────
  ok("unknown until the list has loaded → not offered", R.chatRemovalAvailable() === false);
  R.noteChatRemovalSupport(false);
  ok("columns missing → not offered", R.chatRemovalAvailable() === false);
  R.noteChatRemovalSupport(true);
  ok("columns present → offered", R.chatRemovalAvailable() === true);
  R.markChatRemovalUnavailable();
  ok("server says the function is missing → no longer offered", R.chatRemovalAvailable() === false);
  ok("missing column / function recognised", R.isMissingSchema({ code: "42703", message: "column p2p_conversation_settings.hidden_at does not exist" })
    && R.isMissingSchema({ code: "PGRST202", message: "Could not find the function public.p2p_chat_remove_for_me" }) && !R.isMissingSchema({ code: "42501", message: "Not a member" }) && !R.isMissingSchema(null));
  // ── Wording (owner's text) ──────────────────────────────────────────────
  const d = R.removalCopy("delete", false), dg = R.removalCopy("delete", true), c = R.removalCopy("clear", false);
  ok("delete: owner's title", d.title === "Delete this chat?");
  ok("delete: owner's description", d.message.startsWith("This will remove the conversation from your chat list. Other participants will still have their messages and conversation history."));
  ok("delete: Cancel / Delete Chat", d.confirm === "Delete Chat");
  ok("group wording says you stay in the group", /You stay in the group/.test(dg.message) && /other members will still have their messages/.test(dg.message));
  ok("clear is clearly different: chat stays in the list", c.title === "Clear this chat?" && /stays in your list/.test(c.message) && c.confirm === "Clear Chat");
}

// ── Screens use the shared rules (source checks; screens need a device to render) ──
const dc = src("contexts/DataContext.tsx").replace(/\r\n/g, "\n");
ok("data: settings read with hidden_at, cleared_at and a fallback when missing", dc.includes("`${settingsColumns}, hidden_at, cleared_at`") && dc.includes("if (removalColumnsMissing)"));
ok("data: preview + unread only from messages after the clear", dc.includes("if (!visibleAfterClear(m.created_at, settingsByConv.get(m.conversation_id)?.cleared_at)) continue;"));
ok("data: deleted chats left out until a newer message", dc.includes("isHiddenForMe(settingsByConv.get(r.id)?.hidden_at, r.lastMessageAt)"));
ok("data: removeChat goes through the server function only (no message/member deletes)", /const removeChat = useCallback[\s\S]{0,300}removeChatForMe\(conversationId, mode\)/.test(dc) && !/from\("p2p_messages"\)\.delete\(\)/.test(dc));
ok("data: a new message reloads the list (realtime INSERT → loadConversations), so a deleted chat comes back", /table: "p2p_messages" }, \(payload\) => {\n\s+loadConversations\(\);/.test(dc));
const list = src("app/(tabs)/messages.tsx");
ok("chats: swipe left reveals More + Delete", list.includes("<Swipeable") && list.includes("renderRightActions={() => renderSwipeActions(item)}") && list.includes('openSheet(item, "delete")'));
ok("chats: long press opens the options sheet (works on web too — no Alert menu)", list.includes("function handleLongPressRow(item: ConversationSummary) { openSheet(item); }") && !list.includes("Alert.alert("));
ok("chats: ⋯ button on web and tablets", list.includes('const showMoreButton = Platform.OS === "web" || isTablet;') && list.includes("Options for"));
ok("chats: support threads can't be deleted", list.includes("chatRemovalAvailable() && !c.isPinnedBySystem"));
ok("chats: success notice", list.includes("<ChatToast message={toast}") && list.includes(".done)"));
ok("chats: screen-reader action for Delete chat", list.includes('{ name: "delete", label: "Delete chat" }'));
const groups = src("components/messages/GroupsHome.tsx");
ok("groups: deleted group chats hidden; Leave stays in Group info", groups.includes("!hidden.has(g.id)") && groups.includes("Group info (members, Leave group)"));
ok("groups: long press opens the same sheet", groups.includes("onLongPress={() => setSheetFor(g)}"));
const sheet = src("components/messages/ChatOptionsSheet.tsx");
ok("sheet: asks before deleting (confirm step inside the sheet)", sheet.includes("setConfirm(\"delete\")") && sheet.includes("{copy.confirm}") && sheet.includes("Cancel"));
ok("sheet: group note distinguishes Delete chat from Leave group", sheet.includes("Deleting the chat keeps you in the group. To leave the group, open Group info."));
const chat = src("app/messages/[id].tsx");
ok("chat screen: messages and pinned messages from before the clear are not loaded", (chat.match(/\.gt\("created_at", since\)/g) ?? []).length === 2);
const mail = src("components/messages/MailHome.tsx");
ok("P2P Mail untouched by chat deletion", !/chatRemoval|removeChat/.test(mail));

console.log(`chatDeletion: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
