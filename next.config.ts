import { statSync } from "node:fs";
import type { NextConfig } from "next";
import { BASE_PATH } from "./lib/base";

/** What "Start camera" downloads, in bytes: the progress bar needs the total, and compressed responses don't give one. */
const TRACKER_FILES = ["public/mediapipe/wasm/vision_wasm_internal.wasm", "public/models/hand_landmarker.task"];
const trackerBytes = TRACKER_FILES.reduce((sum, f) => sum + statSync(f).size, 0);

const nextConfig: NextConfig = {
  env: { TRACKER_BYTES: String(trackerBytes) },
  reactStrictMode: true,
  // Everything runs in the browser, so the site is plain static files in out/.
  // Headers (camera permission, CSP, caching) live in vercel.json, because a
  // static export ignores next.config headers(); scripts/serve-static.mjs
  // applies the same file locally.
  output: "export",
  // Served from labs.mitolu.dev/hand-playground (the lab forwards it here).
  basePath: BASE_PATH,
};

export default nextConfig;
