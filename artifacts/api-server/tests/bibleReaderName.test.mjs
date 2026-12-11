// "In Review" removed from TPT (owner 2026-12-11): YouVersion lists The Passion Translation as "… (In Review)" — a note
// about YouVersion's own catalogue. Readers never see it; the stored name is unchanged (admins see the original).
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { build } = createRequire(path.join(root, "package.json"))("esbuild");
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${d}`); } };
const tmp = path.join(root, "tests", `.tmp-bname-${process.pid}`); mkdirSync(tmp, { recursive: true });
try {
  const out = await build({ entryPoints: [path.join(root, "src/lib/bibleLicence.ts")], bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent" });
  const f = path.join(tmp, "l.mjs"); writeFileSync(f, out.outputFiles[0].text);
  const { readerFacingName: r } = await import(pathToFileURL(f).href);
  ok("TPT: the live stored name loses the marker", r("The Passion Translation (in review)") === "The Passion Translation");
  ok("YouVersion's own spelling too", r("The Passion Translation (In Review)") === "The Passion Translation");
  ok("'under review' and square brackets", r("Some Bible [Under Review]") === "Some Bible");
  ok("other brackets kept (they are part of real names)", r("Holy Bible (Revised)") === "Holy Bible (Revised)" && r("Biblica® Open (2018)") === "Biblica® Open (2018)");
  ok("empty / missing names are safe", r(null) === "" && r(undefined) === "");
} finally { rmSync(tmp, { recursive: true, force: true }); }
const src = (p) => readFileSync(path.join(root, p), "utf8");
const reader = src("src/lib/bibleReader.ts");
ok("every reader-facing translation name goes through it (list + 3 chapter answers)", (reader.match(/readerFacingName\(/g) ?? []).length === 4 && !/name: [rt]\.translation_name[,}]/.test(reader));
ok("passage endpoint + /translations too", (src("src/routes/bible.ts").match(/readerFacingName\(/g) ?? []).length === 2);
ok("new YouVersion Bibles are stored without the marker", !src("src/lib/bibleProviders/youversionSync.ts").includes('" (in review)"') && src("src/lib/bibleProviders/youversionSync.ts").includes("In Review"));
ok("admin licence screen still shows the stored name", !src("src/routes/bibleTranslationsAdmin.ts").includes("readerFacingName"));
console.log(`bibleReaderName (api): ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
