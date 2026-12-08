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

---

## Slice 2: smoothing, gestures, recorder and replay

*2026-12-08*

### What shipped

- **`lib/hands/smoothing.ts`**: a One Euro filter for each landmark coordinate (21 × 3 per hand).
- **`lib/hands/gestures.ts`**: pinch, fist and open palm.
  - Each gesture is decided from scale-free features, with separate enter and exit thresholds plus a 90 ms dwell.
  - Priority is fist > pinch > open.
- **`lib/hands/pipeline.ts`**: raw frame in, smoothed and classified frame out.
  - Hands are kept in stable slots: the nearest previous wrist wins, and the handedness label only breaks ties.
  - A slot that sees no hand for 250 ms resets its filters.
- **`lib/hands/source.ts`**: one `HandSource` interface for the camera (`live.ts`) and for replay (`replay.ts`). `session.ts` connects a source → pipeline → store, and nothing downstream can tell the two sources apart.
- **`lib/hands/recording.ts`**: the replay file format, a validating parser for untrusted files, and the `Recorder`.
- **UI:**
  - "Try it without a camera" plays the synthetic demo.
  - "Record hand data" saves raw landmarks as a local download.
  - "Open a recording" plays a file from disk.
  - The overlay marks gestures, and `?debug` shows per-hand feature values.
  - `?replay&at=<ms>` starts the demo part-way through.
- **`scripts/make-replay.mjs`**: generates `public/replays/demo.json` (see the synthetic data section below).
- **Vitest:** 24 tests over smoothing, gestures, the file format, the pipeline on the fixture, and fit math.

### Decisions

- **Features are ratios, not distances.**
  - Pinch is thumb tip to index tip divided by palm length (wrist → middle MCP).
  - Finger extension is wrist → tip divided by wrist → PIP.
  - Thumb spread is thumb tip to index MCP divided by palm length.
  - Distances are taken in pixel space (x × width, y × height), so 16:9 video doesn't stretch them. A test checks that moving and scaling a hand leaves the features unchanged.
- **Hysteresis plus dwell, not either alone.** Separate thresholds stop flicker while a feature hovers near a boundary. Dwell stops one-frame glitches. Without dwell, a 2-frame tracking glitch would fire the open-palm burst in slice 3.
- **`gestureSince` lives on the hand, not in events.** Slice 3 needs the burst to fire on the rising edge of open palm. Renderers poll every frame, so they compare `gestureSince` with the last value they saw. Gestures don't need an event emitter.
- **Recordings store raw landmarks.** Smoothing and gesture changes can then be re-run against the same input, which is the point of replay as a test tool.
- **The replay file format:**
  - 63 numbers per hand, rounded to 4 decimals (~0.1 px at 1280 wide), with `t` relative to the first frame.
  - A `source` field ("synthetic" or "recorded"); the UI labels replays by what the data *is*, so a synthetic file opened from disk is still labeled synthetic.
  - The parser checks every frame before anything reaches the pipeline, because the file comes from the user's disk.
- **The view never crops more than 30% of either axis (`fitTransform`)** (moved up from slice 4).
  - On a 390 × 844 screen, `object-fit: cover` of a 16:9 frame shows only the middle ~27% of its width, and the demo hands were fully off-screen.
  - Plain `contain` made them tiny.
  - The fix crops up to 30% and letterboxes the rest. CSS can't express that, so the `<video>` element is now positioned and sized inline from the same transform the overlay uses, and the two always line up.
- **The replay loop resets the pipeline**, so filters don't smear the jump from the clip's end back to its start.

### Alternatives rejected

- **Using `worldLandmarks` for features.** They are metric and need no aspect correction, but storing them would double the replay files, and image landmarks with pixel-space correction were enough for ratios.
- **Classifying with MediaPipe's GestureRecognizer.** It recognises a fixed set (thumbs up, victory and so on) and has no "pinch". Its output also can't carry the hysteresis and strength values that slice 3's particle forces need.
- **Keying slots by handedness only.** MediaPipe can swap the label for a frame, which would teleport a hand's filters. Position decides first.
- **Frame-count dwell.** The tracker's rate varies (6 fps headless, ideally 30+ on real devices), so dwell is in ms.

### The synthetic fixture, and what it can and cannot show

`demo.json` comes from a toy model, not a tracker:
- the palm geometry is fixed;
- each finger bends at three joints from one "curl" value;
- the thumb blends between hand-placed keyframes;
- noise is Gaussian at σ ≈ 1.5 px in x and y;
- its depth (z) is only roughly consistent.

It runs two hands for 12 s at 30 fps, and includes hands leaving and re-entering, size changes, tilt, and a pinch-and-drag.

It is good enough to exercise the code paths: slot assignment, resets, the replay loop, the overlay and the UI. It **cannot** validate thresholds. I set the thresholds after printing this model's feature values, so the gesture tests passing on it is partly circular. Real hands will differ: thumb spread on real open palms is the value I'd distrust most.

### Measured

From `pnpm test` (synthetic signals; see above):

| What | Value |
|---|---|
| Still-hand jitter after One Euro (σ ≈ 1.5 px input, 30 Hz) | 35.7% of input RMS |
| Steady lag on a 1 frame-width/s sweep | 20.6 px at 1280 wide (16 ms) |
| Annotated gesture spans classified as intended (9 spans) | 100% of frames each (circular, see above) |
| Right-hand gesture changes over the 12 s clip | pipeline 6, single-threshold naive on raw 10 |

Bundle (`scripts/bundle-size.mjs`):

| What | Raw | Gzip |
|---|---|---|
| Initial JS for `/` | 576.7 KiB | 179.6 KiB (+3.8 KiB vs slice 1) |
| Lazy chunks | 154.6 KiB | 45.9 KiB |
| `public/replays/demo.json` (loaded only for the demo) | 311 KiB | 87.5 KiB |

Headless replay renders at 59–60 fps at both widths. With no inference running, that's the ceiling of the browser's rAF. In this round the camera path measured 15–43 fps for render and 84–189 ms for inference. Across the runs in this slice, render at 1440 ranged from 6 to 27 fps with the same code: **headless timing on this machine is too noisy to compare anything finer than large effects.**

### What failed or surprised me

- **The first gesture thresholds were guesses, and the first test run failed: 0% of an open-palm span was recognised.** Printing the features showed that thumb spread on the open-palm pose (0.68–0.77) was below my guessed 0.75 entry threshold. The index finger in a pinch (0.93) was also nearly at the 0.9 gate meant to exclude fists. Lesson: print features before setting thresholds, and expect to repeat that with real footage.
- **Portrait cropping was much worse than I'd noted in slice 1**: both demo hands were fully off-screen at 390. Seeing the screenshot is what moved the fix up two slices.
- **Vitest 5 hides `console.log` from passing tests** by default. `--silent=false` brings back the `[measured]` lines.
- **Copy honesty:** the first label was "Watch a recorded demo", for data that was generated, not recorded. It's now "Try it without a camera", and the status line says "Demo replay (synthetic hands)".
- **The first bad-file message was developer-speak** ("wrong format field"). The UI now says what to do, and the detail goes to the console.

### Known gaps after this slice

- **No threshold or smoothing parameter has met a real hand.** Real recordings made with "Record hand data" can be dropped into `public/replays/` and run through the same tests.
- **Recording in headless captured only 7–10 frames in 2 s**, because the tracker runs at ~4 fps there. The format and download are verified; the frame rate on a real device isn't.
- **The overlay draws the same ring for fist and open palm**; only the label tells them apart. Slice 3's particles carry the real feedback.
- **Notices stay up until the next session starts.**
