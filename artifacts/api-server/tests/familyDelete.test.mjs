// Family Circle Delete (owner 2026-12-10; migration 270): only the Family Shepherd can delete; it is a soft delete —
// marked deleted, every member "removed", invitations/links/requests closed, members told — and the family is then
// gone everywhere: details, invitations, invite links and the Shepherd's own management routes. Real routes/family.ts
// over HTTP against an in-memory database.
import { createRequire } from "node:module";
import { writeFileSync, rmSync, mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { build } = createRequire(path.join(root, "package.json"))("esbuild");
const express = createRequire(path.join(root, "package.json"))("express");
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${d}`); } };
const tmp = path.join(root, "tests", `.tmp-famdel-${process.pid}`);
mkdirSync(tmp, { recursive: true });

const T = {};
function makeDb() {
  return {
    from(table) {
      const q = { op: "select", f: [], payload: null, single: false, maybe: false, onConflict: null };
      const rows = () => (T[table] ??= []);
      const test = (r, [op, k, v]) => op === "eq" ? r[k] === v : op === "neq" ? r[k] !== v : op === "in" ? v.includes(r[k]) : op === "is" ? (r[k] ?? null) === v : true;
      const match = (r) => q.f.every((c) => test(r, c));
      const exec = () => {
        let data;
        if (q.op === "insert") { const list = (Array.isArray(q.payload) ? q.payload : [q.payload]).map((p) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...p })); rows().push(...list); data = list; }
        else if (q.op === "upsert") {
          const keys = (q.onConflict ?? "id").split(","); const p = q.payload;
          const hit = rows().find((r) => keys.every((k) => r[k] === p[k]));
          if (hit) { Object.assign(hit, p); data = [hit]; } else { const n = { id: randomUUID(), ...p }; rows().push(n); data = [n]; }
        }
        else if (q.op === "update") { const hit = rows().filter(match); hit.forEach((r) => Object.assign(r, q.payload)); data = hit; }
        else if (q.op === "delete") { data = rows().filter(match); T[table] = rows().filter((r) => !match(r)); }
        else data = rows().filter(match);
        data = data.map((r) => ({ ...r }));
        if (q.single && data.length !== 1) return { data: null, error: { message: "not single" } };
        return { data: q.single || q.maybe ? data[0] ?? null : data, error: null };
      };
      const c = {
        select() { return c; }, insert(p) { q.op = "insert"; q.payload = p; return c; }, update(p) { q.op = "update"; q.payload = p; return c; },
        delete() { q.op = "delete"; return c; }, upsert(p, o) { q.op = "upsert"; q.payload = p; q.onConflict = o?.onConflict ?? null; return c; },
        eq(k, v) { q.f.push(["eq", k, v]); return c; }, neq(k, v) { q.f.push(["neq", k, v]); return c; }, in(k, v) { q.f.push(["in", k, v]); return c; },
        is(k, v) { q.f.push(["is", k, v]); return c; }, or() { return c; }, order() { return c; }, limit() { return c; },
        maybeSingle() { q.maybe = true; return c; }, single() { q.single = true; return c; },
        then(res, rej) { try { res(exec()); } catch (e) { rej(e); } },
      };
      return c;
    },
  };
}
globalThis.__famDb = makeDb();

const SHEP = randomUUID(), CO = randomUUID(), KID = randomUUID(), INVITEE = randomUUID(), ASKER = randomUUID(), OTHER_SHEP = randomUUID();
const FAM = randomUUID(), OTHER_FAM = randomUUID(), INV = randomUUID(), LINK = randomUUID();
T.p2p_profiles = [SHEP, CO, KID, INVITEE, ASKER, OTHER_SHEP].map((id, i) => ({ id, full_name: ["Sam", "Cora", "Kim", "Ivy", "Ash", "Oli"][i], photo_url: null }));
T.p2p_families = [{ id: FAM, name: "The Okafors", shepherd_id: SHEP, deleted_at: null, deleted_by: null }, { id: OTHER_FAM, name: "The Bello", shepherd_id: OTHER_SHEP, deleted_at: null, deleted_by: null }];
T.p2p_family_members = [
  { id: randomUUID(), family_id: FAM, user_id: SHEP, role: "shepherd", status: "active" },
  { id: randomUUID(), family_id: FAM, user_id: CO, role: "co_shepherd", status: "active" },
  { id: randomUUID(), family_id: FAM, user_id: KID, role: "child", status: "active" },
  { id: randomUUID(), family_id: OTHER_FAM, user_id: OTHER_SHEP, role: "shepherd", status: "active" },
];
T.p2p_family_invitations = [{ id: INV, family_id: FAM, invited_by: SHEP, invited_user_id: INVITEE, role: "adult", status: "pending" }];
T.p2p_family_invite_links = [{ id: LINK, family_id: FAM, token_hash: "a".repeat(64), role: "adult", revoked_at: null, use_count: 0, max_uses: 10, expires_at: null }];
T.p2p_family_join_requests = [{ id: randomUUID(), family_id: FAM, user_id: ASKER, role: "adult", status: "pending" }];
T.p2p_notifications = [];

const mocks = {
  supabase: "export const supabaseServiceRole = globalThis.__famDb; export const verifyCaller = async (req) => req.headers['x-test-user'] || null;",
  communityLeadership: "export const hasGranted = async () => false; export const titlesByMember = async () => new Map();",
};
const plugin = { name: "m", setup(b) {
  b.onResolve({ filter: /(^|\/)(supabase|communityLeadership)$/ }, (a) => ({ path: a.path.split("/").pop(), namespace: "m" }));
  b.onLoad({ filter: /.*/, namespace: "m" }, (a) => ({ loader: "js", contents: mocks[a.path] }));
} };

let server;
try {
  const out = await build({ entryPoints: [path.join(root, "src/routes/family.ts")], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent", plugins: [plugin], external: ["express"] });
  const f = path.join(tmp, "family.mjs"); writeFileSync(f, out.outputFiles[0].text);
  const { default: family } = await import(pathToFileURL(f).href);
  const app = express(); app.use(express.json()); app.use("/family", family);
  server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/family`;
  const call = async (method, p, user, body) => {
    const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(user ? { "x-test-user": user } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {} return { s: r.status, j };
  };
  const fam = () => T.p2p_families.find((x) => x.id === FAM);
  const status = (u) => T.p2p_family_members.find((m) => m.family_id === FAM && m.user_id === u)?.status;

  ok("delete: needs sign-in", (await call("DELETE", `/${FAM}`)).s === 401);
  ok("delete: a Co-Shepherd can't delete", (await call("DELETE", `/${FAM}`, CO)).s === 403 && !fam().deleted_at);
  ok("delete: a member can't delete", (await call("DELETE", `/${FAM}`, KID)).s === 403 && !fam().deleted_at);
  ok("delete: another family's Shepherd can't delete it", (await call("DELETE", `/${FAM}`, OTHER_SHEP)).s === 403);
  const d = await call("DELETE", `/${FAM}`, SHEP);
  ok("delete: the Shepherd deletes — marked deleted (by whom), row kept", d.s === 200 && d.j?.deleted === true && !!fam().deleted_at && fam().deleted_by === SHEP && T.p2p_families.length === 2);
  ok("delete: every member removed, the Shepherd too", [SHEP, CO, KID].every((u) => status(u) === "removed"));
  ok("delete: pending invitation cancelled, invite link revoked, join request declined",
    T.p2p_family_invitations[0].status === "cancelled" && !!T.p2p_family_invite_links[0].revoked_at && T.p2p_family_join_requests[0].status === "declined");
  ok("delete: the other members are told; not the Shepherd", T.p2p_notifications.filter((n) => n.notification_type === "family_deleted").map((n) => n.user_id).sort().join() === [CO, KID].sort().join());
  ok("delete: another family is untouched", !T.p2p_families.find((x) => x.id === OTHER_FAM).deleted_at && T.p2p_family_members.find((m) => m.family_id === OTHER_FAM).status === "active");
  ok("after: details are gone for everyone (Shepherd included)", (await call("GET", `/${FAM}`, SHEP)).s === 403 && (await call("GET", `/${FAM}`, KID)).s === 403);
  ok("after: not in anyone's family list", (await call("GET", "/mine", SHEP)).j?.families?.length === 0 && (await call("GET", "/mine", KID)).j?.families?.length === 0);
  ok("after: deleting again is 404", (await call("DELETE", `/${FAM}`, SHEP)).s === 404);
  // An invitation that slipped through still can't bring anyone back in
  T.p2p_family_invitations.push({ id: "late-inv", family_id: FAM, invited_by: SHEP, invited_user_id: INVITEE, role: "adult", status: "pending" });
  const acc = await call("POST", "/invitations/late-inv/respond", INVITEE, { action: "accept" });
  ok("after: accepting an old invitation is refused (410) and adds no one", acc.s === 410 && !T.p2p_family_members.some((m) => m.family_id === FAM && m.user_id === INVITEE));
  ok("after: the Shepherd can't remove or re-role members of the deleted family", (await call("DELETE", `/${FAM}/members/${KID}`, SHEP)).s === 404);
} catch (e) {
  fail++; console.log("FAIL crashed", e?.stack ?? e);
} finally {
  server?.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`familyDelete (api): ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
