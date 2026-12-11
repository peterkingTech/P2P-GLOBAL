// Database tests for migration 271 (Delete Chat / Clear Chat for me), run against a real PostgreSQL engine in-process
// (PGlite) — never against a live database. Same approach as scripts/receipts-db-test.
//
//   PGLITE_MODULE=/path/to/node_modules/@electric-sql/pglite/dist/index.js node scripts/chat-deletion-db-test/run.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION = path.resolve(here, "../../migrations/271_delete_chat_for_me.sql");
const modPath = process.env.PGLITE_MODULE;
if (!modPath) { console.error("Set PGLITE_MODULE (see header)."); process.exit(2); }
const { PGlite } = await import(pathToFileURL(modPath).href);
const db = new PGlite();

const U = { amy: "00000000-0000-4000-8000-00000000000a", ben: "00000000-0000-4000-8000-00000000000b", cal: "00000000-0000-4000-8000-00000000000c", eve: "00000000-0000-4000-8000-00000000000e" };
const C = { direct: "10000000-0000-4000-8000-000000000001", group: "10000000-0000-4000-8000-000000000002", crisis: "10000000-0000-4000-8000-000000000003" };

// Live-shaped stub (columns, constraints and policies as read from production, 2026-12-11).
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated;
create table public.p2p_profiles (id uuid primary key, full_name text);
create table public.p2p_conversations (id uuid primary key, type text not null, crisis_type text, is_pinned_by_system boolean default false);
create table public.p2p_conversation_members (conversation_id uuid not null references p2p_conversations(id) on delete cascade,
  user_id uuid not null references p2p_profiles(id) on delete cascade, joined_at timestamptz default now(), last_read_at timestamptz, role text,
  primary key (conversation_id, user_id));
create table public.p2p_messages (id uuid primary key default gen_random_uuid(), conversation_id uuid not null references p2p_conversations(id) on delete cascade,
  sender_id uuid references p2p_profiles(id), body text, created_at timestamptz not null default clock_timestamp());
create table public.p2p_conversation_settings (id uuid primary key default gen_random_uuid(), user_id uuid not null references p2p_profiles(id) on delete cascade,
  conversation_id uuid not null references p2p_conversations(id) on delete cascade, is_pinned boolean not null default false, is_favourite boolean not null default false,
  is_muted boolean not null default false, pinned_at timestamptz, favourited_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id, conversation_id));
alter table p2p_conversation_settings enable row level security;
create policy conversation_settings_own on p2p_conversation_settings for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table p2p_conversation_members enable row level security;
create policy conversation_members_select on p2p_conversation_members for select to authenticated using (true);
create policy conversation_members_update on p2p_conversation_members for update to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on p2p_conversation_settings to authenticated, anon;
grant select, update on p2p_conversation_members to authenticated;
grant select on p2p_conversations, p2p_messages, p2p_profiles to authenticated;
`);

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${d}`); } };
async function as(user, fn) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ""]);
  await db.exec(user ? "set role authenticated" : "set role anon");
  try { return await fn(); } finally { await db.exec("reset role"); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
}
async function expectError(n, fn, code) {
  try { await fn(); ok(n, false, "(no error)"); } catch (e) { ok(n, !code || e.code === code, `(got ${e.code}: ${e.message})`); }
}
const remove = (conv, mode) => db.query(`select p2p_chat_remove_for_me($1, $2) as at`, [conv, mode]);
const settings = async (u, c) => (await db.query(`select * from p2p_conversation_settings where user_id=$1 and conversation_id=$2`, [u, c])).rows[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const migration = readFileSync(MIGRATION, "utf8");
await db.exec(migration);
await db.exec(migration);
ok("migration re-runs cleanly", true);

for (const [k, id] of Object.entries(U)) await db.query(`insert into p2p_profiles values ($1,$2)`, [id, k]);
await db.query(`insert into p2p_conversations (id, type) values ($1,'direct'), ($2,'group')`, [C.direct, C.group]);
await db.query(`insert into p2p_conversations (id, type, crisis_type, is_pinned_by_system) values ($1,'direct','crisis',true)`, [C.crisis]);
await db.exec(`insert into p2p_conversation_members (conversation_id, user_id) values
  ('${C.direct}','${U.amy}'),('${C.direct}','${U.ben}'),('${C.group}','${U.amy}'),('${C.group}','${U.ben}'),('${C.group}','${U.cal}'),('${C.crisis}','${U.amy}')`);
const say = async (conv, who, body = "hi") => (await db.query(`insert into p2p_messages (conversation_id, sender_id, body) values ($1,$2,$3) returning id, created_at`, [conv, who, body])).rows[0];
await say(C.direct, U.ben, "old 1"); await say(C.direct, U.amy, "old 2"); await say(C.group, U.cal, "group old");
// Amy pinned + favourited the chat earlier (existing settings row must be updated, not duplicated)
await db.query(`insert into p2p_conversation_settings (user_id, conversation_id, is_pinned, is_favourite) values ($1,$2,true,true)`, [U.amy, C.direct]);
const before = { messages: (await db.query(`select count(*)::int n from p2p_messages`)).rows[0].n, members: (await db.query(`select count(*)::int n from p2p_conversation_members`)).rows[0].n };

// ── Delete chat for me ────────────────────────────────────────────────────
await sleep(5);
const del = await as(U.amy, () => remove(C.direct, "delete"));
const at = del.rows[0].at;
let st = await settings(U.amy, C.direct);
ok("delete: hidden_at and cleared_at set to the server time", st && +st.hidden_at === +at && +st.cleared_at === +at);
ok("delete: unpins (so it doesn't sit at the top when it comes back); favourite kept", st.is_pinned === false && st.is_favourite === true);
ok("delete: still one settings row", (await db.query(`select count(*)::int n from p2p_conversation_settings where user_id=$1 and conversation_id=$2`, [U.amy, C.direct])).rows[0].n === 1);
ok("delete: nothing deleted — every message and member is still there",
  (await db.query(`select count(*)::int n from p2p_messages`)).rows[0].n === before.messages && (await db.query(`select count(*)::int n from p2p_conversation_members`)).rows[0].n === before.members);
ok("delete: Ben's side untouched (no settings row created for him)", !(await settings(U.ben, C.direct)));
const amyMember = (await db.query(`select last_read_at from p2p_conversation_members where conversation_id=$1 and user_id=$2`, [C.direct, U.amy])).rows[0];
ok("delete: marked read for Amy (old messages stop counting as unread)", amyMember.last_read_at && +amyMember.last_read_at >= +at);
const benMember = (await db.query(`select last_read_at from p2p_conversation_members where conversation_id=$1 and user_id=$2`, [C.direct, U.ben])).rows[0];
ok("delete: Ben's read state untouched", benMember.last_read_at === null);

// The client rule (lib/chatRemovalRules.ts isHiddenForMe): hidden while no message is newer than hidden_at
const newest = async (c) => (await db.query(`select max(created_at) m from p2p_messages where conversation_id=$1`, [c])).rows[0].m;
ok("hidden while nothing newer exists", +(await newest(C.direct)) <= +st.hidden_at);
await sleep(5);
const fresh = await say(C.direct, U.ben, "new after delete");
ok("comes back: Ben's new message is newer than hidden_at", +fresh.created_at > +st.hidden_at);
const visibleToAmy = (await db.query(`select body from p2p_messages where conversation_id=$1 and created_at > $2 order by created_at`, [C.direct, st.cleared_at])).rows.map((r) => r.body);
ok("after it comes back Amy sees only the new message (history cleared for her)", visibleToAmy.join() === "new after delete");
ok("Ben still sees the full history", (await db.query(`select count(*)::int n from p2p_messages where conversation_id=$1`, [C.direct])).rows[0].n === 3);

// ── Clear chat ───────────────────────────────────────────────────────────
await sleep(5);
const clr = await as(U.amy, () => remove(C.group, "clear"));
st = await settings(U.amy, C.group);
ok("clear: cleared_at set, chat NOT hidden", +st.cleared_at === +clr.rows[0].at && st.hidden_at === null);
ok("clear: group membership unchanged (Amy still a member)", (await db.query(`select 1 from p2p_conversation_members where conversation_id=$1 and user_id=$2`, [C.group, U.amy])).rows.length === 1);
ok("clear: other members unaffected", !(await settings(U.cal, C.group)) && !(await settings(U.ben, C.group)));
// clear after a delete keeps the delete's hidden_at
await sleep(5);
await as(U.amy, () => remove(C.direct, "clear"));
const st2 = await settings(U.amy, C.direct);
ok("clear after delete keeps hidden_at, moves cleared_at", +st2.hidden_at === +at && +st2.cleared_at > +at);

// ── Delete a group chat: stays a member ──────────────────────────────────
await as(U.cal, () => remove(C.group, "delete"));
ok("group delete: Cal is still a member of the group", (await db.query(`select 1 from p2p_conversation_members where conversation_id=$1 and user_id=$2`, [C.group, U.cal])).rows.length === 1);
ok("group delete: group messages untouched", (await db.query(`select count(*)::int n from p2p_messages where conversation_id=$1`, [C.group])).rows[0].n === 1);

// ── Refusals ─────────────────────────────────────────────────────────────
await expectError("an outsider can't delete someone else's chat", () => as(U.eve, () => remove(C.direct, "delete")), "42501");
ok("…and nothing was written for the outsider", !(await settings(U.eve, C.direct)));
await expectError("signed out: refused", () => as(null, () => remove(C.direct, "delete")));
await expectError("support (crisis) threads can't be deleted", () => as(U.amy, () => remove(C.crisis, "delete")), "42501");
await expectError("…or cleared", () => as(U.amy, () => remove(C.crisis, "clear")), "42501");
await expectError("unknown mode refused", () => as(U.amy, () => remove(C.direct, "nuke")), "22023");
// RLS: nobody can read or set another person's hidden/cleared state directly
const peek = await as(U.ben, () => db.query(`select * from p2p_conversation_settings where user_id=$1`, [U.amy]));
ok("Ben can't see Amy's chat settings (RLS)", peek.rows.length === 0);
await expectError("Ben can't write a settings row for Amy (RLS)", () => as(U.ben, () => db.query(`insert into p2p_conversation_settings (user_id, conversation_id, hidden_at) values ($1,$2,now())`, [U.amy, C.group])));
// Grants
const g = (await db.query(`select has_function_privilege('anon', 'p2p_chat_remove_for_me(uuid,text)', 'execute') a, has_function_privilege('authenticated', 'p2p_chat_remove_for_me(uuid,text)', 'execute') u`)).rows[0];
ok("execute: signed-in users only (not anon)", g.a === false && g.u === true);

console.log(`chat-deletion-db-test (migration 271): ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
