// Takes the picture that shared links show (app/opengraph-image.png, 1200×630)
// from the homepage of the built site, with the name mid-explosion.
//   pnpm build && node scripts/share-image.mjs && pnpm build
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const port = 4398;
const server = spawn(process.execPath, [new URL("serve-static.mjs", import.meta.url).pathname, "--port", String(port)], { stdio: "ignore" });
const browser = await chromium.launch({ args: ["--ignore-gpu-blocklist", "--use-angle=gl", "--enable-gpu"] });
try {
  await new Promise((r) => setTimeout(r, 800));
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(`http://localhost:${port}/hand-playground?debug`);
  // A link's picture has no use for buttons: just the name and what happens to it.
  await page.addStyleTag({ content: ".hud, .intro > * { visibility: hidden !important } .title { --foot: 0rem !important }" });
  await page.locator('.stage[data-backdrop="true"][data-status="running"]').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.mouse.move(830, 200, { steps: 5 });
  await page.waitForTimeout(500);
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.screenshot({ path: new URL("../app/opengraph-image.png", import.meta.url).pathname });
} finally {
  await browser.close();
  server.kill();
}
