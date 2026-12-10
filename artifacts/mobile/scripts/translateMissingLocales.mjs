// Fill missing interface text in locales/*.json with Azure AI Translator (owner 2026-12-10: "use Azure to complete
// the missing translations"). Only keys that are missing or empty are filled; existing translations are never changed.
//
//   AZURE_TRANSLATION_KEY=… AZURE_TRANSLATOR_REGION=… node scripts/translateMissingLocales.mjs [lang …]
//
// • Placeholders ({{name}} — the only kind en.json uses) are protected and must come back intact,
//   otherwise that string is skipped (the app keeps showing English for it).
// • Free tier (F0): ~2 million characters a month and a per-minute limit. Requests are paced; a 429 waits and
//   retries; a quota error (403) stops cleanly — progress is saved after every batch.
// • The key is read from the environment and never printed.
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "locales");
const KEY = process.env.AZURE_TRANSLATION_KEY || process.env.AZURE_TRANSLATOR_KEY;
const REGION = process.env.AZURE_TRANSLATOR_REGION;
if (!KEY || !REGION) { console.error("Set AZURE_TRANSLATION_KEY and AZURE_TRANSLATOR_REGION."); process.exit(1); }
const LOG = process.env.TRANSLATE_LOG || null;
const log = (s) => { console.log(s); if (LOG) appendFileSync(LOG, s + "\n"); };

// Azure's codes where they differ from the app's.
const AZURE = { no: "nb", zh: "zh-Hans", "zh-TW": "zh-Hant", tl: "fil" };
const UNSUPPORTED = new Set(["tw"]); // Twi: not offered by Azure Translator.
const PRIORITY = ["de", "uk", "ig", "yo", "ha", "sw", "zu", "af", "fr", "es", "pt", "ar", "hi", "zh", "zh-TW", "ru", "id", "bn", "ur", "pa", "ta", "te", "tr", "fa", "ko", "ja", "vi", "th", "tl", "ms", "it", "nl", "pl", "ro", "el", "he", "sv", "da", "no"];

const flat = (o, p = "", out = {}) => { for (const [k, v] of Object.entries(o)) { const kk = p ? `${p}.${k}` : k; if (v && typeof v === "object" && !Array.isArray(v)) flat(v, kk, out); else out[kk] = v; } return out; };
const setPath = (o, key, val) => { const parts = key.split("."); let cur = o; for (const k of parts.slice(0, -1)) { if (!cur[k] || typeof cur[k] !== "object") cur[k] = {}; cur = cur[k]; } cur[parts.at(-1)] = val; };

// Placeholders ({{name}}) must survive untouched. Azure's dynamic-dictionary markup keeps them as fixed words while
// the sentence around them is still translated naturally (wrapping them in "notranslate" spans made Azure drop
// neighbouring words, e.g. "Lesson {{a}} of {{b}}" → "Lektion {{a}} {{b}}" — found and fixed 2026-12-10).
const PH = /\{\{[^}]+\}\}/g;
function protect(text) {
  const ph = text.match(PH) ?? [];
  return { text: text.replace(PH, (m) => `<mstrans:dictionary translation="${m}">${m}</mstrans:dictionary>`), ph };
}
function restore(out, ph) {
  if (/mstrans:dictionary/.test(out)) return null;
  const got = out.match(PH) ?? [];
  const a = [...ph].sort().join("|"), b = [...got].sort().join("|");
  return a === b ? out : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class QuotaError extends Error {}
async function translate(texts, to) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(`https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=${encodeURIComponent(to)}&textType=plain`, {
        method: "POST", headers: { "Ocp-Apim-Subscription-Key": KEY, "Ocp-Apim-Subscription-Region": REGION, "Content-Type": "application/json" },
        body: JSON.stringify(texts.map((Text) => ({ Text }))),
      });
    } catch (e) {
      // Network hiccup ("fetch failed"): wait and try again rather than stopping the whole run.
      if (attempt < 8) { log(`  network error, retrying in ${15 * (attempt + 1)} s…`); await sleep(15_000 * (attempt + 1)); continue; }
      throw e;
    }
    if (res.ok) return (await res.json()).map((r) => r.translations[0].text);
    const body = await res.text();
    if (res.status === 429 && attempt < 8) { log(`  busy (429), waiting ${30 * (attempt + 1)} s…`); await sleep(30_000 * (attempt + 1)); continue; }
    if (res.status === 403) throw new QuotaError(`Azure refused (403): ${body.slice(0, 160)}`);
    if (res.status >= 500 && attempt < 5) { await sleep(10_000); continue; }
    throw new Error(`Azure ${res.status}: ${body.slice(0, 200)}`);
  }
}

const en = flat(JSON.parse(readFileSync(path.join(dir, "en.json"), "utf8")));
const enKeys = Object.keys(en).filter((k) => typeof en[k] === "string" && en[k].trim());
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : PRIORITY;
const PER_REQUEST_CHARS = 9000, PER_MINUTE_CHARS = 30000;
let minuteStart = Date.now(), minuteChars = 0, grand = 0;

outer:
for (const lang of wanted) {
  if (UNSUPPORTED.has(lang)) { log(`${lang}: not supported by Azure — skipped`); continue; }
  const file = path.join(dir, `${lang}.json`);
  if (!existsSync(file)) { log(`${lang}: no locale file — skipped`); continue; }
  const obj = JSON.parse(readFileSync(file, "utf8")); const cur = flat(obj);
  const missing = enKeys.filter((k) => cur[k] === undefined || cur[k] === null || cur[k] === "");
  if (!missing.length) { log(`${lang}: complete`); continue; }
  log(`${lang}: ${missing.length} missing`);
  let done = 0, skipped = 0;
  for (let i = 0; i < missing.length;) {
    const batch = []; let chars = 0;
    while (i < missing.length && batch.length < 100 && chars + en[missing[i]].length < PER_REQUEST_CHARS) { batch.push(missing[i]); chars += en[missing[i]].length + 30; i++; }
    if (!batch.length) { batch.push(missing[i]); chars = en[missing[i]].length; i++; }
    if (minuteChars + chars > PER_MINUTE_CHARS) { const wait = 61_000 - (Date.now() - minuteStart); if (wait > 0) await sleep(wait); minuteStart = Date.now(); minuteChars = 0; }
    const prot = batch.map((k) => protect(en[k]));
    let out;
    try { out = await translate(prot.map((p) => p.text), AZURE[lang] ?? lang); }
    catch (e) {
      writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
      log(`${lang}: saved ${done} so far. ${e.message}`);
      if (e instanceof QuotaError) { log("STOPPED: monthly free allowance reached — run again after it resets."); break outer; }
      throw e;
    }
    minuteChars += chars; grand += chars;
    const retry = [];
    batch.forEach((k, j) => { const t = restore(out[j], prot[j].ph); if (t && t.trim()) { setPath(obj, k, t); done++; } else retry.push(k); });
    // Second try for strings with many placeholders: plain text, same placeholder check (else English stays).
    if (retry.length) {
      try {
        const out2 = await translate(retry.map((k) => en[k]), AZURE[lang] ?? lang);
        retry.forEach((k, j) => { const t = restore(out2[j], en[k].match(PH) ?? []); if (t && t.trim()) { setPath(obj, k, t); done++; } else skipped++; });
      } catch (e) { if (e instanceof QuotaError) { writeFileSync(file, JSON.stringify(obj, null, 2) + "\n"); log("STOPPED: monthly free allowance reached — run again after it resets."); break outer; } skipped += retry.length; }
    }
    writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
  }
  log(`${lang}: added ${done}, skipped ${skipped} (placeholder check)`);
}
log(`characters sent: ${grand}`);
