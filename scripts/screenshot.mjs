// Screenshots every scenario at 390px and 1440px against the static export
// (out/), served with vercel.json's headers, so the CSP and camera policy are live.
// A Content Security Policy violation or a shader error fails the scenario.
//   pnpm build && pnpm shots [--slice N] [--only name[,name]] [--effect rasengan|fire|bluefire|chidori|light|spells] [--view 390|1440] [--fast]
// Uses Chromium's fake camera (a synthetic test pattern, no hand in it).
// WebGL runs on this machine's GPU through ANGLE's OpenGL backend; the GPU in
// use is printed. --software forces SwiftShader (CPU rendering), which is far
// slower than any real device: label numbers from it as such.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const slice = opt("slice", "x");
const only = opt("only", null)?.split(",") ?? null;
const effect = opt("effect", null);
const software = args.includes("--software");
/** Looks only: every scenario shares the GPU, so frame rates mean nothing and aren't printed. */
const fast = args.includes("--fast");
const view = opt("view", null);
// A free port from the OS, so we never collide with other dev servers.
const PORT = await new Promise((resolve, reject) => {
  const srv = createServer();
  srv.once("error", reject);
  srv.listen(0, () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});
const BASE = `http://localhost:${PORT}`;
const outDir = join(new URL("..", import.meta.url).pathname, "docs/screenshots", `slice-${slice}`);
mkdirSync(outDir, { recursive: true });

/** MediaPipe's usage logging endpoint, blocked by the CSP's connect-src 'self'. */
const TELEMETRY_HOST = "odml.pa.googleapis.com";

const VIEWPORTS = [
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
];

/** A getUserMedia that fails the way a browser does for `name` (a DOMException name). */
const failCamera = (name) => `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("simulated", "${name}"));`;
/** The homepage's hand: wait for it to start, then for its effect to form. */
const backdrop = async (page) => {
  await page.locator('.stage[data-backdrop="true"][data-status="running"]').waitFor({ timeout: 15000 });
  await page.waitForTimeout(2500);
};
/** Keeps the newest camera stream where a scenario can look at it. */
const WATCH_CAMERA = `const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => (window.__stream = await open(c));`;
const cameraState = (page) => page.evaluate(() => window.__stream?.getTracks()[0].readyState);
/** Presses Start and waits until hands are being tracked. */
const startTracking = async (page) => {
  await page.getByRole("button", { name: "Start camera" }).click();
  await page.getByText("Hold up a hand").waitFor({ timeout: 30000 });
};
const clickStart = async (page) => {
  await page.getByRole("button", { name: "Start camera" }).click();
  await page.locator(".intro[data-error]").waitFor({ timeout: 15000 });
  await backdrop(page);
};

/**
 * Each scenario: url, steps, and optional browser setup: `init` (a script run
 * before the page's own), `route` (URL glob to make fail, or [glob, handler]), `reducedMotion`.
 */
const SCENARIOS = [
  { name: "intro", url: "/", steps: backdrop },
  {
    // The mouse is a hand: pressed, it charges; let go, it goes off and throws the letters, which come home.
    name: "intro-charge",
    url: "/",
    steps: async (page, vp) => {
      await backdrop(page);
      await page.mouse.move(vp.width * 0.5, vp.height * 0.4, { steps: 5 });
      await page.mouse.down();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: join(outDir, `intro-charging-${vp.name}.png`) });
      // How far the farthest letter is from its place, in letter heights.
      const farthest = () =>
        page.evaluate(() =>
          Math.max(
            ...[...document.querySelectorAll('[data-layer="face"] .letter')].map((l) => {
              const { m41, m42 } = new DOMMatrix(getComputedStyle(l).transform);
              return Math.hypot(m41, m42) / l.offsetHeight;
            }),
          ),
        );
      await page.mouse.up();
      let thrown = 0;
      for (let i = 0; i < 12 && thrown < 0.45; i++) {
        await page.waitForTimeout(50);
        thrown = await farthest();
      }
      await page.screenshot({ path: join(outDir, `intro-blast-${vp.name}.png`) });
      if (thrown < 0.45) throw new Error(`the blast moved the letters only ${thrown.toFixed(2)} of their height`);
      await page.waitForTimeout(2500);
      const left = await farthest();
      if (left > 0.2) throw new Error(`the letters are still ${left.toFixed(2)} of their height away`);
    },
  },
  {
    name: "intro-reduced-motion",
    url: "/",
    reducedMotion: "reduce",
    steps: async (page) => {
      // The hand is there, but nothing on the page may move.
      await backdrop(page);
      const before = await page.screenshot();
      await page.waitForTimeout(700);
      if (!before.equals(await page.screenshot())) throw new Error("the homepage moved under reduced motion");
    },
  },
  {
    name: "waiting-for-permission",
    url: "/",
    init: "navigator.mediaDevices.getUserMedia = () => new Promise(() => {});",
    steps: async (page) => {
      await page.getByRole("button", { name: "Start camera" }).click();
      await page.getByText("Waiting for the camera").waitFor();
    },
  },
  {
    // The model never finishes arriving: the camera picture shows anyway, and Stop turns the camera off at once.
    name: "loading-tracker",
    url: "/",
    init: WATCH_CAMERA,
    route: ["**/hand_landmarker.task", () => {}],
    steps: async (page) => {
      const start = async () => {
        await page.getByRole("button", { name: "Start camera" }).click();
        await page.getByText("Loading hand tracking").waitFor();
        await page.waitForFunction(() => document.querySelector("progress")?.value > 0, null, { timeout: 15000 });
      };
      await start();
      if ((await cameraState(page)) !== "live") throw new Error("the camera isn't on");
      await page.getByRole("button", { name: "Stop camera" }).click();
      if ((await cameraState(page)) !== "ended") throw new Error("Stop left the camera on");
      await page.waitForTimeout(500);
      await start();
      await page.waitForTimeout(1500);
    },
  },
  {
    // "Start camera" pressed before the page's code has arrived.
    name: "early-click",
    url: "/",
    steps: async (page, vp) => {
      let arrive;
      const held = new Promise((r) => (arrive = r));
      await page.route("**/_next/static/chunks/*.js", async (r) => (await held, r.continue()));
      await page.goto(page.url(), { waitUntil: "commit" });
      await page.getByRole("button", { name: "Start camera" }).click();
      await page.getByText("Still loading.").waitFor({ timeout: 5000 });
      await page.screenshot({ path: join(outDir, `early-click-held-${vp.name}.png`) });
      arrive();
      await page.getByRole("button", { name: "Stop camera" }).waitFor({ timeout: 30000 });
      if (await page.evaluate(() => "early" in document.documentElement.dataset)) throw new Error("still marked as pressed early");
    },
  },
  { name: "error-denied", url: "/", init: failCamera("NotAllowedError"), steps: clickStart },
  {
    // The browser already knows the camera is blocked: shown on load, no click.
    name: "error-denied-known",
    url: "/",
    init: `navigator.permissions.query = () => Promise.resolve({ state: "denied", addEventListener() {}, removeEventListener() {} });`,
    steps: async (page) => {
      await page.locator(".intro[data-error=denied]").waitFor({ timeout: 5000 });
      await backdrop(page);
    },
  },
  {
    // No camera needed to play: the error gives way to the title.
    name: "error-play-anyway",
    url: "/",
    init: failCamera("NotAllowedError"),
    steps: async (page) => {
      await clickStart(page);
      await page.getByRole("button", { name: "Play without a camera" }).click();
      await page.getByRole("heading", { name: "Hand Playground" }).waitFor();
      await backdrop(page);
    },
  },
  {
    // Nobody in the picture: the coach shows the first move, then asks where the hand is. Skip sends it away.
    name: "coach",
    url: "/",
    steps: async (page, vp) => {
      await startTracking(page);
      await page.locator(".coach").getByText("Open your hand").waitFor();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: join(outDir, `coach-first-${vp.name}.png`) });
      await page.getByText("Where’s your hand?").waitFor({ timeout: 10000 });
      await page.getByRole("button", { name: "Skip" }).waitFor();
    },
  },
  { name: "error-not-found", url: "/", init: failCamera("NotFoundError"), steps: clickStart },
  { name: "error-in-use", url: "/", init: failCamera("NotReadableError"), steps: clickStart },
  { name: "error-insecure", url: "/", init: `Object.defineProperty(window, "isSecureContext", { value: false });`, steps: clickStart },
  { name: "error-unsupported", url: "/", init: `Object.defineProperty(navigator, "mediaDevices", { value: undefined });`, steps: clickStart },
  { name: "error-tracker", url: "/", route: "**/hand_landmarker.task", steps: clickStart },
  {
    name: "live",
    url: "/?debug",
    steps: async (page) => {
      await startTracking(page);
      await page.waitForTimeout(3000);
    },
  },
  {
    name: "live-skeleton-on",
    url: "/?debug",
    steps: async (page) => {
      await startTracking(page);
      await page.keyboard.press("s");
      await page.waitForTimeout(1000);
    },
  },
  {
    name: "record",
    url: "/",
    steps: async (page) => {
      await startTracking(page);
      await page.getByRole("button", { name: "Settings" }).click();
      await page.getByRole("button", { name: "Record hand data" }).click();
      await page.waitForTimeout(2000);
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
    // Two cameras: switching turns the first one off, the second one on, and tracking goes on.
    name: "switch-camera",
    url: "/?debug",
    init: WATCH_CAMERA,
    steps: async (page) => {
      await startTracking(page);
      const id = () => page.evaluate(() => window.__stream.getTracks()[0].getSettings().deviceId);
      const first = await id();
      await page.evaluate(() => (window.__first = window.__stream));
      await page.getByRole("button", { name: "Switch camera" }).click();
      await page.waitForFunction((f) => window.__stream.getTracks()[0].getSettings().deviceId !== f, first, { timeout: 10000 });
      if ((await page.evaluate(() => window.__first.getTracks()[0].readyState)) !== "ended") throw new Error("the first camera is still on");
      await page.waitForTimeout(2500);
      if ((await cameraState(page)) !== "live") throw new Error("the second camera isn't on");
      const { trackerFps } = await page.evaluate(() => window.__handPlayground.stats());
      if (!(trackerFps > 0)) throw new Error("tracking stopped with the switch");
    },
  },
  {
    // The picture switched off: no camera image on screen, and tracking goes on.
    name: "live-no-picture",
    url: "/?debug",
    steps: async (page) => {
      await startTracking(page);
      await page.getByRole("button", { name: "Settings" }).click();
      await page.getByRole("switch", { name: "Show the camera picture" }).click();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(2500);
      const { trackerFps } = await page.evaluate(() => window.__handPlayground.stats());
      if (!(trackerFps > 0)) throw new Error("tracking stopped with the picture off");
    },
  },
  {
    name: "settings",
    url: "/?replay&at=2400&hold=3600",
    steps: async (page) => {
      await page.getByRole("button", { name: "Settings" }).click({ timeout: 15000 });
      const joints = page.getByRole("switch", { name: "Show the tracked joints" });
      await joints.click();
      if ((await joints.getAttribute("aria-checked")) !== "true") throw new Error("the switch didn't switch");
      if ((await page.getByRole("switch", { name: "Sound" }).getAttribute("aria-checked")) !== "false") throw new Error("sound should start off");
      await page.waitForTimeout(1200);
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
  // Replay stills: the clip is frozen at `hold` ms; we wait until the HUD
  // reports the expected gestures, then let particles settle for `settle` ms.
  ...[
    { name: "replay-follow", at: 0, hold: 1500, expect: { Right: "open", Left: "open" } },
    { name: "replay-pinch", at: 2400, hold: 3600, expect: { Right: "pinch" } },
    { name: "replay-fist", at: 6200, hold: 7600, expect: { Right: "fist" } },
    // The first four effects: a held fist, charged (the clip is frozen mid-fist, so the charge fills).
    { name: "replay-charge", at: 6600, hold: 8000, expect: { Right: "fist" } },
    { name: "replay-mixed", at: 9000, hold: 9800, expect: { Right: "open", Left: "pinch" } },
  ].map(({ name, at, hold, expect }) => ({
    name,
    url: `/?debug&replay&at=${at}&hold=${hold}`,
    steps: async (page) => {
      await page.waitForFunction(
        (want) => {
          const hands = window.__handPlayground?.stats().hands ?? [];
          return Object.entries(want).every(([hand, g]) => hands.some((h) => h.hand === hand && h.gesture === g));
        },
        expect,
        { timeout: 20000, polling: 100 },
      );
      await page.waitForTimeout(2000);
    },
  })),
  {
    // Not held: wait for the fist, then for the burst as the hand opens, then a moment of flight.
    name: "replay-burst",
    // Starts well before the fist: shader compilation under software GL can block the page for a second.
    url: "/?debug&replay&at=6600",
    steps: async (page) => {
      await page.waitForFunction(() => window.__handPlayground?.stats().hands?.some((h) => h.gesture === "fist"), null, { timeout: 20000, polling: 50 });
      const before = await page.evaluate(() => window.__handPlayground.stats().bursts);
      await page.waitForFunction((b) => window.__handPlayground.stats().bursts > b, before, { timeout: 20000, polling: 30 });
      await page.waitForTimeout(250);
      // Taking a screenshot under software WebGL is slow; freeze the field so the image shows this moment.
      await page.evaluate(() => window.__handPlayground.pause());
    },
  },
  {
    // The first four effects: the Right fist held from 6.4 s charges, and opening it at ~8.6 s explodes.
    name: "replay-release",
    url: "/?debug&replay&at=5000",
    steps: async (page) => {
      await page.waitForFunction(() => window.__handPlayground?.stats().releases > 0, null, { timeout: 20000, polling: 30 });
      await page.waitForTimeout(220);
      await page.evaluate(() => window.__handPlayground.pause());
    },
  },
  {
    // Not held: the clip plays for a few seconds, so the effects are caught mid-motion.
    name: "replay-play",
    url: "/?debug&replay&at=1000",
    steps: async (page) => {
      await page.getByRole("button", { name: "Stop replay" }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(4000);
      await page.evaluate(() => window.__handPlayground.pause());
    },
  },
  {
    // Reduced motion: the clip has several open-palm onsets; none may burst.
    name: "replay-reduced-motion",
    url: "/?debug&replay&at=6600",
    reducedMotion: "reduce",
    steps: async (page) => {
      await page.getByRole("button", { name: "Stop replay" }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(3000);
      const { bursts, motion } = await page.evaluate(() => window.__handPlayground.stats());
      if (bursts !== 0 || motion !== "reduced") throw new Error(`reduced motion: bursts=${bursts}, motion=${motion}`);
    },
  },
  // Spells has a clip of its own: a circle, a flick at the shield, a flick away, a charged fist.
  { name: "intro-spells", url: "/?effect=spells", steps: backdrop },
  ...[
    { name: "spells-drawing", at: 0, until: { gesture: "point" }, then: 1100 },
    { name: "spells-shield", at: 600, until: { shields: 1 }, then: 350 },
    { name: "spells-bounce", at: 600, until: { shields: 1, bolts: 1 }, then: 170 },
    { name: "spells-bolt", at: 4500, until: { bolts: 1 }, then: 110 },
    { name: "spells-charge", at: 6000, until: { gesture: "fist" }, then: 900 },
    { name: "spells-release", at: 6000, until: { releases: 1 }, then: 180 },
  ].map(({ name, at, until, then }) => ({
    name,
    url: `/?debug&replay&effect=spells&at=${at}`,
    steps: async (page) => {
      await page.waitForFunction(
        ({ gesture, ...counts }) => {
          const s = window.__handPlayground?.stats();
          return s && (!gesture || s.hands[0]?.gesture === gesture) && Object.entries(counts).every(([k, n]) => s[k] >= n);
        },
        until,
        { timeout: 20000, polling: 16 },
      );
      await page.waitForTimeout(then);
      await page.evaluate(() => window.__handPlayground.pause());
    },
  })),
  {
    name: "replay-tier-low",
    url: "/?debug&replay&at=2400&hold=3600&tier=low",
    steps: async (page) => {
      await page.getByRole("button", { name: "Stop replay" }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(2500);
    },
  },
  {
    name: "replay-not-mirrored",
    url: "/?replay&at=2400&hold=3600&mirror=0",
    steps: async (page) => {
      await page.getByRole("button", { name: "Stop replay" }).waitFor({ timeout: 15000 });
      await page.keyboard.press("s");
      await page.waitForTimeout(1600);
    },
  },
  {
    name: "replay-skeleton",
    url: "/?replay&at=2400&hold=3600",
    steps: async (page) => {
      await page.getByRole("button", { name: "Stop replay" }).waitFor({ timeout: 15000 });
      await page.keyboard.press("s");
      await page.waitForTimeout(1600);
    },
  },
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

// The static server runs in its own process group so the whole tree can be killed.
const serveScript = join(new URL("..", import.meta.url).pathname, "scripts/serve-static.mjs");
const server = spawn(process.execPath, [serveScript, "--port", String(PORT)], { stdio: "ignore", detached: true });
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
      "--use-fake-device-for-media-stream=device-count=2",
      "--ignore-gpu-blocklist",
      ...(software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--use-angle=gl", "--enable-gpu"]),
    ],
  });
  {
    const probe = await browser.newPage();
    const gpu = await probe.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : "no WebGL2";
    });
    console.log(`WebGL renderer: ${gpu}`);
    await probe.close();
  }
  const shoot = async ({ sc, vp }) => {
    const lines = [];
    const log = (line) => lines.push(line);
    const ctx = await browser.newContext({
      acceptDownloads: true,
      viewport: { width: vp.width, height: vp.height },
      permissions: sc.permissions ?? ["camera"],
      reducedMotion: sc.reducedMotion ?? "no-preference",
    });
    if (sc.init) await ctx.addInitScript(sc.init);
    if (sc.route) await ctx.route(...[sc.route, (r) => r.abort()].flat().slice(0, 2));
    const page = await ctx.newPage();
    const problems = [];
    let cspViolation = false;
    let shaderError = false;
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      // Known and harmless: three.js's own deprecation notice.
      if (m.text().includes("THREE.Clock")) return;
      if (m.type() === "error" || m.type() === "warning") problems.push(`${m.type()}: ${m.text()}`);
      // A shader that doesn't compile leaves its effect invisible, and everything else fine.
      if (/Shader Error|program not valid/i.test(m.text())) shaderError = true;
      // MediaPipe posts usage stats to Google (no frames); the CSP blocks that on
      // purpose. Any other violation means the policy broke something.
      if (/Content Security Policy/i.test(m.text()) && !m.text().includes(TELEMETRY_HOST)) cspViolation = true;
    });
    try {
      const url = effect ? `${sc.url}${sc.url.includes("?") ? "&" : "?"}effect=${effect}` : sc.url;
      await page.goto(BASE + url, { waitUntil: Array.isArray(sc.route) ? "load" : "networkidle" });
      await sc.steps?.(page, vp);
      const file = join(outDir, `${sc.name}${effect ? `-${effect}` : ""}-${vp.name}.png`);
      await page.screenshot({ path: file });
      const stats = await page.evaluate(() => window.__handPlayground?.stats() ?? null);
      log(`✓ ${sc.name} @ ${vp.name}  ${file}`);
      if (stats && !fast) log(`    headless stats: ${JSON.stringify(stats)}`);
    } catch (e) {
      failed = true;
      log(`✗ ${sc.name} @ ${vp.name}: ${e.message.split("\n")[0]}`);
    }
    if (shaderError) {
      failed = true;
      log(`✗ ${sc.name} @ ${vp.name}: a shader didn't compile`);
    }
    if (cspViolation) {
      failed = true;
      log(`✗ ${sc.name} @ ${vp.name}: Content Security Policy violation`);
    }
    for (const p of problems) log(`    ${p.slice(0, 240)}`);
    await ctx.close();
    console.log(lines.join("\n"));
  };
  const jobs = SCENARIOS.filter((sc) => !only || only.includes(sc.name)).flatMap((sc) => VIEWPORTS.filter((v) => !view || v.name === view).map((vp) => ({ sc, vp })));
  // Scenarios that report frame rates get the GPU to themselves; the rest run three at a time.
  const timed = fast ? [] : jobs.filter((j) => j.sc.url.includes("debug"));
  const quick = jobs.filter((j) => !timed.includes(j));
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let job; (job = quick.shift()); ) await shoot(job);
  }));
  for (const job of timed) await shoot(job);
  await browser.close();
} finally {
  stopServer();
}
process.exit(failed ? 1 : 0);
