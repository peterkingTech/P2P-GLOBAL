// Highlighting in commentaries and Deep Study (2026-12-01): the Bible's highlights, extended.
// Runs the real modules (lib/resourceHighlights.ts, lib/bibleRanges.ts, api-server lib/studyResources.ts) and checks
// the wiring in the screens and the API. `node tests/resourceHighlights.test.mjs`
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const api = path.resolve(root, "../api-server");
const require = createRequire(path.join(root, "package.json"));
const ts = require("typescript");
let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => { if (cond) pass++; else { fail++; console.log(`FAIL ${name} ${detail}`); } };
const read = (p) => readFileSync(path.join(root, p), "utf8");
const readApi = (p) => readFileSync(path.join(api, p), "utf8");

const MOCKS = {
  "@react-native-async-storage/async-storage": { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
  "@/lib/apiClient": { apiRequest: async () => { throw new Error("no network in tests"); } },
  "@/lib/bibleReaderApi": {},
};
const cache = new Map();
function resolveFile(spec, fromDir) {
  const base = spec.startsWith("@/") ? path.join(root, spec.slice(2)) : path.resolve(fromDir, spec);
  for (const ext of [".ts", ".tsx", "/index.ts"]) if (existsSync(base + ext)) return base + ext;
  throw new Error(`cannot resolve ${spec}`);
}
function loadFile(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const js = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  cache.set(file, mod);
  vm.runInNewContext(js, { module: mod, exports: mod.exports, console, Math, JSON, Date, Number, String, Array, Object, Set, Map, Promise, Error, RegExp,
    require: (n) => (n in MOCKS ? MOCKS[n] : loadFile(resolveFile(n, path.dirname(file)))) });
  return mod.exports;
}
const H = loadFile(path.join(root, "lib/resourceHighlights.ts"));
const R = loadFile(path.join(root, "lib/bibleRanges.ts"));
const S = loadFile(path.join(api, "src/lib/studyResources.ts"));

// ── Keys: stable, and only reviewed resources that allow annotation ──────────
ok("keys: commentary / lexicon / dictionary", H.commentaryKey("matthew-henry", "JHN", 3) === "cmt:matthew-henry:JHN:3" && H.commentaryKey("matthew-henry", "JHN", "intro") === "cmt:matthew-henry:JHN:intro"
  && H.lexiconKey("g26") === "lex:G26" && H.dictionaryKey("covenant") === "dict:covenant");
ok("block numbers: introduction 0–999, a section at verse v → v×1000 + paragraph (same in the reader and Deep Study)", H.commentaryBlockNo(null, 2) === 2 && H.commentaryBlockNo(16, 0) === 16000 && H.commentaryBlockNo(16, 3) === 16003);
ok("server accepts the app's keys", S.resourceOfHighlightKey("cmt:matthew-henry:JHN:3") === "matthew-henry" && S.resourceOfHighlightKey("cmt:tyndale:GEN:intro") === "tyndale"
  && S.resourceOfHighlightKey("lex:G26") === "stepbible-lexicon" && S.resourceOfHighlightKey("dict:covenant") === "easton");
ok("server refuses unknown / malformed keys (no highlights in the wrong place)", [
  "cmt:unknown-commentary:JHN:3", "cmt:bsb-interlinear:JHN:3", "cmt:matthew-henry", "cmt:matthew-henry:john:3", "lex:G26:JHN:1", "xref:JHN:3", "JHN.3", "", "cmt:matthew-henry:JHN:3;drop",
].every((k) => S.resourceOfHighlightKey(k) === null));
ok("every reviewed commentary, the lexicon and the dictionary may be annotated (public domain / CC BY / CC BY-SA)",
  ["adam-clarke", "jamieson-fausset-brown", "john-calvin", "john-gill", "keil-delitzsch", "matthew-henry", "tyndale", "stepbible-lexicon", "easton"].every((id) => S.mayAnnotate(id)));
ok("a resource marked mayAnnotate: false is switched off; an unreviewed one never qualifies", (() => {
  const r = S.STUDY_RESOURCES["matthew-henry"]; const was = r.mayAnnotate; r.mayAnnotate = false; const off = !S.mayAnnotate("matthew-henry"); r.mayAnnotate = was;
  return off && !S.mayAnnotate("not-a-resource");
})());

// ── Text anchors ──────────────────────────────────────────────────────────────
const blocks = [
  { no: 0, text: "In this chapter we have the conference between Christ and Nicodemus." },
  { no: 16000, text: "For God so loved the world: here is the great gospel which we are to believe." },
  { no: 16001, text: "Observe the love of God, and the gift of his Son." },
];
const at = (b, word) => { const i = blocks.find((x) => x.no === b).text.indexOf(word); return [i, i + word.length]; };
const [s1, e1] = at(16000, "the great gospel");
const hl = { id: "a", color: "gold", startBlock: 16000, endBlock: 16000, startOffset: s1, endOffset: e1, quote: "the great gospel" };
let p = H.placeHighlights([hl], blocks);
ok("anchor: unchanged text keeps the highlight exactly where it was", p.placed.length === 1 && p.hidden === 0 && p.placed[0].startOffset === s1);
const edited = blocks.map((b) => (b.no === 16000 ? { ...b, text: "Note well. " + b.text } : b));
p = H.placeHighlights([hl], edited);
ok("anchor: text moved inside the paragraph → found again by its words", p.placed.length === 1 && edited[1].text.slice(p.placed[0].startOffset, p.placed[0].endOffset) === "the great gospel");
const renumbered = [blocks[0], { no: 17000, text: blocks[1].text }, blocks[2]];
p = H.placeHighlights([hl], renumbered);
ok("anchor: paragraph renumbered → found in the nearest paragraph that has the words", p.placed.length === 1 && p.placed[0].startBlock === 17000);
p = H.placeHighlights([hl], [blocks[0], { no: 16000, text: "A completely rewritten note." }, blocks[2]]);
ok("anchor: words gone → hidden and counted, never drawn in the wrong place", p.placed.length === 0 && p.hidden === 1);
const spaced = [blocks[0], { no: 16000, text: blocks[1].text.replace("great gospel", "great\n  gospel") }, blocks[2]];
p = H.placeHighlights([hl], spaced);
ok("anchor: line breaks / spacing changes don't lose a highlight", p.placed.length === 1);

// Partial views (Deep Study shows only some verses of a commentary)
const introHl = { id: "i", color: "green", startBlock: 0, endBlock: 0, startOffset: 3, endOffset: 15, quote: "this chapter" };
p = H.placeHighlights([introHl, hl], [blocks[1], blocks[2]], { complete: false });
ok("partial view: a highlight whose paragraph isn't shown is out of view, not 'gone'", p.hidden === 0 && p.placed.length === 1 && p.placed[0].id === "a");
const sameWords = { id: "w", color: "rose", startBlock: 0, endBlock: 0, startOffset: 0, endOffset: 3, quote: "the" };
p = H.placeHighlights([sameWords], [blocks[1], blocks[2]], { complete: false });
ok("partial view: a highlight never jumps onto other text with the same words", p.placed.length === 0);
p = H.placeHighlights([hl], [{ no: 16000, text: "Note well. " + blocks[1].text }], { complete: false });
ok("partial view: moved inside its own paragraph → still found there", p.placed.length === 1 && p.placed[0].startBlock === 16000);

// ── Highlight / recolour / erase / Undo (the Bible reader's rules) ────────────
const range = (b, s, e) => ({ start: { verse: b, offset: s }, end: { verse: b, offset: e } });
const [gs, ge] = at(16000, "great");
let plan = H.planChange([hl], range(16000, gs, ge), "blue", blocks);
ok("recolouring a word inside a highlight splits the old one; the rest keeps its colour", plan.remove.length === 1 && plan.remove[0] === "a"
  && plan.add.filter((x) => x.color === "gold").map((x) => x.quote).join("|") === "the|gospel" && plan.add.some((x) => x.color === "blue" && x.quote === "great"));
ok("Undo restores exactly what was removed", plan.restore.length === 1 && plan.restore[0].quote === "the great gospel" && plan.restore[0].color === "gold" && !("id" in plan.restore[0]));
plan = H.planChange([hl], range(16000, s1, e1), null, blocks);
ok("erasing the whole highlight removes it and adds nothing", plan.remove.length === 1 && plan.add.length === 0);
plan = H.planChange([hl], range(0, 0, 2), "green", blocks);
ok("a highlight elsewhere is untouched", plan.remove.length === 0 && plan.add.length === 1 && plan.add[0].quote === "In");
const across = { start: { verse: 16000, offset: s1 }, end: { verse: 16001, offset: 11 } };
plan = H.planChange([], across, "violet", blocks);
ok("a selection across two paragraphs is one highlight with both parts' words", plan.add.length === 1 && plan.add[0].startBlock === 16000 && plan.add[0].endBlock === 16001
  && plan.add[0].quote.startsWith("the great gospel") && plan.add[0].quote.endsWith("Observe the"));
ok("painting uses the Bible reader's own run builder (shared code, not a copy)", R.verseRuns(16000, blocks[1].text, [H.toStored(hl)], null, (n) => blocks.find((b) => b.no === n).text.length)
  .some((r) => r.color === "gold" && r.text === "the great gospel"));

// ── Wiring ────────────────────────────────────────────────────────────────────
const route = readApi("src/routes/bibleReader.ts");
const studyRoutes = route.slice(route.indexOf("Highlights in commentaries and Deep Study"), route.indexOf("// ── Notes"));
ok("API: the same table and colours as Bible highlights", /from\("p2p_user_highlights"\)/.test(studyRoutes) && /HIGHLIGHT_COLORS/.test(studyRoutes));
ok("API: only the caller's own rows, only this resource, never a Bible row", (studyRoutes.match(/\.eq\("user_id", userId\)\.is\("book_code", null\)\.eq\("translation_code", k\.key\)/g) ?? []).length === 2
  && /user_id: userId/.test(studyRoutes) && /book_code: null/.test(studyRoutes));
ok("API: a resource that may not be annotated is read-only and empty", /if \(!k\.annotatable\) return ok\(res, \{ available: true, annotatable: false, highlights: \[\] \}\)/.test(studyRoutes)
  && /if \(!k\.annotatable\) return err\(res, "This resource can't be highlighted\.", 403\)/.test(studyRoutes));
ok("Bible routes unchanged: they only ever touch rows with a book", (route.match(/\.not\("book_code", "is", null\)/g) ?? []).length >= 4);
ok("offline copy is per account", /rhl:v1:\$\{userId\}:\$\{key\}/.test(read("lib/resourceHighlights.ts")));
ok("no duplicate highlighting system: no new table, the shared range helpers and palette are imported",
  !/create table/i.test(studyRoutes) && /from "@\/lib\/bibleRanges"/.test(read("components/study/ResourceHighlighter.tsx")) && /highlightPalette/.test(read("components/study/ResourceHighlighter.tsx")));
const screens = { "commentary reader": "app/commentaries/read.tsx", "Deep Study commentaries": "app/deep-study/index.tsx", "word study": "app/study-tools/word/[strongs].tsx", "dictionary article": "app/dictionary/article/[id].tsx" };
for (const [name, f] of Object.entries(screens)) {
  const src = read(f);
  ok(`${name}: highlightable, one bar per screen`, /useResourceHighlighter\(/.test(src) && /hl\.renderBlock\(/.test(src) && /<HighlightBarHost>/.test(src));
}
ok("the reader and Deep Study use the same key and block numbers for a commentary",
  /commentaryKey\(String\(p\.id\), String\(p\.book\), intro \? "intro" : chapter\)/.test(read("app/commentaries/read.tsx")) && /commentaryKey\(r\.id, book, chapter\)/.test(read("app/deep-study/index.tsx"))
  && /commentaryBlockNo\(sec\.start, i\)/.test(read("app/commentaries/read.tsx")) && /commentaryBlockNo\(sec\.start, i\)/.test(read("app/deep-study/index.tsx")));
ok("dictionary links keep working inside highlightable paragraphs", /accessibilityRole: "link", onPress:/.test(read("app/dictionary/article/[id].tsx")));

console.log(`resourceHighlights: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
