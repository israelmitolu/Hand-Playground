// Times "Start camera" on the built site: from the click until the camera
// picture shows, until hands can be tracked, and the longest freeze on the way.
//   pnpm build && node scripts/startup-time.mjs [--mbps 20] [--wait 0] [--dir out] [--runs 3]
// --mbps 0 leaves the network alone; --wait is how long the visitor reads the page before clicking, in ms.
// Uses Chromium's fake camera and this machine's GPU; label the numbers as such.
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const opt = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const mbps = Number(opt("mbps", 20));
const wait = Number(opt("wait", 0));
const runs = Number(opt("runs", 3));
const port = Number(opt("port", 4399));
const dir = opt("dir", "out");

const server = spawn(process.execPath, [new URL("serve-static.mjs", import.meta.url).pathname, "--port", String(port), "--dir", dir], { stdio: "ignore" });
const browser = await chromium.launch({
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--ignore-gpu-blocklist", "--use-angle=gl", "--enable-gpu"],
});
try {
  for (let i = 0; i < 40; i++) {
    if (await fetch(`http://localhost:${port}/hand-playground`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  // Have the server compress the big files before anything is timed.
  for (const f of ["mediapipe/wasm/vision_wasm_internal.wasm", "models/hand_landmarker.task"]) {
    const res = await fetch(`http://localhost:${port}/hand-playground/${f}`, { headers: { "Accept-Encoding": "br" } });
    await res.arrayBuffer();
  }
  for (let run = 0; run < runs; run++) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["camera"] });
    const page = await ctx.newPage();
    if (mbps) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: (mbps * 1e6) / 8, uploadThroughput: 1e6 });
    }
    await page.goto(`http://localhost:${port}/hand-playground?debug`, { waitUntil: "load" });
    await page.waitForTimeout(wait);
    await page.evaluate(() => {
      const t = (window.__t = { longest: 0 });
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (t.longest = Math.max(t.longest, Math.round(e.duration))))).observe({ entryTypes: ["longtask"] });
      let at = 0;
      addEventListener("click", () => (at = performance.now()), { capture: true, once: true });
      const tick = () => {
        const now = Math.round(performance.now() - at);
        const feed = document.querySelector(".feed");
        if (at && !t.picture && feed.videoWidth && getComputedStyle(feed).opacity > 0) t.picture = now;
        if (at && !t.tracking && (window.__handPlayground?.stats().trackerFps ?? 0) > 0) t.tracking = now;
        requestAnimationFrame(tick);
      };
      tick();
    });
    await page.getByRole("button", { name: "Start camera" }).click();
    await page.waitForFunction(() => window.__t.tracking, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const { picture, tracking, longest } = await page.evaluate(() => window.__t);
    console.log(`${mbps || "local"} Mbps, click after ${wait} ms: picture ${picture} ms, tracking ${tracking} ms, longest freeze ${longest} ms`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
