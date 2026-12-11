// Renders the Bible tab icon (components/icons/BibleIcon.tsx) to PNGs for the iPhone native tab bar, which takes images
// (template mode: iOS tints them). Black on transparent, 28 pt at @1x/@2x/@3x.
//   node scripts/render-bible-tab-icon.mjs <path-to-playwright-core> <chrome.exe>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [pwDir, chrome] = process.argv.slice(2);
const { chromium } = createRequire(path.join(pwDir, "x.js"))("playwright-core");
const src = readFileSync(path.join(root, "components/icons/BibleIcon.tsx"), "utf8");
const d = (k) => src.match(new RegExp(`${k}: "([^"]+)"`))[1];
const stroke = `stroke="#000" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
const svgs = {
  "tab-bible": `<path d="${d("outline")}" ${stroke}/><path d="${d("cross")}" ${stroke}/><path d="${d("ribbon")}" fill="#000"/>`,
  "tab-bible-filled": `<path d="${d("coverFill")}" fill="#000" fill-rule="evenodd"/><path d="${d("pages")}" ${stroke}/><path d="${d("ribbon")}" fill="#000"/>`,
};
const b = await chromium.launch({ executablePath: chrome });
for (const [name, body] of Object.entries(svgs)) {
  for (const scale of [1, 2, 3]) {
    const px = 28 * scale;
    const p = await b.newPage({ viewport: { width: px, height: px } });
    await p.setContent(`<html><body style="margin:0;background:transparent"><svg width="${px}" height="${px}" viewBox="0 0 24 24">${body}</svg></body></html>`);
    const file = path.join(root, "assets/images", `${name}${scale > 1 ? `@${scale}x` : ""}.png`);
    await p.screenshot({ path: file, omitBackground: true });
    await p.close();
    console.log("wrote", path.relative(root, file));
  }
}
await b.close();
