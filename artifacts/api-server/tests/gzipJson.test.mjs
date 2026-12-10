// gzipJson middleware: big JSON answers are gzipped for callers that accept it; small ones, other callers and
// non-JSON answers are unchanged; the content survives the round trip.
import { createRequire } from "node:module"; import path from "node:path"; import zlib from "node:zlib"; import http from "node:http";
import { writeFileSync, rmSync, mkdirSync } from "node:fs"; import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(path.join(root, "package.json")); const { build } = req("esbuild"); const express = req("express");
let pass = 0, fail = 0; const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${d}`); } };
const tmp = path.join(root, "tests", `.tmp-gzip-${process.pid}`); mkdirSync(tmp, { recursive: true });
let server;
try {
  const out = await build({ entryPoints: [path.join(root, "src/lib/gzipJson.ts")], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent" });
  const f = path.join(tmp, "g.mjs"); writeFileSync(f, out.outputFiles[0].text); const { gzipJson } = await import(pathToFileURL(f).href);
  const big = { plans: Array.from({ length: 500 }, (_, i) => ({ id: i, title: `Plan ${i}`, description: "A long description that repeats. ".repeat(20) })) };
  const app = express(); app.use(gzipJson());
  app.get("/big", (_q, r) => r.json(big)); app.get("/small", (_q, r) => r.json({ ok: true }));
  app.get("/err", (_q, r) => r.status(404).json({ error: "x".repeat(2000) })); app.get("/text", (_q, r) => r.send("hello ".repeat(500)));
  server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
  const get = (p, enc) => new Promise((resolve) => http.get({ host: "127.0.0.1", port: server.address().port, path: p, headers: enc ? { "accept-encoding": enc } : {} }, (res) => {
    const chunks = []; res.on("data", (c) => chunks.push(c)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })); }));
  const g = await get("/big", "gzip, deflate, br");
  const unpacked = JSON.parse(zlib.gunzipSync(g.body).toString());
  ok("big JSON is gzipped for callers that accept it", g.headers["content-encoding"] === "gzip" && g.headers["content-type"].startsWith("application/json") && /Accept-Encoding/.test(g.headers.vary ?? ""));
  ok("content is identical after unpacking", JSON.stringify(unpacked) === JSON.stringify(big));
  const plain = await get("/big");
  ok("much smaller than the plain answer", g.body.length < plain.body.length / 5, `${g.body.length} vs ${plain.body.length}`);
  ok("callers that don't accept gzip get plain JSON", !plain.headers["content-encoding"] && JSON.parse(plain.body.toString()).plans.length === 500);
  const s = await get("/small", "gzip"); ok("small answers stay plain", !s.headers["content-encoding"] && JSON.parse(s.body.toString()).ok === true);
  const e = await get("/err", "gzip"); ok("status codes are kept", e.status === 404 && e.headers["content-encoding"] === "gzip" && JSON.parse(zlib.gunzipSync(e.body).toString()).error.length === 2000);
  const t = await get("/text", "gzip"); ok("non-JSON answers are untouched", !t.headers["content-encoding"] && t.body.toString().startsWith("hello"));
} catch (e) { fail++; console.log("FAIL crashed", e?.stack ?? e); }
finally { server?.close(); rmSync(tmp, { recursive: true, force: true }); }
console.log(`gzipJson (api): ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
