# Hand playground: case study log

A webcam hand-tracking particle playground, built in vertical slices. Each
entry records what was decided, what was rejected, what was measured, and what
went wrong.

**About the numbers.** Unless an entry says otherwise, performance figures come
from headless Chromium 159 (Playwright 1.65) on the dev machine. WebGL there
runs on SwiftShader (software rendering), and the camera is Chromium's fake
device (a 640×480 test pattern with no hand in it). These numbers show
*relative* effects, such as before and after a change. They are not what a
visitor on real hardware will see. Real-device figures are marked
"needs real-device measurement" until someone runs the app on real hardware.

---

## Slice 1: camera, tracker, skeleton overlay

*2026-12-08*

### What shipped

- `lib/hands/` holds the tracking code and imports no React:
  - `camera.ts`: `getUserMedia` (video only) and a typed classification of every failure.
  - `tracker.ts`: wraps MediaPipe HandLandmarker in VIDEO mode, up to 2 hands.
  - `live.ts`: connects camera → tracker → store.
  - `latest.ts`: the store holding the newest frame.
  - `mapping.ts`: object-fit: cover math.
- A 2D canvas skeleton overlay in the same cover-fit space as the video. Toggle it with a button or the `S` key.
- Visual direction: the camera feed is shown as a live cyanotype (sun-print) through an SVG duotone filter. Paper white is reserved for drawn light.
- A `?debug` readout showing render fps, tracker fps, inference ms and delegate.
- `scripts/screenshot.mjs` (Playwright, 390px and 1440px) and `scripts/bundle-size.mjs`.

### Decisions

- **Per-frame hand data stays out of React and Zustand.** `latest.ts` is a plain module with a version counter. Draw loops poll it from their own `requestAnimationFrame` and skip work when the version hasn't changed. Zustand holds only low-frequency UI state: status, skeleton on/off, and the hand *count*, which updates only when it changes.
- **Tracking runs on `requestVideoFrameCallback`**, with rAF as the fallback. It fires once per decoded camera frame, so the model never runs twice on the same image.
- **The MediaPipe runtime is self-hosted.** The WASM is copied from `node_modules` at install and the model is committed in `public/models/`. At runtime the page makes no requests to a CDN, and frames never leave the `<video>` element.
- **The tracker loads lazily.** The vision JS is imported dynamically when the user presses "Start camera", and the camera opens while the model loads.
- **Delegate selection:** the GPU delegate is used unless WebGL reports a software renderer (SwiftShader, llvmpipe and similar), in which case the CPU delegate is used. The tracker also falls back to CPU if the GPU delegate fails to initialise. See "What failed".
- **Detection duty-cycle cap.** `detectForVideo` is synchronous. After each detection the loop waits at least as long as that detection took before running another. Detection therefore never uses more than about half of main-thread time, and slow devices keep rendering instead of freezing. On a device with ~10 ms inference at 60 fps no frames are skipped (needs real-device confirmation).
- **TypeScript 6.0.3, not 7.0.** typescript-eslint 8.75 and eslint-config-next 16.5 declare `typescript <6.1`. ESLint is pinned to 9.x for eslint-plugin-react compatibility.

### Alternatives rejected

- **Loading WASM and the model from the jsDelivr/Google CDN.** It would make the deployed site smaller, but it adds a third-party dependency at runtime, and the privacy promise reads better when every request goes to our own origin.
- **Shipping both WASM builds.** `tasks-vision` includes a classic build and an ES-module build, each 14.9 MB. `FilesetResolver` loads the classic one by default, so only that one is copied.
- **Importing `HandLandmarker.HAND_CONNECTIONS` for the bone list.** That would pull the vision bundle into the drawing code, so the 21 bone pairs are defined in `lib/hands/skeleton.ts` instead.
- **A Web Worker for inference.** Deferred, not rejected. The duty-cycle cap fixes the freeze for now, and support for the GPU delegate inside workers is uneven. Slice 4 will revisit this with real-device numbers.
- **`create-next-app`.** The project was scaffolded by hand to keep the config minimal and strict (`noUncheckedIndexedAccess`).

### Measured

Bundle, from `scripts/bundle-size.mjs` after `next build` (Next 16.5.1, Turbopack):

| What | Raw | Gzip |
|---|---|---|
| Initial JS for `/` (7 files) | 566.6 KiB | 175.8 KiB |
| Lazy chunks (2 files; the MediaPipe vision JS is 44.0 KiB of the gzip total) | 153.6 KiB | 45.3 KiB |
| `vision_wasm_internal.wasm` (loaded on Start camera) | 14.9 MB | 4.05 MiB |
| `hand_landmarker.task` model (loaded on Start camera) | 7.8 MB | 5.55 MiB |

After pressing Start camera, a visitor downloads about 10 MiB compressed.
Most of it is the WASM and the model, not our code.

Tracker loop, headless SwiftShader (see note at the top; one run each, after ~3 s):

| Configuration | Inference / frame | Render fps | Tracker fps |
|---|---|---|---|
| GPU delegate on SwiftShader | 1867–2076 ms | 0 | 0 |
| CPU delegate, no duty cap | 304–412 ms | 1–5 | 2–3 |
| CPU delegate, duty cap (shipped) | 54–75 ms | 25–28 at 1440, 45–46 at 390 | 6–7 |

Real-device inference ms and fps: **needs real-device measurement.**

### What failed or surprised me

- **The GPU delegate "works" on a software renderer.** It initialises without error on SwiftShader, so the try-GPU-then-CPU fallback never triggers. Each call then blocks the main thread for about 2 s. Any visitor with hardware acceleration turned off would see a frozen page. Hence the renderer check.
- **The CPU delegate was also slower than expected at first** (about 300 ms). Once the duty-cycle cap gave the page time to render, inference itself dropped to 54–75 ms. My guess is that the starved compositor and SVG filter were competing with it. I haven't verified that.
- **The render fps gap at 1440 (25–28) vs 390 (45–46)** probably comes from the SVG duotone filter running on a larger area in software compositing. If it shows up on real hardware too, slice 3 can do the duotone in the particle scene's shader instead of with CSS.
- **The first duotone curve was too light.** The fake feed's mid-grey became a muddy mid-blue that would have competed with the particles. A 4-stop table now holds the lower half of the range near Prussian ink.
- **The screenshot script orphaned a server.** Killing `pnpm exec next start` left `next-server` running on the port, and after the next build it served 500s. The script now runs `next` directly in its own process group and refuses to start if the port is already in use.
- **Next 16 no longer prints route sizes**, hence `scripts/bundle-size.mjs`.
- **MediaPipe logs a warning:** `Using NORM_RECT without IMAGE_DIMENSIONS is only supported for the square ROI`. Not investigated yet. Whether it affects landmark accuracy on non-square video needs checking against real hand footage.

### Known gaps after this slice

- **The skeleton has not been seen on a real hand.** The fake camera has no hand in it, so the screenshots show the feed, controls and HUD with an empty overlay. The drawing code will first be exercised by the synthetic replay in slice 2, and only on real tracking when real footage exists.
- **On a portrait phone, `object-fit: cover` crops a 4:3 or 16:9 feed hard.** A hand near the edge can be tracked yet drawn off-screen. Revisit in slice 4.
- **The error messages are placeholders.** The designed states come in slice 4.
- **The intro is a headline on a plain field.** Slice 4 plans to run the replay behind it.
