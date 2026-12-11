// Owner brief 2026-12-11:
//   • Kingdom Stories: browse everything; finish the current story before STARTING another (lib/storyGateRules.ts);
//     categories as signboards.
//   • Every theme in Light AND Dark (constants/themeCatalog.ts), chosen with ☀ / ☾ under each theme; saved with the theme.
// Real modules (transpiled) + source checks. Run: node tests/storyGateAndThemes.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (f) => readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n");
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${n} ${d}`); } };
const ts = createRequire(path.join(root, "package.json"))("typescript");
const cache = new Map();
function load(file) {
  const abs = path.join(root, file);
  if (cache.has(abs)) return cache.get(abs);
  const js = ts.transpileModule(readFileSync(abs, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const mod = { exports: {} }; cache.set(abs, mod.exports);
  const req = (p) => {
    if (p.startsWith(".") || p.startsWith("@/")) {
      const base = p.startsWith("@/") ? path.join(root, p.slice(2)) : path.resolve(path.dirname(abs), p);
      for (const ext of [".ts", ".tsx", "/index.ts"]) { try { readFileSync(base + ext); return load(path.relative(root, base + ext)); } catch {} }
    }
    return {};
  };
  new Function("module", "exports", "require", js)(mod, mod.exports, req);
  cache.set(abs, mod.exports);
  return mod.exports;
}

// ── Kingdom Stories: one story at a time ────────────────────────────────────
const G = load("lib/storyGateRules.ts");
const prog = (done, total = 5) => ({ totalChapters: total, doneChapters: done, started: done > 0 });
const A = { id: "a", title: "Abraham", myProgress: prog(2) }, B = { id: "b", title: "Moses", myProgress: prog(1) };
const DONE = { id: "d", title: "Done", myProgress: prog(5) }, NEW = { id: "n", title: "Ruth", myProgress: null };
ok("current = most recent unfinished (list order = most recent first)", G.currentStoryOf([A, B])?.id === "a");
ok("finished stories never count as current", G.currentStoryOf([DONE, B])?.id === "b");
ok("no unfinished story → no current story (anything can start)", G.currentStoryOf([DONE]) === null && G.currentStoryOf([]) === null && G.currentStoryOf(undefined) === null);
ok("a story set aside (Saved for Later) doesn't block", G.currentStoryOf([{ ...A, mine: { favourite: false, later: true } }])?.id === undefined);
ok("starting a NEW story while another is unfinished → waits, and says which", (() => { const g = G.storyStartGate("n", false, A); return !g.allowed && g.current.id === "a"; })());
ok("continuing the current story → allowed", G.storyStartGate("a", true, A).allowed);
ok("an older story already in progress (existing readers) → still continues", G.storyStartGate("b", true, A).allowed);
ok("reviewing a finished story → allowed", G.storyStartGate("d", true, A).allowed);
ok("nothing in progress → any story starts", G.storyStartGate("n", false, null).allowed);
ok("the owner's message", G.GATE_MESSAGE === "Complete your current story before starting another.");
ok("card states: current / in progress / completed / free", G.storyCardState(A, "a") === "current" && G.storyCardState(B, "a") === "in_progress"
  && G.storyCardState(DONE, "a") === "completed" && G.storyCardState(NEW, null) === "available" && G.CARD_STATE_LABEL.waiting === null);

const detail = src("app/kingdom-stories/[id].tsx");
ok("details: browsing stays open — the gate replaces only the Start button, with Continue + the current story", detail.includes("{!startGate.allowed ? (") && detail.includes("{GATE_MESSAGE}") && detail.includes("label=\"Continue current story\""));
ok("details: chapters can't be opened to start a second story", detail.includes("if (!startGate.allowed) return showAlert(GATE_MESSAGE"));
ok("details: auto-open (Start from discovery) respects the rule", detail.includes("if (open === \"next\" && !autoOpened.current && autoAllowed)"));
ok("details: recovery — set the current story aside (Saved for Later, progress kept)", detail.includes("setStoryAside(startGate.current.id)") && detail.includes("Having trouble with your current story?"));
ok("details: editors' previews never gated", detail.includes('story.status === "published" && currentStory'));
const chapter = src("app/kingdom-stories/chapter.tsx");
ok("chapter links can't start a second story (sent to the story page)", chapter.includes("storyStartGate(story.id, !!story.progress?.started || !!story.progress?.finished, currentStory).allowed") && chapter.includes("router.replace"));
const home = src("app/kingdom-stories/index.tsx");
ok("home: Your current story card + Start on a waiting story opens its details", home.includes("Your current story") && home.includes(": open(s));"));
ok("home: hero offers Continue current story when its story must wait", home.includes('label="Continue current story"'));
ok("home: categories as signboards; the old small grid is gone", home.includes("<CategorySignboards") && !home.includes("Browse by category"));
const boards = src("components/kingdom-stories/CategorySignboards.tsx");
ok("signboards: existing story covers as artwork, dark scrim for readable titles, responsive columns", boards.includes("<CoverArt fit=\"cover\" path={cat.art} />") && boards.includes("rgba(0,0,0,0.88)") && boards.includes("width >= 700 ? 2 : 1"));
const gate = src("lib/storyGate.ts");
ok("no second progress record: the current story comes from the storybook's own progress (discover home)", gate.includes("getDiscoverHome") && !/insert|upsert/.test(gate));

// ── Themes: Light and Dark for every theme ───────────────────────────────────
const CAT = load("constants/themeCatalog.ts");
const TT = load("constants/themeTokens.ts");
ok("15 themes, none removed or renamed", CAT.THEME_CATALOG.length === 15 && ["Midnight","Ivory","Ocean","Forest","Royal","Earth","Lavender","Pure","Gold","Sky","Teal","Rose","Graphite","Sunset","Indigo"].every((n) => CAT.THEME_CATALOG.some((t) => t.name === n)));
ok("every theme has a light AND a dark palette", CAT.THEME_CATALOG.every((t) => t.palettes.light.isDark === false && t.palettes.dark.isDark === true));
ok("the light and dark palettes are designed separately (not one inverted copy)", CAT.THEME_CATALOG.every((t) => t.palettes.light.accent !== t.palettes.dark.accent || t.neutral));
ok("each theme's original look is its native palette (nobody's look changes until they pick)", CAT.THEME_CATALOG.every((t) => t.palette === t.palettes[t.native]));
let worst = { r: 99 };
for (const t of CAT.THEME_CATALOG) for (const mode of ["light", "dark"]) {
  const c = TT.completeColors(CAT.buildThemeColors(t, mode));
  const checks = { textPrimary: [c.textDark, c.lightCream], textOnCard: [c.textDark, c.card], secondary: [c.textMid, c.card], muted: [c.textMuted, c.lightCream], mutedOnCard: [c.textMuted, c.card],
    placeholder: [c.inputPlaceholder, c.inputBackground], button: [c.buttonPrimaryText, c.buttonPrimaryBackground], accentText: [c.accentText, c.card], navActive: [c.navigationActive, c.navigationBackground], navInactive: [c.navigationInactive, c.navigationBackground] };
  for (const [k, [fg, bg]] of Object.entries(checks)) { const r = TT.contrastRatio(fg, bg); if (r < worst.r) worst = { r, at: `${t.id}/${mode} ${k}` }; }
  ok(`${t.id}/${mode}: never light text on a light card or dark text on a dark card`, TT.isDarkColor(c.lightCream) === (mode === "dark") && TT.contrastRatio(c.textDark, c.card) >= 7);
}
ok(`contrast: every text colour ≥ 4.5:1 in all 30 theme/appearance combinations (lowest ${worst.r.toFixed(2)} at ${worst.at})`, worst.r >= 4.5);
const S = load("constants/appStyles.ts");
ok("saved choice: theme + appearance", JSON.stringify(S.parseStyleChoice("theme-ocean@light")) === JSON.stringify({ id: "theme-ocean", appearance: "light" }) && S.parseStyleChoice("theme-ocean").appearance === null);
ok("saved choice: unknown appearance ignored, earlier styles never get a suffix", S.parseStyleChoice("theme-ocean@blue").appearance === null && S.styleChoice("forest", "dark") === "forest" && S.styleChoice("theme-forest", "dark") === "theme-forest@dark");
ok("saved choice: recognised, and the right style comes back", S.isKnownStyleChoice("theme-rose@dark") && !S.isKnownStyleChoice("nope@dark") && S.getAppStyle("theme-rose@dark").id === "theme-rose");
const ocean = S.getAppStyle("theme-ocean");
ok("colours follow the chosen appearance", S.resolveAppStyleColors(ocean, "light").lightCream === "#F1F7FB" && S.resolveAppStyleColors(ocean, "dark").lightCream === "#071B2B");
const ctx = src("contexts/ThemeContext.tsx");
ok("explicit Light/Dark is respected (not silently changed by the phone); Automatic follows the phone; none = native look",
  ctx.includes('themeAppearance === "light" || themeAppearance === "dark" ? themeAppearance : themeAppearance === "system" ? phoneMode : style.definition.native'));
ok("saved on this device and the profile (other devices), like every theme choice", ctx.includes("AsyncStorage.setItem(STYLE_KEY, choice);") && ctx.includes("syncToProfile({ app_style_id: choice });"));
ok("switching theme keeps the explicit Light/Dark choice", ctx.includes("saveChoice(parsed.appearance ? id : styleChoice(parsed.id, themeAppearanceRaw));"));
const appearance = src("app/settings/appearance.tsx");
ok("☀ Light / ☾ Dark under each theme, clearly selected, accessible", appearance.includes('[["light", "sunny", "Light"], ["dark", "moon", "Dark"]]') && appearance.includes('accessibilityRole="radio" accessibilityState={{ checked: on }}') && appearance.includes("footer={<AppearancePills"));
ok("System kept as Automatic", appearance.includes("Automatic") && appearance.includes('setThemeAppearance(style.id, themeAppearance === "system" ? resolvedMode : "system")'));
ok("logo never recoloured by themes (icon.png not referenced by theme code)", !/icon\.png/.test(src("constants/themeCatalog.ts") + src("constants/appStyles.ts") + ctx));

console.log(`storyGateAndThemes: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
