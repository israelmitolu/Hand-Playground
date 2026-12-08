// Copies the MediaPipe WASM runtime into public/ so it is self-hosted:
// no runtime requests to a CDN. The model file is committed in public/models.
// Only the classic (non-ES-module) build is copied: FilesetResolver loads it by
// default, and the module build would double the deployed size for nothing.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const dest = join(root, "public/mediapipe/wasm");
const files = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];

if (!existsSync(src)) {
  console.warn("[copy-mediapipe] tasks-vision not installed yet, skipping");
  process.exit(0);
}
mkdirSync(dest, { recursive: true });
for (const f of files) copyFileSync(join(src, f), join(dest, f));
console.log(`[copy-mediapipe] copied ${files.length} files to public/mediapipe/wasm`);
