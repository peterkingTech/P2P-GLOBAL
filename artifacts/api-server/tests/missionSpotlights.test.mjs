// Mission Spotlights (owner brief 2026-12-14; migration 281). Runs the real routes/missionSpotlights.ts (+ the real
// lib/missionsNet.ts) over HTTP against an in-memory database. Identity comes from a fake token map, so "who is asking"
// is always the verified caller; admin roles come from a fake Admin Centre session.
import { createRequire } from "node:module";
import { writeFileSync, rmSync, mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(path.join(root, "package.json"));
const { build } = req("esbuild");
const express = req("express");
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${d}`); } };
const tmp = path.join(root, "tests", `.tmp-spotlights-${process.pid}`);
mkdirSync(tmp, { recursive: true });

const T = {};
const AUDIT = [];
const like = (v, pat) => new RegExp("^" + String(pat).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", "i").test(String(v ?? ""));
function makeDb() {
  return {
    from(table) {
      const q = { op: "select", f: [], payload: null, single: false, maybe: false, head: false, count: false };
      const rows = () => (T[table] ??= []);
      const test = (r, [op, k, v]) => op === "eq" ? r[k] === v : op === "neq" ? r[k] !== v : op === "in" ? v.includes(r[k]) : op === "is" ? (r[k] ?? null) === v
        : op === "ilike" ? like(r[k], v) : op === "contains" ? v.every((x) => (r[k] ?? []).includes(x)) : true;
      const match = (r) => q.f.every((c) => test(r, c));
      const exec = () => {
        let data;
        if (q.op === "insert") {
          const list = (Array.isArray(q.payload) ? q.payload : [q.payload]).map((p) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...p }));
          if (table === "p2p_mission_spotlight_claims" && list.some((n) => rows().some((r) => r.profile_id === n.profile_id && r.claimant_user_id === n.claimant_user_id && (r.status ?? "pending") === "pending")))
            return { data: null, error: { code: "23505", message: "duplicate" } };
          for (const n of list) {
            if (table === "p2p_mission_profiles") Object.assign(n, { is_spotlight: false, management: "owner_managed", spotlight_status: "draft", social_links: {}, areas: [], focus: [], contact_public: false, ...n });
            if (table === "p2p_mission_spotlight_claims") n.status ??= "pending";
            if (table === "p2p_mission_spotlight_reports") n.status ??= "open";
          }
          rows().push(...list); data = list;
        } else if (q.op === "update") { const hit = rows().filter(match); hit.forEach((r) => Object.assign(r, q.payload)); data = hit; }
        else if (q.op === "delete") { data = rows().filter(match); T[table] = rows().filter((r) => !match(r)); }
        else data = rows().filter(match);
        data = data.map((r) => ({ ...r }));
        if (q.head) return { data: null, count: data.length, error: null };
        if (q.single && data.length !== 1) return { data: null, error: { message: "not single" } };
        return { data: q.single || q.maybe ? data[0] ?? null : data, error: null, count: q.count ? data.length : null };
      };
      const c = {
        select(_cols, opts) { if (opts?.head) q.head = true; if (opts?.count) q.count = true; return c; },
        insert(p) { q.op = "insert"; q.payload = p; return c; }, update(p) { q.op = "update"; q.payload = p; return c; }, delete() { q.op = "delete"; return c; },
        upsert(p) { q.op = "insert"; q.payload = p; return c; },
        eq(k, v) { q.f.push(["eq", k, v]); return c; }, neq(k, v) { q.f.push(["neq", k, v]); return c; }, in(k, v) { q.f.push(["in", k, v]); return c; },
        is(k, v) { q.f.push(["is", k, v]); return c; }, ilike(k, v) { q.f.push(["ilike", k, v]); return c; }, contains(k, v) { q.f.push(["contains", k, v]); return c; },
        or() { return c; }, order() { return c; }, limit() { return c; }, maybeSingle() { q.maybe = true; return c; }, single() { q.single = true; return c; },
        then(res, rej) { try { res(exec()); } catch (e) { rej(e); } },
      };
      return c;
    },
    storage: { from: () => ({ createSignedUrls: async (paths) => ({ data: paths.map((p) => ({ path: p, signedUrl: `signed:${p}` })) }) }) },
  };
}
globalThis.__spotDb = makeDb();
globalThis.__audit = AUDIT;

const MEMBER = randomUUID(), PASTOR = randomUUID(), OTHER = randomUUID(), CONTENT = randomUUID(), VERIFIER = randomUUID();
globalThis.__tokens = { tM: MEMBER, tP: PASTOR, tO: OTHER, tC: CONTENT, tV: VERIFIER };
globalThis.__adminRoles = { [CONTENT]: ["admin_content"], [VERIFIER]: ["admin_verification"] };
T.p2p_profiles = [[MEMBER, "Mary", "student"], [PASTOR, "Paul", "student"], [OTHER, "Olu", "student"], [CONTENT, "Cara", "admin_content"], [VERIFIER, "Vic", "admin_verification"]]
  .map(([id, full_name, role]) => ({ id, full_name, role, username: full_name.toLowerCase(), email: `${full_name}@x.test` }));
const CHURCH = randomUUID();
T.p2p_churches = [{ id: CHURCH, name: "Grace Chapel", created_by: OTHER, is_verified: false, city: "Lagos", country: "Nigeria" }];
T.p2p_church_members = [{ church_id: CHURCH, user_id: PASTOR, role: "senior_pastor", is_active: true }];
for (const t of ["p2p_mission_profiles", "p2p_mission_profile_managers", "p2p_mission_profile_activity", "p2p_mission_spotlight_claims", "p2p_mission_spotlight_reports", "p2p_notifications", "p2p_mission_posts"]) T[t] = [];

const mocks = {
  supabase: `export const supabaseServiceRole = globalThis.__spotDb; export const supabase = globalThis.__spotDb;
    export async function verifyCaller(req) { const t = (req.headers.authorization || "").replace("Bearer ", ""); return globalThis.__tokens[t] ?? null; }`,
  adminAuth: `export async function requireAdmin(req, res, next) {
      const id = globalThis.__tokens[(req.headers.authorization || "").replace("Bearer ", "")];
      const roles = id ? globalThis.__adminRoles[id] : null;
      if (!roles) { res.status(id ? 403 : 401).json({ error: "Admin access required." }); return; }
      req.adminUserId = id; req.adminRoles = roles; req.adminRole = roles[0]; next(); }
    export function requireRole(...allowed) { return (req, res, next) => { const r = req.adminRoles || []; if (!r.includes("super_admin") && !r.some((x) => allowed.includes(x))) { res.status(403).json({ error: "role" }); return; } next(); }; }`,
  adminIdentity: `export async function activeAccount(id) { const r = globalThis.__adminRoles[id]; return r ? { roles: r } : null; }
    export async function audit(e) { globalThis.__audit.push(e); }`,
};
const plugin = { name: "m", setup(b) {
  b.onResolve({ filter: /(lib\/supabase|middleware\/adminAuth|lib\/adminIdentity)$/ }, (a) => ({ path: a.path.split("/").pop(), namespace: "m" }));
  b.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: "supabase", namespace: "m" }));
  b.onLoad({ filter: /.*/, namespace: "m" }, (a) => ({ loader: "js", contents: mocks[a.path] }));
} };

let server;
try {
  const out = await build({ entryPoints: [path.join(root, "src/routes/missionSpotlights.ts")], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent", plugins: [plugin], external: ["express"] });
  const f = path.join(tmp, "spotlights.mjs"); writeFileSync(f, out.outputFiles[0].text);
  const { default: spotlights } = await import(pathToFileURL(f).href);
  const app = express(); app.use(express.json()); app.use("/s", spotlights);
  server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/s`;
  const call = async (method, p, token, body) => {
    const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {} return { s: r.status, j };
  };
  const prof = (id) => T.p2p_mission_profiles.find((p) => p.id === id);
  const managers = (id) => T.p2p_mission_profile_managers.filter((m) => m.profile_id === id);

  // ── Who may create what ──
  ok("sign-in required", (await call("GET", "/me/options")).s === 401);
  const opt = await call("GET", "/me/options", "tM");
  ok("member: no admin options", opt.s === 200 && opt.j.isSpotlightAdmin === false && opt.j.churches.length === 0);
  ok("admin: sees the curated option", (await call("GET", "/me/options", "tC")).j.isSpotlightAdmin === true);
  const optP = await call("GET", "/me/options", "tP");
  ok("pastor: their P2P church is offered", optP.j.churches.length === 1 && optP.j.churches[0].id === CHURCH);
  ok("member can't create a curated Spotlight", (await call("POST", "/admin/create", "tM", { kind: "individual", name: "Evangelist A" })).s === 403);
  ok("member can't create for a church they don't lead", (await call("POST", "/", "tM", { mode: "church", churchId: CHURCH })).s === 403);
  ok("member can't turn someone else's account into a Spotlight", (await call("POST", "/", "tM", { mode: "account", accountId: randomUUID() })).s === 403);

  // ── P2P-curated Spotlight for someone who is not on P2P ──
  const c1 = await call("POST", "/admin/create", "tC", { kind: "individual", name: "Evangelist A", description: "Preaches across West Africa.", countryCode: "gh", contactEmail: "office@evangelist.test", attribution: "From the ministry's public website, 2026." });
  const SP = c1.j?.id;
  ok("admin creates a curated individual Spotlight", c1.s === 200 && !!SP);
  ok("curated: no owner, no login, no managers", prof(SP)?.owner_user_id === null && prof(SP)?.management === "p2p_curated" && managers(SP).length === 0);
  ok("curated: starts draft and UNVERIFIED", prof(SP)?.spotlight_status === "draft" && prof(SP)?.verification_status === "unverified");
  ok("curated: country normalised", prof(SP)?.country_code === "GH");
  ok("creation audited", AUDIT.some((a) => a.action === "mission_spotlight_create" && a.targetId === SP));
  ok("draft curated is not visible to members", (await call("GET", `/${SP}`, "tM")).s === 404);
  ok("draft curated is not in discovery", !(await call("GET", "/", "tM")).j.spotlights.some((s) => s.id === SP));
  const dup = await call("POST", "/admin/create", "tC", { kind: "individual", name: "evangelist a" });
  ok("duplicate name is caught (409 + the match)", dup.s === 409 && dup.j.duplicates?.[0]?.id === SP);
  const pub0 = await call("POST", `/admin/${SP}/visibility`, "tC", { status: "published" });
  ok("publish needs the required fields (logo)", pub0.s === 400 && /logo/.test(pub0.j.error));
  ok("logo path must be the admin's own upload folder", (await call("PATCH", `/admin/${SP}`, "tC", { logoPath: `${MEMBER}/x.jpg` })).s === 200 && !prof(SP).logo_path);
  await call("PATCH", `/admin/${SP}`, "tC", { logoPath: `${CONTENT}/logo.jpg`, socialLinks: { youtube: "youtube.com/@evangelista", bogus: "https://x" } });
  ok("social links: only known networks, https added", prof(SP).social_links.youtube === "https://youtube.com/@evangelista" && !("bogus" in prof(SP).social_links));
  ok("admin publishes", (await call("POST", `/admin/${SP}/visibility`, "tC", { status: "published" })).s === 200 && prof(SP).spotlight_status === "published");
  ok("publishing never verifies", prof(SP).verification_status === "unverified");
  const disc = await call("GET", "/", "tM");
  const seen = disc.j.spotlights.find((s) => s.id === SP);
  ok("published curated is in discovery, marked curated", !!seen && seen.curated === true && seen.verified === false);
  ok("private contact hidden from members", seen && seen.contact === null);
  ok("discovery filters by type", !(await call("GET", "/?type=church", "tM")).j.spotlights.some((s) => s.id === SP));
  const asAdmin = await call("GET", `/${SP}`, "tC");
  ok("admins see the private contact", asAdmin.j.spotlight.contact?.email === "office@evangelist.test");
  const asMember = await call("GET", `/${SP}`, "tM");
  ok("member: can claim, can't manage", asMember.j.canClaim === true && asMember.j.canManage === false);
  ok("member can't edit a curated Spotlight", (await call("PATCH", `/${SP}`, "tM", { description: "x" })).s === 403);

  // ── Claim ──
  ok("claim needs a relationship", (await call("POST", `/${SP}/claims`, "tM", { onBehalf: "self" })).s === 400);
  ok("church claim needs a church they lead", (await call("POST", `/${SP}/claims`, "tM", { onBehalf: "church", churchId: CHURCH, relationship: "member" })).s === 403);
  const cl = await call("POST", `/${SP}/claims`, "tM", { onBehalf: "self", relationship: "This is me", evidence: "Ministry website lists this email.", contactEmail: "me@x.test" });
  ok("member claims", cl.s === 200 && cl.j.status === "pending");
  ok("one open claim at a time", (await call("POST", `/${SP}/claims`, "tM", { onBehalf: "self", relationship: "again" })).s === 409);
  const cl2 = await call("POST", `/${SP}/claims`, "tO", { onBehalf: "self", relationship: "Also me" });
  ok("a second person may also claim", cl2.s === 200);
  ok("claiming changes nothing yet", prof(SP).management === "p2p_curated" && prof(SP).owner_user_id === null && managers(SP).length === 0);
  const q = await call("GET", "/admin/claims", "tC");
  ok("admins see both claims with the evidence", q.j.claims.length === 2 && q.j.claims.some((c) => c.evidence === "Ministry website lists this email."));
  ok("members can't open the claims queue", (await call("GET", "/admin/claims", "tM")).s === 403);
  ok("a decision needs a note", (await call("POST", `/admin/claims/${cl.j.id}`, "tC", { approve: true })).s === 400);
  ok("approve", (await call("POST", `/admin/claims/${cl.j.id}`, "tC", { approve: true, note: "Confirmed by phone with the ministry office." })).s === 200);
  ok("approved: claimant owns the SAME Spotlight (no new profile)", prof(SP).owner_user_id === MEMBER && prof(SP).management === "owner_managed" && T.p2p_mission_profiles.length === 1);
  ok("approved: owner row with their own login", managers(SP).some((m) => m.user_id === MEMBER && m.role === "owner" && m.status === "active"));
  ok("approved: the other claim is closed", T.p2p_mission_spotlight_claims.find((c) => c.id === cl2.j.id)?.status === "rejected");
  ok("approved: history + audit + notification", T.p2p_mission_profile_activity.some((a) => a.profile_id === SP && a.action === "ownership_assigned")
    && AUDIT.some((a) => a.action === "mission_spotlight_claim_approve") && T.p2p_notifications.some((n) => n.user_id === MEMBER && /approved/.test(n.title)));
  ok("approved: still not verified", prof(SP).verification_status === "unverified");
  ok("an owned Spotlight can't be claimed again", (await call("POST", `/${SP}/claims`, "tO", { onBehalf: "self", relationship: "me" })).s === 409);
  ok("P2P can no longer edit its content", (await call("PATCH", `/admin/${SP}`, "tC", { description: "x" })).s === 403);
  ok("the owner edits it now", (await call("PATCH", `/${SP}`, "tM", { vision: "Every village hears." })).s === 200 && prof(SP).vision === "Every village hears.");
  ok("published: a required field can't be emptied", (await call("PATCH", `/${SP}`, "tM", { description: "" })).s === 400 && !!prof(SP).description);

  // Representative of a person (their ministry office) claims an individual Spotlight.
  const c2 = await call("POST", "/admin/create", "tC", { kind: "individual", name: "Pastor B", description: "Church planter.", countryCode: "KE" });
  await call("PATCH", `/admin/${c2.j.id}`, "tC", { logoPath: `${CONTENT}/b.jpg` });
  await call("POST", `/admin/${c2.j.id}/visibility`, "tC", { status: "published" });
  const rc = await call("POST", `/${c2.j.id}/claims`, "tP", { onBehalf: "organisation", relationship: "Pastor B's ministry office manager" });
  ok("a representative may claim a person's Spotlight", rc.s === 200);
  ok("approve the representative", (await call("POST", `/admin/claims/${rc.j.id}`, "tC", { approve: true, note: "Letter of authority on ministry letterhead." })).s === 200);
  ok("representative manages it as owner, but it is NOT linked as their personal profile",
    prof(c2.j.id).owner_user_id === null && prof(c2.j.id).management === "owner_managed" && managers(c2.j.id).some((m) => m.user_id === PASTOR && m.role === "owner" && m.status === "active"));
  ok("the representative edits it", (await call("PATCH", `/${c2.j.id}`, "tP", { vision: "Plant 100 churches." })).s === 200);

  ok("the owner can't be removed by P2P revoke", (await call("POST", `/admin/${SP}/admins/${MEMBER}/revoke`, "tC", { reason: "test" })).s === 403);

  // ── Verification is a separate, explicit decision ──
  ok("content admin can't verify", (await call("POST", `/admin/${SP}/verification`, "tC", { decision: "verified", note: "x" })).s === 403);
  ok("verification needs how it was verified", (await call("POST", `/admin/${SP}/verification`, "tV", { decision: "verified" })).s === 400);
  ok("verification admin verifies", (await call("POST", `/admin/${SP}/verification`, "tV", { decision: "verified", note: "ID + ministry registration checked." })).s === 200 && prof(SP).verification_status === "verified");

  // ── Members' own Spotlights ──
  const n1 = await call("POST", "/", "tO", { mode: "new", kind: "ministry", name: "Harvest Ministry", description: "Rural outreach.", countryCode: "NG" });
  const MIN = n1.j?.id;
  ok("member creates a ministry Spotlight, they own it", n1.s === 200 && prof(MIN)?.is_spotlight === true && managers(MIN).some((m) => m.user_id === OTHER && m.role === "owner"));
  ok("member's Spotlight starts unverified", prof(MIN).verification_status === "unverified" && prof(MIN).management === "owner_managed");
  ok("publish needs a logo", (await call("POST", `/${MIN}/publish`, "tO", {})).s === 400);
  await call("PATCH", `/${MIN}`, "tO", { logoPath: `${OTHER}/l.jpg` });
  ok("member publishes", (await call("POST", `/${MIN}/publish`, "tO", {})).s === 200 && prof(MIN).spotlight_status === "published");
  ok("someone else can't publish it", (await call("POST", `/${MIN}/publish`, "tM", { publish: false })).s === 403);
  const s1 = await call("POST", "/", "tM", { mode: "self", description: "Missionary nurse" });
  ok("'myself' reuses their existing individual profile (no duplicate)", s1.s === 200 && s1.j.id === SP && T.p2p_mission_profiles.filter((p) => p.owner_user_id === MEMBER).length === 1);
  const ch = await call("POST", "/", "tP", { mode: "church", churchId: CHURCH, description: "Grace Chapel missions" });
  ok("pastor creates the church Spotlight (linked, not duplicated)", ch.s === 200 && prof(ch.j.id)?.church_id === CHURCH && prof(ch.j.id)?.is_spotlight === true);
  ok("asking again reuses the same church profile", (await call("POST", "/", "tP", { mode: "church", churchId: CHURCH })).j.id === ch.j.id);

  // ── Hide, reports, content removal ──
  ok("hiding needs a reason", (await call("POST", `/admin/${MIN}/visibility`, "tC", { status: "hidden" })).s === 400);
  ok("admin hides it", (await call("POST", `/admin/${MIN}/visibility`, "tC", { status: "hidden", reason: "Unauthorised sermon videos." })).s === 200 && prof(MIN).spotlight_status === "hidden");
  ok("owner can't un-hide it", (await call("POST", `/${MIN}/publish`, "tO", {})).s === 403);
  ok("hidden: gone for members, owner still sees it", (await call("GET", `/${MIN}`, "tM")).s === 404 && (await call("GET", `/${MIN}`, "tO")).s === 200);
  ok("owner told why", T.p2p_notifications.some((n) => n.user_id === OTHER && /Unauthorised sermon videos/.test(n.message)));
  ok("report needs a reason", (await call("POST", `/${SP}/reports`, "tO", {})).s === 400);
  ok("member reports", (await call("POST", `/${SP}/reports`, "tO", { reason: "copyright", details: "Uses my photos." })).s === 200);
  const rq = await call("GET", "/admin/reports", "tC");
  ok("admins see the report", rq.j.reports.length === 1 && rq.j.reports[0].spotlight.id === SP);
  ok("resolving needs what was done", (await call("POST", `/admin/reports/${rq.j.reports[0].id}`, "tC", { outcome: "resolved" })).s === 400);
  ok("resolve", (await call("POST", `/admin/reports/${rq.j.reports[0].id}`, "tC", { outcome: "resolved", resolution: "Owner replaced the photos." })).s === 200);
  const POST = randomUUID(); T.p2p_mission_posts.push({ id: POST, profile_id: SP, status: "published" });
  ok("admin removes misleading content (kept, status removed)", (await call("POST", `/admin/posts/${POST}/remove`, "tC", { reason: "Misleading claim." })).s === 200 && T.p2p_mission_posts[0].status === "removed");
  const h = await call("GET", `/admin/${SP}/history`, "tC");
  ok("history shows ownership, claims and reports", h.s === 200 && h.j.claims.length === 2 && h.j.reports.length === 1 && h.j.activity.some((a) => a.action === "ownership_assigned"));
} catch (e) {
  fail++; console.log("FAIL crashed", e?.stack ?? e);
} finally {
  server?.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`missionSpotlights (api): ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
