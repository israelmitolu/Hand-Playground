// Takes the picture that shared links show (app/opengraph-image.png, 1200×630)
// from the homepage of the built site, with the wand mid-ricochet.
//   pnpm build && node scripts/share-image.mjs && pnpm build
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const port = 4398;
const server = spawn(process.execPath, [new URL("serve-static.mjs", import.meta.url).pathname, "--port", String(port)], { stdio: "ignore" });
const browser = await chromium.launch({ args: ["--ignore-gpu-blocklist", "--use-angle=gl", "--enable-gpu"] });
try {
  await new Promise((r) => setTimeout(r, 800));
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(`http://localhost:${port}/hand-playground?effect=spells&debug`);
  // A link's picture has no use for buttons: just the name, what it is, and the hand.
  await page.addStyleTag({ content: ".hud, .intro .moves, .intro-actions, .intro-aside, .picker { display: none !important }" });
  await page.waitForFunction(() => window.__handPlayground?.stats().bolts > 0, null, { timeout: 20000, polling: 16 });
  await page.waitForTimeout(90);
  await page.evaluate(() => window.__handPlayground.pause());
  await page.waitForTimeout(100);
  await page.screenshot({ path: new URL("../app/opengraph-image.png", import.meta.url).pathname });
} finally {
  await browser.close();
  server.kill();
}
