// Screenshots every scenario at 390px and 1440px against a production build.
//   pnpm build && pnpm shots [--slice N] [--only name]
// Uses Chromium's fake camera (a synthetic test pattern, no hand in it).
// Headless Chromium renders WebGL in software (SwiftShader): FPS printed here
// is not representative of a real device and is labelled as such.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const slice = opt("slice", "x");
const only = opt("only", null);
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const outDir = join(new URL("..", import.meta.url).pathname, "docs/screenshots", `slice-${slice}`);
mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
];

/** Each scenario: url, browser setup, steps. `camera: false` launches without a fake device. */
const SCENARIOS = [
  { name: "intro", url: "/" },
  {
    name: "live",
    url: "/?debug",
    steps: async (page) => {
      await page.getByRole("button", { name: "Start camera" }).click();
      await page.getByRole("button", { name: "Stop camera" }).waitFor({ timeout: 30000 });
      await page.waitForTimeout(3000);
    },
  },
  {
    name: "live-skeleton-off",
    url: "/?debug",
    steps: async (page) => {
      await page.getByRole("button", { name: "Start camera" }).click();
      await page.getByRole("button", { name: "Stop camera" }).waitFor({ timeout: 30000 });
      await page.keyboard.press("s");
      await page.waitForTimeout(1000);
    },
  },
  {
    name: "record",
    url: "/",
    steps: async (page) => {
      await page.getByRole("button", { name: "Start camera" }).click();
      await page.getByRole("button", { name: "Record hand data" }).click({ timeout: 30000 });
      await page.waitForTimeout(2200);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: /Stop recording/ }).click(),
      ]);
      const json = JSON.parse(await (await download.createReadStream()).toArray().then((b) => Buffer.concat(b).toString()));
      if (json.format !== "hand-playground/replay" || json.source !== "recorded" || !json.frames.length) {
        throw new Error("downloaded recording is malformed");
      }
      console.log(`    recorded file ok: ${json.frames.length} frames, ${download.suggestedFilename()}`);
      await page.getByText("to your downloads").waitFor();
    },
  },
  {
    name: "open-bad-file",
    url: "/?replay",
    steps: async (page) => {
      await page.getByRole("button", { name: "Stop replay" }).waitFor({ timeout: 15000 });
      await page.locator('input[type="file"]').setInputFiles({
        name: "notes.json",
        mimeType: "application/json",
        buffer: Buffer.from('{"hello": "world"}'),
      });
      await page.getByText("isn’t a hand playground recording").waitFor();
    },
  },
  ...[
    ["replay-open", 1200],
    ["replay-pinch", 3200],
    ["replay-fist", 7000],
    ["replay-mixed", 9400], // right open palm, left pinching
  ].map(([name, at]) => ({
    name,
    url: `/?debug&replay&at=${at}`,
    steps: async (page) => {
      await page.getByRole("button", { name: "Stop replay" }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(450);
    },
  })),
];

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not start");
}

// Refuse to run against a stale server: it would serve an old build.
const stale = await fetch(BASE).then(() => true, () => false);
if (stale) {
  console.error(`Port ${PORT} is already in use. Stop that server first.`);
  process.exit(1);
}
// Run next directly in its own process group so the whole tree can be killed.
const nextBin = join(new URL("..", import.meta.url).pathname, "node_modules/.bin/next");
const server = spawn(nextBin, ["start", "-p", String(PORT)], { stdio: "ignore", detached: true });
const stopServer = () => {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
};
process.on("SIGINT", () => {
  stopServer();
  process.exit(130);
});
let failed = false;
try {
  await waitForServer();
  const browser = await chromium.launch({
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });
  for (const sc of SCENARIOS) {
    if (only && sc.name !== only) continue;
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({
        acceptDownloads: true,
        viewport: { width: vp.width, height: vp.height },
        permissions: sc.permissions ?? ["camera"],
        reducedMotion: sc.reducedMotion ?? "no-preference",
      });
      const page = await ctx.newPage();
      const problems = [];
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error" || m.type() === "warning") problems.push(`${m.type()}: ${m.text()}`);
      });
      try {
        await page.goto(BASE + sc.url, { waitUntil: "networkidle" });
        await sc.steps?.(page, vp);
        const file = join(outDir, `${sc.name}-${vp.name}.png`);
        await page.screenshot({ path: file });
        const stats = await page.evaluate(() => window.__handPlayground?.stats() ?? null);
        console.log(`✓ ${sc.name} @ ${vp.name}  ${file}`);
        if (stats) console.log(`    headless stats: ${JSON.stringify(stats)}`);
      } catch (e) {
        failed = true;
        console.log(`✗ ${sc.name} @ ${vp.name}: ${e.message.split("\n")[0]}`);
      }
      for (const p of problems) console.log(`    ${p.slice(0, 240)}`);
      await ctx.close();
    }
  }
  await browser.close();
} finally {
  stopServer();
}
process.exit(failed ? 1 : 0);
