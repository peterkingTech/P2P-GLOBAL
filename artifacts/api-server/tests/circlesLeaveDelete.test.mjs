// Circles: Leave (members) and Delete (the leader only) — owner 2026-12-10. Runs the real routes/circles.ts over HTTP
// against an in-memory database (the same fake as communication.test.mjs). Signed-in identity comes from a fake
// token → user map, so "who is asking" is always the verified caller, never a body field.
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
const tmp = path.join(root, "tests", `.tmp-circles-${process.pid}`);
mkdirSync(tmp, { recursive: true });

const T = {};
function makeDb() {
  return {
    from(table) {
      const q = { op: "select", f: [], payload: null, single: false, maybe: false, orders: [] };
      const rows = () => (T[table] ??= []);
      const test = (r, [op, k, v]) => op === "eq" ? r[k] === v : op === "neq" ? r[k] !== v : op === "in" ? v.includes(r[k]) : true;
      const match = (r) => q.f.every((c) => test(r, c));
      const exec = () => {
        let data;
        if (q.op === "insert") { const list = (Array.isArray(q.payload) ? q.payload : [q.payload]).map((p) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...p })); rows().push(...list); data = list; }
        else if (q.op === "update") { const hit = rows().filter(match); hit.forEach((r) => Object.assign(r, q.payload)); data = hit; }
        else if (q.op === "delete") { data = rows().filter(match); T[table] = rows().filter((r) => !match(r)); }
        else data = rows().filter(match);
        data = data.map((r) => ({ ...r }));
        if (q.single && data.length !== 1) return { data: null, error: { message: "not single" } };
        return { data: q.single || q.maybe ? data[0] ?? null : data, error: null };
      };
      const c = {
        select() { return c; }, insert(p) { q.op = "insert"; q.payload = p; return c; }, update(p) { q.op = "update"; q.payload = p; return c; }, delete() { q.op = "delete"; return c; },
        upsert(p) { q.op = "insert"; q.payload = p; return c; },
        eq(k, v) { q.f.push(["eq", k, v]); return c; }, neq(k, v) { q.f.push(["neq", k, v]); return c; }, in(k, v) { q.f.push(["in", k, v]); return c; },
        order() { return c; }, limit() { return c; }, maybeSingle() { q.maybe = true; return c; }, single() { q.single = true; return c; },
        then(res, rej) { try { res(exec()); } catch (e) { rej(e); } },
      };
      return c;
    },
    auth: { getUser: async (token) => (globalThis.__tokens?.[token] ? { data: { user: { id: globalThis.__tokens[token] } }, error: null } : { data: { user: null }, error: { message: "bad" } }) },
  };
}
globalThis.__circlesDb = makeDb();

const LEADER = randomUUID(), MEMBER = randomUUID(), OTHER = randomUUID(), OUTSIDER = randomUUID();
globalThis.__tokens = { tL: LEADER, tM: MEMBER, tO: OTHER, tX: OUTSIDER };
T.p2p_profiles = [LEADER, MEMBER, OTHER, OUTSIDER].map((id, i) => ({ id, full_name: ["Lea", "Mo", "Ola", "Xan"][i], photo_url: null, country: null, username: null, is_verified: false }));
const CID = randomUUID();
T.p2p_peer_circles = [{ id: CID, name: "Tuesday Circle", leader_id: LEADER, status: "active", circle_type: "open", max_members: 8, min_members: 2, language_code: "en", created_at: new Date().toISOString() }];
T.p2p_peer_circle_members = [LEADER, MEMBER, OTHER].map((u) => ({ id: randomUUID(), circle_id: CID, user_id: u, role: u === LEADER ? "leader" : "member", status: "active", joined_at: new Date().toISOString() }));
T.p2p_peer_circle_join_requests = [{ id: randomUUID(), circle_id: CID, user_id: OUTSIDER, status: "pending" }];
T.p2p_peer_circle_sessions = []; T.p2p_notifications = [];

const mocks = {
  supabase: "export const createClient = () => globalThis.__circlesDb;",
  communityLeadership: "export const titlesByMember = async () => new Map();",
  minors: "export const safeguardRefusal = () => null;",
};
const plugin = { name: "m", setup(b) {
  b.onResolve({ filter: /^@supabase\/supabase-js$/ }, () => ({ path: "supabase", namespace: "m" }));
  b.onResolve({ filter: /(communityLeadership|minors)$/ }, (a) => ({ path: a.path.split("/").pop(), namespace: "m" }));
  b.onLoad({ filter: /.*/, namespace: "m" }, (a) => ({ loader: "js", contents: mocks[a.path] }));
} };

let server;
try {
  const out = await build({ entryPoints: [path.join(root, "src/routes/circles.ts")], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent", plugins: [plugin], external: ["express"] });
  const f = path.join(tmp, "circles.mjs"); writeFileSync(f, out.outputFiles[0].text);
  const { default: circles } = await import(pathToFileURL(f).href);
  const app = express(); app.use(express.json()); app.use("/circles", circles);
  server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/circles`;
  const call = async (method, p, token, body) => {
    const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {} return { s: r.status, j };
  };
  const status = (u) => T.p2p_peer_circle_members.find((m) => m.user_id === u)?.status;

  // Leave
  ok("leave: needs sign-in", (await call("POST", `/${CID}/leave`)).s === 401);
  ok("leave: a body userId can't leave on someone else's behalf", (await call("POST", `/${CID}/leave`, null, { userId: MEMBER })).s === 401 && status(MEMBER) === "active");
  const ll = await call("POST", `/${CID}/leave`, "tL");
  ok("leave: the leader can't just leave (hand over or delete)", ll.s === 409 && /Transfer leadership/.test(ll.j?.error ?? "") && status(LEADER) === "active");
  ok("leave: a non-member is told", (await call("POST", `/${CID}/leave`, "tX")).s === 404);
  ok("leave: a member leaves", (await call("POST", `/${CID}/leave`, "tM")).s === 200 && status(MEMBER) === "left");
  const d1 = await call("GET", `/${CID}`);
  ok("leave: they're no longer listed as a member", d1.s === 200 && !d1.j.members.some((m) => m.userId === MEMBER) && d1.j.members.length === 2);
  ok("leave: leaving twice is a clear 404, not a crash", (await call("POST", `/${CID}/leave`, "tM")).s === 404);

  // Delete
  ok("delete: needs sign-in", (await call("DELETE", `/${CID}`)).s === 401);
  ok("delete: a member can't delete", (await call("DELETE", `/${CID}`, "tO")).s === 403 && T.p2p_peer_circles[0].status === "active");
  const del = await call("DELETE", `/${CID}`, "tL");
  ok("delete: the leader deletes — status deleted, members removed, pending requests closed", del.s === 200 && T.p2p_peer_circles[0].status === "deleted"
    && status(OTHER) === "removed" && status(LEADER) === "removed" && !T.p2p_peer_circle_join_requests.some((r) => r.circle_id === CID && r.status === "pending"));
  ok("delete: the remaining members are told (not the leader, not someone who had left)", T.p2p_notifications.some((n) => n.user_id === OTHER && /was deleted/.test(n.title))
    && !T.p2p_notifications.some((n) => n.user_id === LEADER || n.user_id === MEMBER));
  ok("delete: the circle row is kept (restorable), not removed", T.p2p_peer_circles.length === 1);
  ok("delete: detail is 404", (await call("GET", `/${CID}`)).s === 404);
  const list = await call("GET", "/");
  ok("delete: not in the default list", list.s === 200 && !list.j.some((c) => c.id === CID));
  const list2 = await call("GET", "/?status=deleted,active");
  ok("delete: not even when asked for status=deleted", list2.s === 200 && !list2.j.some((c) => c.id === CID));
  ok("delete: no one can ask to join it", (await call("POST", `/${CID}/join`, "tX", { userId: OUTSIDER })).s === 404);
  ok("delete: deleting again is 404", (await call("DELETE", `/${CID}`, "tL")).s === 404);
} catch (e) {
  fail++; console.log("FAIL crashed", e?.stack ?? e);
} finally {
  server?.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`circlesLeaveDelete (api): ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
