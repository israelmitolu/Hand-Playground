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

---

## Slice 3: the particle scene

*2026-12-09*

### What shipped

- **65,536 particles simulated on the GPU** (`components/scene/`).
  - `GPUComputationRenderer` ping-pongs two float textures (velocity, then position), and the points are drawn with additive blending.
  - The scene, three.js and R3F load only once a session starts.
- **Behaviour:**
  - At rest, particles drift like speckle on photo paper.
  - With hands in view, each particle belongs to one fingertip of one hand and orbits it.
  - **Pinch** pulls that hand's particles into a tinted knot between thumb and index.
  - **Fist** collapses them into an ember on the palm.
  - **Open palm** fires a one-frame outward impulse from the palm. The pull back home is loosened and then recovers over ~0.4 s, so the spray flies out and returns.
- **`lib/particles/handForces.ts`** (framework-free, tested): turns smoothed hands into world-space points and eased gesture strengths, and fires a burst on the *rising edge* of open palm (a new `gestureSince`).
- **The skeleton is now off by default.** The particles are the view; S still toggles the diagnostic skeleton.
- **If WebGL can't run the simulation, the page falls back to the skeleton** with a one-line notice. This covers an init error from `GPUComputationRenderer`, or any render error caught by an error boundary.
- **Debug and test hooks** (`?debug` only, since `__handPlayground` exists only with the HUD):
  - `?hold=<ms>` freezes a replay on one frame for stills.
  - `window.__handPlayground.pause()` freezes the simulation.

### Decisions

- **World units are half the shorter screen side.** Forces, orbit sizes and burst speed then feel the same on a phone and a desktop. The orthographic camera's zoom is that unit in px.
- **GPGPU over vertex-shader-only animation** (as planned): attract, collapse and burst all need velocity that persists between frames.
- **Half-float fallback.** Float render targets are used where `EXT_color_buffer_float` exists, half float otherwise (older mobile GPUs). The HUD shows which is in use.
- **Sub-stepped simulation.** Each frame is split into steps of at most 1/15 s, stable for these springs, and capped at 0.1 s a frame. Simulated time then matches real time down to ~10 fps, and a stall can't fling particles off screen.
- **Brightness is compensated for density.** Additive points saturate quickly: about 6,500 points per fingertip clip to flat white and lose the hand's colour.
  - Per-particle alpha is set per state (dust 0.28, fingertip 0.13, pinch 0.028, fist 0.045).
  - It's scaled by particle count and by pixel area: a phone's smaller world unit packs the same particles into ~1/5 of the pixels.
  - The area factor is floored at 0.3, because below ~1/255 per particle an 8-bit canvas drops the contribution entirely.
- **Rayleigh-distributed orbit radii.** Each cluster is a 2D Gaussian glow: a bright core, a soft edge, no hole and no rim.

### Alternatives rejected

- **Simplex curl noise for drift.** It was replaced by the analytic curl of a sum of sines: divergence-free, a few lines, no imported noise code, and it looks like slow water, which suits the rinse theme.
- **Bloom post-processing.** It isn't needed at this density, and it would cost a full-screen pass on exactly the devices that are already slow. Slice 4 can reconsider it for the top tier.
- **Putting particle forces in Zustand or React state.** Same reasoning as the landmarks: everything per-frame is plain arrays read in `useFrame`.
- **`object-fit` for the video** (from slice 2). The video is now sized by its own `useVideoFit` hook, not by the overlay (see below).

### Measured

Bundle (`scripts/bundle-size.mjs`):

| What | Raw | Gzip |
|---|---|---|
| Initial JS for `/` | 583.1 KiB | 182.0 KiB (+2.4 KiB vs slice 2) |
| Lazy: three.js + R3F + scene chunk | n/a | 240.7 KiB |
| Lazy: all chunks | 1,070.9 KiB | 288.8 KiB |

From the tests:
- A burst fires once per open-palm onset: 5 in the 12 s synthetic clip, at 100, 533, 4933, 8733 and 11100 ms, matching the clip's script.
- Pinch and fist strengths ease to >0.95 while held and <0.05 after.
- The spring drops below 0.2 on a burst and recovers above 0.9 within 30 frames.

Headless SwiftShader render rate with 65,536 particles, final pass:
- **Replay:** 12–31 fps (before particles: 59–60).
- **Camera:** 3–10 fps (before: 15–43). The machine was also running two other Next servers during this run.

This is software rendering, so it says little about a GPU. It does say that **a device without a usable GPU can't run this tier**, which is what slice 4's tiers are for. Real-device fps: **needs real-device measurement.**

### What failed or surprised me (several rounds)

1. **Everything lagged and smeared.** With the first 1/30 s step clamp, a 12 fps headless run simulated at 40% of real time while the replay ran in real time. Particles trailed the hands, and the pinch "knot" was a smeared square. Fixed with sub-stepping.
2. **Each fingertip cloud became a thin spiral hook.** Orbit angle and orbit radius both came from the same random, so every cluster lay on one curve r(θ). The angle now uses its own hash.
3. **Saturation, three times over.**
   - The fingertip clusters went flat white.
   - The pinch knot became a hard white disc.
   - At 390, the knot then had a *hole*: brightness was tied to the radius random, so the centre particles were the faintest, and a `discard` threshold removed them.
   - Fixed with per-state alpha, density compensation, a separate brightness hash, and no threshold.
4. **The fist was invisible**, then a white donut. A minimum orbit radius left a ring; Rayleigh radii fixed it.
5. **Burst spam under load.** With the machine busy (3–8 fps), a held open palm fired 10 bursts.
   - The cause was a slice 2 design flaw: the pipeline dropped a hand after 250 ms of wall time without seeing it, so any stall looked like the hand leaving and coming back.
   - A hand is now gone only when frames keep arriving without it (one missed frame plus 250 ms, or three missed frames).
   - This affects live tracking on slow devices too; the headless tracker ran at 150–250 ms per frame. Two tests cover it.
6. **A regression from my own default change.** Turning the skeleton off by default left the camera video unsized and stretched: the video's sizing code ran after the overlay's "hidden" early return. It now has its own hook (`useVideoFit`), independent of the overlay.
7. **The replay hold froze on the wrong frame** when shader compilation stalled the page past the hold time. It now jumps to the frame at the hold time; a test covers it.
8. **The screenshot harness itself.**
   - Under software GL, taking a screenshot can lag the requested moment by seconds; the "fist" shot once caught the burst after it. The harness now waits for HUD conditions and pauses the simulation.
   - The fixed port 3100 collided with another project's dev server, so the script now asks the OS for a free port.
9. **Initial particles started in a square** (rest spots in [-1,1]² before the screen's aspect was applied), which a visitor would have seen as a growing rectangle on load. They now start spread over the screen.

### Known gaps after this slice

- **Nothing here has met a real GPU or a real hand.** Brightness, spring constants and burst speed were tuned on synthetic data in software rendering, and need a pass on real hardware.
- **Without the skeleton there's no hint of what gestures exist,** so slice 4's intro has to teach them.
- **At small sizes, the pinch knot and the fist ember differ mainly in colour** (yellow vs white).
- **The `uMotion` uniform for reduced motion is wired but always 1.** Slice 4 sets it.
- **No quality tiers yet.** 65,536 particles is the only setting.

## Slice 3b: effects (fire, ink, bloom)

*2026-12-09*

The review of slice 3 was blunt: nothing about it was very cool yet. Soft dots orbiting fingertips are correct, but they're not a reason to open the camera. This slice adds two effects and a bloom pass, and makes the effect switchable.

### What shipped

- **Effect switcher:** Light, Fire and Ink.
  - Use the buttons in the control bar, keys 1, 2 and 3, or `?effect=` in the URL.
  - **Fire is the default.**
  - Each effect is its own simulation, remounted on switch.
- **Fire** (`components/scene/fireShaders.ts`). This runs on the same 65,536-particle GPGPU as Light, with different shaders. Each particle has a life in `position.w` (1 → 0), spawns at a fingertip, rises on buoyancy through turbulence, cools along a black-body ramp (white → yellow → orange → red), then respawns.
  - **Fingertips:** five candle flames per hand.
  - **Pinch:** a blue-white torch jet from the palm out through the pinch point.
  - **Fist:** a smouldering coal on the palm. Respawn is throttled to about 40% of particles, and embers rise slowly.
  - **Open palm:** a fireball. Half the hand's particles respawn at the palm with Rayleigh-distributed outward speeds. Fast ones start cooler, so the ball has a hot core and a red edge.
  - **No hands:** sparse embers drift up from the bottom edge (about 5% of particles alive).
- **Ink** (`components/scene/FluidSim.ts`, `fluidShaders.ts`). This is a 2D stable-fluids simulation, adapted from Pavel Dobryakov's MIT-licensed [WebGL-Fluid-Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation). The licence notice is kept in the shader file.
  - **What it runs:** velocity, curl, vorticity confinement, divergence, 20 Jacobi pressure iterations, gradient subtraction and advection, on half-float render targets.
  - **Grid sizes:** 128 cells on the short side for velocity, 512 for dye.
  - **Fingertips:** stir the fluid with their measured velocity, and leave ink in proportion to the distance moved.
  - **Pinch:** spins a vortex and bleeds sensitizer-yellow ink.
  - **Fist:** pulls the fluid in toward the palm.
  - **Open palm:** blows it out radially.
  - **No hands:** an occasional slow stroke keeps the screen alive.
- **Bloom on all effects,** via `@react-three/postprocessing` (pmndrs `postprocessing`): mipmap blur, luminance threshold 0.3, intensity 0.9.
- **The screenshot harness now renders on this machine's GPU,** through ANGLE's OpenGL backend (`--use-angle=gl`), and prints the renderer. `--software` still forces SwiftShader. It also gained a `replay-play` shot (the clip playing, not held), because the ink is driven by motion and a held frame has none.

### Decisions

- **Fire respawns in both GPGPU passes.** The velocity pass and the position pass both compute "respawn now?" from the same old life, uniforms and per-spawn hash. They agree without a third texture or a CPU round-trip.
- **Ink stays a grid fluid, not particles advected by a fluid.** Dye on a grid gives continuous, smoky tendrils that 65k points can't. It also costs a fixed amount, independent of how much ink is on screen.
- **Ink display drops thin dye:** `smoothstep(0.03, 0.15)` on the dye level, then a soft clip.
  - Without the cutoff, dye diluted to near-nothing still covered the whole screen in a blue haze within seconds, and the video vanished.
  - With it, ink reads as clouds with edges.
- **Fingertip speed for Ink is measured over real frame time, but the fluid steps at most 1/30 s.** The first version clamped `dt` before measuring speed. At 3 fps that overestimated speed 10×, and the screen flooded.
- **Continuous forces (swirl, suction) are scaled per 60 fps frame**, so a slower device doesn't get a weaker vortex.
- **Bloom over a transparent canvas worked as-is.** The postprocessing passes keep the canvas transparent, and the glow composites over the video. I had planned to render the video into WebGL in case it didn't.

### Alternatives rejected

- **three.quarks / three-nebula particle systems for fire.** They're CPU-emitter systems built around sprites and textures. Fire on the existing GPGPU reuses the hand uniforms, costs nothing extra in the bundle, and keeps 65k particles on any GPU that runs Light.
- **Pavel's original code as a dependency.** It isn't packaged. It owns its own canvas and input, and includes bloom and sunrays we already get from postprocessing. Porting the ten shaders (~200 lines) into three.js materials was smaller than adapting it.
- **A fluid-driven fire** (fire as hot dye with buoyancy in the grid). It looks better than particles at rest, but loses the sharp sparks and the per-finger candle shapes. Worth revisiting.

### Measured

**Render rate on this laptop's integrated GPU (Intel UHD 630, Mesa, headless Chromium through ANGLE GL), with replay input and bloom on:**
- **Light, Fire, Ink:** 59–60 fps in every shot, at both 390×844 and 1440×900.
- That is the vsync cap. Headroom above it isn't measured yet. The quality tiers in slice 4 need a frame-time measurement, not an fps one, to see it.

**The same scenes under SwiftShader (software):**

| Setup | 1440×900 | 390×844 |
|---|---|---|
| Fire, no bloom | 34–42 fps | 38–51 fps |
| Fire, with bloom | 1–3 fps | 6–10 fps |

Bloom's mipmap chain is the expensive part on a CPU. A device without a usable GPU must run with bloom off; this feeds slice 4's tiers.

**Ink grid sizes** (shown in the HUD):
- 1440×900: velocity 205×128, dye 819×512.
- 390×844: velocity 128×277, dye 512×1108.

**Bundle:**
- Initial JS for `/` is unchanged at 182.1 KiB gzip.
- The lazy scene chunk grew from 240.7 to **286.2 KiB gzip** (+45.5 KiB: postprocessing plus the two effects).
- 31 tests pass. Nothing new is unit-tested, because these are shader effects; the screenshots are their check.

### What failed or surprised me

1. **The first fireball was a donut.** Uniform outward speeds with a minimum leave a hole after 250 ms. Rayleigh speeds fixed it, the same lesson as slice 3's orbit radii.
2. **Flames leaned like comets.** The turbulence was the slow, large-scale drift field borrowed from Light, which acts as wind. Sampling it at 9× the frequency and 3× the speed turns it into flicker, and the flames now stand up.
3. **The first fist was a horizontal smear.** Long-lived, slow embers were carried sideways by the same wind.
4. **Ink flooded the screen twice:**
   - first from the clamped-`dt` speed bug;
   - then at a real 60 fps, because ink per frame was tuned at 3 fps.
   - **Tuning in software rendering was misleading for anything frame-rate dependent.** Moving the harness onto the GPU should have come first.
5. **A real GPU was available to headless Chromium all along.** `--use-angle=gl` finds the Intel iGPU. Every fps number before this slice was SwiftShader.

### What looks off

- **Bloom draws faint concentric bands** in the dark background around bright areas. This is 8-bit quantisation of the wide, low-level glow, visible on close inspection at 1440.
- **The synthetic replay never stops moving,** so Ink always looks busier in the shots than it will with a real hand that rests.
- **Fingertip spawn points are white-hot dots** during a fireball, because flames respawn there while the burst is in flight.
- **Pinch ink is yellow over blue, so it mixes to a muddy green-grey** where they overlap.

## Slice 4: permission, designed states, mirror, reduced motion, quality tiers

*2026-12-09*

### What shipped

- **The intro teaches the gestures,** since the skeleton is off by default: Move, Pinch, Fist and Open your hand, each with one line.
  - On wide screens the guide sits in a column at the bottom right; on phones it's a list under the copy.
- **The demo plays behind the intro.** Before this, the top half of the landing page was empty blue. Now the synthetic hands burn in Fire behind the copy, with a scrim for legibility.
  - It also plays behind error states.
  - "Try it without a camera" brings the running demo forward instead of reloading it.
  - It doesn't run with reduced motion; that intro stays still.
- **A "Waiting for the camera…" state** while the browser's permission prompt is up, with Cancel.
- **Designed error states,** each with a heading, what to do, and a way forward. Each one offers "Try it without a camera", made primary when retrying can't help.
  - **denied:** how to unblock the camera in site settings.
  - **denied, known up front:** if the Permissions API already says the camera is blocked, the page opens on that state rather than a Start button that can only fail. If the visitor unblocks it while the page is open, the state clears itself.
  - **not-found** and **in-use.**
  - **insecure** and **unsupported:** no Try again, since it can't work.
  - **tracker:** new in this slice. The camera worked but the model or WASM didn't load, which previously surfaced as "unknown".
- **Mirrored view, on by default,** with an M key and a button. The video gets a CSS `scaleX(-1)`. Landmarks get the same flip in `fitTransform`, so the skeleton, particles and fluid all agree.
- **The handedness label is now swapped at the tracker.** MediaPipe labels hands as if the input were a mirrored selfie image; we pass it the camera's unmirrored frames.
- **Reduced motion** (`prefers-reduced-motion`, followed live):
  - no bursts;
  - drift, flicker and fluid forces at 25%;
  - no demo behind the intro;
  - the gesture guide says bursts are off.
- **Quality tiers chosen by measured frame time** (`lib/perf/quality.ts`, framework-free, 5 tests):

  | Tier | Particles | DPR cap | Bloom | Ink grid / dye |
  |---|---|---|---|---|
  | high | 256² = 65,536 | 2 | on | 128 / 512 |
  | medium | 192² = 36,864 | 1.5 | on | 96 / 384 |
  | low | 128² = 16,384 | 1 | off | 64 / 256 |

  - **Stepping down:** after 2 s with mean frame time over 22.2 ms (below 45 fps).
  - **Stepping up:** after 8 s under 17.5 ms (above 57 fps).
  - **Warm-up:** 1.5 s after any change, for shader compilation and remount.
  - **Stalls:** deltas over 250 ms (hidden tab, GC) are ignored.
  - **Back-off:** after falling from a tier it waits 20 s before retrying, doubling each time, so a borderline device doesn't flip between two tiers.
  - **Software renderers** (SwiftShader, llvmpipe) start on low.
  - `?tier=` fixes the tier. The HUD shows the tier and the number of changes.
- **The screenshot harness** simulates each camera failure in the page (a rejecting `getUserMedia` with the browser's error name, `isSecureContext` false, no `mediaDevices`, a blocked model URL, or a Permissions API that says denied). Every state gets a real screenshot.

### Decisions

- **The error lives apart from the session status.** With a demo playing behind the intro, the status is "running" while an error is on screen. `errorKind` is cleared only when the visitor starts something; a backdrop start keeps it.
- **A backdrop that fails is silent and isn't retried.** The visitor didn't ask for it; the intro just stays static. Otherwise a failing demo fetch would loop: fail, back to idle, start the backdrop again.
- **The tier remounts the simulation.** Particle count and grid size are fixed at creation. A tier change costs a visible reset, at most once every few seconds and rarely more than once a session.
- **Frame time, not fps, drives tiers, and only downward moves are fast.** At a 60 Hz vsync cap, "60 fps" can't say how much headroom there is. Stepping down quickly matters more than stepping up.
- **The mirror applies to replays too.** The synthetic fixture is authored in camera coordinates like a real recording, so the same flip shows it the way a visitor would see themselves.

### Alternatives rejected

- **A static illustration or video loop behind the intro.** The real scene is the pitch, and it's already in the lazy chunk. A video would add megabytes and go stale whenever the effects change.
- **Picking tiers from `navigator.hardwareConcurrency` or `deviceMemory`.** They don't measure the GPU, and Safari doesn't expose `deviceMemory`. Measuring is cheap and honest. The only up-front guess is "software renderer → low".
- **Swapping handedness only when mirrored.** The label describes the subject's hand, not the view. It depends on what MediaPipe was given (unmirrored frames, always), not on how we display it.

### Measured

**On the Intel UHD 630 iGPU (headless Chromium, ANGLE GL), high tier, 1440×900 and 390×844:**
- Render: 59–60 fps in every replay and live scene (the vsync cap). Tier changes: 0.
- **Live camera, MediaPipe GPU delegate: inference 12.7–16.3 ms a frame**, tracker 20 fps. The detection duty cycle (wait as long as inference took) caps it there. This is the first real-GPU tracker number in this log.

**Under SwiftShader:**
- The tier starts at low, as designed (software renderer detected).
- Render rates on low:

  | Scene | 1440×900 | 390×844 |
  |---|---|---|
  | Replay, Fire | 20–24 fps | 40–50 fps |
  | Camera | 24 fps | 33 fps |

- CPU-delegate inference: 192 ms at 390. At 1440 the HUD read 3,477 ms, presumably a stalled first frame.
- **This is the "no usable GPU" floor:** usable for replay at phone sizes, not for camera tracking.

**Reduced motion:** 0 bursts while the replay crossed open-palm onsets (`replay-reduced-motion`, asserted by the harness).

**Bundle:**
- Initial JS 184.4 KiB gzip (+2.3 KiB: intro states, store, quality governor).
- The lazy scene chunk is 286.6 KiB gzip.
- **What the landing page now costs:** the lazy scene chunk (286.6 KiB) plus the synthetic demo (311 KiB raw, 92 KiB gzipped) load immediately, except with reduced motion. Before, they loaded only after a click. The 7.8 MB model (5.9 MB gzipped) still loads only on Start camera.

**Tests:** 37 pass. New ones cover the governor (steady 60 stays high; 30 fps steps down one tier at a time within ~3.5 s; stalls ignored; slow climb with headroom; back-off on a borderline device that manages medium but not high) and the mirror mapping.

### What failed or surprised me

1. **My own copy was inaccurate.** The first error screen said "You can still play with a *recorded* pair of hands". The demo is synthetic. It now says "simulated, not recorded".
2. **The first backdrop screenshots showed an empty landing.** The shot was taken at network-idle, before the scene chunk and demo had loaded. On a slow connection a visitor sees that empty state for as long as the chunk takes, so the static intro still has to stand on its own. It does, because it's the previous design.
3. **Simulating camera failures was easier than expected.** `getUserMedia` rejecting with a `DOMException` of the right name exercises the real classification path. The earlier plan assumed only "denied" could be tested headlessly.

### What looks off

- **At 390, the demo's flames pass behind the headline.** It stays readable (bold, near-white, over the scrim), but it's busy.
- **The handedness swap is per MediaPipe's documentation and is not verified with a real hand.** If it's wrong, the two hands' colours are swapped and nothing else changes.
- **A tier change resets the particles,** a visible pop. It hasn't been seen on this machine, which never left high.
- **Faint concentric bloom bands** (from slice 3b) are still there on high and medium.
- **Nothing has been tested on a phone.** 390 px is a desktop browser at phone width: no real touch, no mobile GPU, no iOS Safari camera prompt.

## Slice 3c: cel-shaded effects (Orb, Fire)

*2026-12-09*

The review of slice 3b was blunt again: "this looks ugly… I thought they would look good like anime style… this just looks like particle fires." The reference was anime energy-sphere and fire-technique effects. The diagnosis: what makes those read as anime isn't the subject but the drawing. They use:
- flat colour bands with hard edges;
- bold silhouettes;
- shapes that boil on every drawing, not smoothly;
- speed lines;
- a charge-up before every release;
- impact frames.

Thousands of soft additive points can't produce any of that, however well tuned.

### What shipped

- **Two new effects drawn as shaders on quads placed at the hands** (`components/scene/toonShaders.ts`, `VfxFields.tsx`). They have no particles and no simulation.
  - Every shape is a signed-distance or noise field cut into 3–5 flat colour bands with one-pixel antialiased edges (`fwidth`).
  - Noise advances in stepped time, 12 drawings a second, so shapes boil like hand-drawn effects.
  - Normal (premultiplied) blending, not additive, so colours stay flat instead of washing to white.
- **Orb (the new default).**
  - **Open palm:** charges a spinning sphere in about 0.7 s.
    - The sphere is banded blue with a small white core.
    - White swirl lines rotate about one dominant axis, with a fainter cross-current.
    - Two orbit rings, with their back halves hidden behind the sphere.
    - Crescent wind blades spiral just outside it.
    - While charging, speed lines converge on it.
  - **Pinch:** squeezes it to the fingertips.
  - **Fist:** releases it as a shockwave: a white flash, a jagged ring with radial speed lines, an impact frame, and a short screen shake.
- **Fire, redrawn.**
  - **Fingertips:** cel-shaded candle flames, with a dark-red outline and red, orange, yellow and pale-core bands. Inner bands follow their own noise so they read as licks, not rings; the edges are scalloped.
  - **Open palm:** a big flame in the palm.
  - **Pinch:** a flamethrower jet out from the pinch point, bluish at the nozzle.
  - **Fist:** a large hot flame around the fist.
  - **Fist then open:** a fireball that rises, throws sparks, and turns into toon smoke. It comes with an impact frame and a shake.
- **Gesture logic is framework-free** (`lib/vfx/handFx.ts`, 6 tests):
  - charge, with a 0.8 s hold grace so open → relax → fist still releases;
  - release on the rising edge of fist;
  - fireball only within 1 s of a fist.
- **`HandForces` gained eased open-palm strength and hand size** (wrist to middle knuckle). Effects scale with how near the hand is.
- **The impact frame** inverts the whole stage (`filter: invert(1) hue-rotate(180deg)`) for 90 ms, about five frames. The shake is a 280 ms Web Animations translate. Neither runs with reduced motion. The fireball also doesn't, because it rides on the open-palm burst, which reduced motion turns off.
- **The intro's gesture guide is per effect.** The headline is now "Conjure with your hands." The demo behind the intro uses the Orb.
- **The particle Fire from slice 3b is deleted.** Light and Ink stay as effects 4 and 3.
- **The harness** has a `replay-release` shot, which waits for the first release or fireball and freezes 220 ms later.

### Decisions

- **Shaders on quads, not full-screen passes.** Each effect pays only for its own pixels, about a hand-sized square per element.
- **The names stay generic** ("Orb", "Fire"). This is a public portfolio piece; it borrows a style, not a franchise's names or designs.
- **Charge, then release.** A release only lands if there was a visible build-up. The orb needs at least 25% charge, and the fireball needs a fist within the last second. Opening the hand alone no longer fires anything in these effects.
- **Flames always point up,** whatever the hand's angle. Fire rises; tilting the flame with the hand looked wrong in early reasoning, and needs a real hand to judge.

### Alternatives rejected

- **Sprite-sheet flipbooks** of drawn effects. That would mean licensing or drawing frames, and the frames can't follow the hand's size or the gesture's strength.
- **More particle tuning.** The problem was the medium, not the parameters.
- **A dark outline on the orb.** It made the orb read as a sticker. Energy reads better with a light edge and bloom.

### Measured

- **Intel UHD 630 (headless Chromium, ANGLE GL):**
  - Orb and Fire render at 57–60 fps (the vsync cap) in every replay shot at both widths, high tier.
  - Live camera on the Orb: 59–60 fps, with the tracker at 20 fps and 18–19 ms inference (fake camera, no hand in frame; re-checked after writing this entry).
- **Bundle:**
  - Initial JS: 184.6 KiB gzip.
  - Lazy scene chunk: 291.0 KiB gzip (+4.4 KiB; the deleted particle fire offsets most of the new shaders).
- **Tests:** 43 pass (+6).

### What failed or surprised me

1. **My first orb was a white blob.** A big white core plus bloom hid the swirl lines, which are the whole point. A mostly saturated-blue body and a small core fixed it.
2. **The first shockwave filled the screen and had a notch.** Noise sampled on `atan()` angle jumps at ±π. It's now sampled on the direction vector.
3. **The first flames were white candles with flat bottoms.** The core band was too wide, and the teardrop was cut by the quad edge.
4. **React's lint rule forbids mutating objects held in `useState`** (meshes, uniforms). The per-frame work moved into plain `Rig` classes that own their meshes. That's the same pattern the simulations already used, and a cleaner split anyway.

### What looks off

- **Stills can't show what matters most:** the boil, the spin, the charge-up, the impact frame. Every judgement here is from screenshots. The impact frame isn't captured at all (it lasts 90 ms).
- **The orb's swirl lines are still busier than the reference look,** which has fewer, bolder streaks.
- **The flamethrower jet is very large** (4.5 hand sizes) and often runs off screen.
- **The fist flame is a single teardrop** rather than a blaze wrapping the fist.
- **On the landing page the demo orb passes behind the headline.**
- **Faint concentric bloom bands** are still visible around the orbs.
- **Untested with a real hand,** as before.

## Slice 3d: bolder orb, Blue fire and Lightning, fist charge, held flame

Feedback on 3c:
- the orb's swirl lines were too busy, and should be bolder;
- Ink looked terrible: replace it with blue fire, or lightning;
- the fire should swirl;
- holding a fist should charge, and opening it should explode;
- a palm turned sideways should hold the flame, as if carrying it.

### What changed

- **Orb streaks:** three broad comma-shaped streaks instead of seven thin lines plus a cross-current.
  - Each streak is a pale stroke with a white centre, and tapers toward the poles.
  - The sphere body is now saturated blue out to 80% of the radius, so the streaks have something to read against. A pale body hid them in the first attempt.
  - The orbit rings are thinner, so the streaks dominate.
- **Ink is deleted,** along with its fluid simulation (`FluidSim.ts`, `fluidShaders.ts`) and the per-tier grid sizes. The MIT credit for the port went with it.
- **New effects:** Blue fire (key 3) and Lightning (key 4). Light is relabelled **Particles** (key 5), so it isn't confused with Lightning.
- **Blue fire** is the Fire rig with its five palette colours swapped by a uniform (`uBlue`). It's one code path, so every change to Fire carries over.
- **Lightning:**
  - **Fingers:** arcs jump between neighbouring fingertips.
  - **Open or sideways palm:** a ball of lightning sits in the palm (on top of it when sideways).
  - **Pinch:** fires a forked bolt.
  - **Fist:** charges a ball that grows more and longer bolts.
  - **Release:** a burst of long bolts, plus a shockwave in lightning colours.
  - **The look:** cel bands (white core, pale, blue, dark-violet outline), redrawn at 15 drawings a second so the bolts crackle rather than slide.
- **Fist charge, then explode** (Fire, Blue fire, Lightning; `FistCharge` in `lib/vfx/handFx.ts`).
  - A fist charges fully in 1 s. While it charges, the fist flame grows, its white core spreads, and it starts to corkscrew. Speed lines spiral in.
  - Opening the hand (any non-fist pose) explodes if the charge is at least 25%. The explosion is a fireball that turns to smoke, or a lightning burst. A shockwave goes with either, plus the impact frame and shake.
  - This replaces 3c's "fist, then open throws a fireball" rule.
- **Swirling fire:** the flame shader gained `uSwirl`.
  - The column corkscrews.
  - Ribbons wind up it: the front strands of a rising helix, drawn by mapping screen x to an angle round the column with `asin(x / width)`. They're near-white over the outer bands and red over the core.
  - The open-palm flame swirls at 0.6, the held flame at 1, and the fist flame by its charge.
- **Held flame:**
  - `HandForces` now reports how sideways each palm is (`side`, eased) and the top edge of the palm (`top`).
  - When the palm is edge-on, the palm flame or lightning ball moves to rest on top of the hand, and the fingertip effects fade.
- **`HandForces.seen`** (whether the hand is in this frame) was added because presence is eased. Without it, a fist that drops out of tracking would read as "the fist opened" for a few frames and explode by accident.
- **Smaller jet:** 3.2 hand sizes, down from 4.5.
- **Synthetic replay:** the left hand now turns edge-on (rolled 77°, fingers toward the middle) from 2.2 to 5.0 s. Still synthetic, still labelled as such.
- **Harness:** a new `replay-charge` shot freezes the clip mid-fist, so the charge fills.

### Decisions

- **Sideways is measured two ways, and the more sideways reading wins** (`palmSideways`):
  - **3D:** how much the palm's normal (knuckle line × palm axis, using MediaPipe's relative z) points at the camera.
  - **2D:** the knuckle span on screen against the palm's length on screen. This is about 0.8 facing the camera and shrinks as the hand turns.
  - z is the noisiest coordinate, so the 2D estimate covers for it. The 3D one covers the case the 2D one can't: palm up with the fingers pointing at the camera, where both 2D lengths shrink together.
  - Fully sideways is reached at about 70° of roll; the effect starts at about 50°.
- **A release needs the hand to be seen opening.** Losing a clenched hand drains the charge over 0.6 s instead.
- **The held flame always rises upward** and sits on the topmost palm landmark, whichever way the palm faces. Fire rises, and the sign of the palm normal depends on handedness and mirroring, which is easy to get wrong.
- **Blue fire is a palette, not a second effect.** Its only difference is colour.

### Alternatives rejected

- **Keeping Ink alongside the new effects.** It didn't fit the cel-shaded set and cost a fluid simulation's worth of code.
- **Lightning as a per-column zigzag** (`|y − path(x)|`, slope-corrected). Where a zig is steep, every pixel in that column counts as "on the bolt", which drew hair-like fuzz. It's now the true distance to the nearest polyline segments (five checked per bolt).
- **Detecting sideways from z alone.** That would make the feature depend on the least reliable coordinate.

### Measured

- **Intel UHD 630 (headless Chromium, ANGLE GL), high tier:**
  - Orb, Fire, Blue fire and Lightning render at 59–60 fps (the vsync cap). This was measured in the `replay-play` and `replay-charge` shots at 390×844 and 1440×900.
  - All 26 scenarios pass at both widths. (Corrected in slice 6; this said 27.)
- **Sideways detection on the synthetic clip:**
  - the left hand reads ≥ 0.91 sideways for all of 3.0–4.5 s;
  - both hands read 0.00 outside 2.0–5.8 s.
  - This is in a test, but it only shows that the maths agrees with the synthetic hand model.
- **Bundle:**
  - Initial JS: 184.7 KiB gzip.
  - Lazy scene chunk: 291.5 KiB gzip (+0.5 KiB; the deleted fluid simulation offsets the lightning shaders).
  - `demo.json`: 92.6 KB gzip.
- **Tests:** 48 pass (+5: 3 fist-charge and 4 sideways tests added, 2 fireball tests removed):
  - fist charge timing, release and no release on tracking loss;
  - sideways for facing, edge-on, part-way and flattened depth;
  - the sideways span in the synthetic clip.

### What failed or surprised me

1. **The first bold orb streaks were invisible.** They were pale on a sphere that was pale inside 42% of its radius. Making the body saturated fixed it.
2. **Lightning drew faint dotted straight lines across its quads.** The distance field returned 1e3 past a bolt's end, and `fwidth` across that jump smeared antialiasing into a line of half-alpha pixels. Measuring to the endpoint instead made the field continuous.
3. **Then the bolts grew fuzz,** from the per-column distance on steep segments (see Alternatives).
4. **The first spiral ribbons were invisible:** yellow over orange. Near-white over the outer bands and red over the core both read.

### What looks off

- **Still judged from stills.** The crackle, the spin, the charge build-up and the explosion's timing all need watching in motion.
- **The held flame has only been seen on synthetic hands.** Real palms, especially cupped ones, may sit near the 50–70° thresholds and flicker between palm and held. The ease helps, but this is untested.
- **The Lightning burst's bolts are thick at full size** (the width scales with the burst). It reads as heavy rather than sharp.
- **The fire ribbons read as diagonal stripes in a still;** whether they read as a spiral depends on the motion.
- **The charge lines reach well outside the hand** (about 2 hand sizes) and overlap whatever is beside it.
- **Unchanged from 3c:** the demo passes behind the headline, the fist flame is a single teardrop, and nothing has been tried with a real hand.

## Slice 3e: Rasengan name, white lightning, no fingertip flames

Feedback after 3d: "looks good", with three changes. Lightning should be normal lightning colour. Fire doesn't need flames on the fingertips. Orb should be called Rasengan.

### Decisions

- **Lightning is white with a violet edge** instead of sky blue: a violet outline, lavender, near-white and a white core. Photographed lightning reads white with a violet cast. The blue palette read as a specific anime technique rather than plain lightning. The ring and charge-line colours follow.
- **Fire and Blue fire lost their 5 fingertip flames** (10 quads per hand down to 5). The palm, held, fist, jet and charge pieces are unchanged. A relaxed hand that isn't open, sideways, pinching or clenched now shows nothing, which keeps the screen quieter.
- **Orb is now Rasengan,** in the switcher, the intro guide, the README and the URL flag (`?effect=rasengan`). This reverses the earlier "generic names" choice at the user's request. The internal shader and controller names (`ORB_FRAG`, `OrbController`) stay, because they describe the geometry. Old `?effect=orb` links fall back to the default effect; nothing was deployed, so no alias was added.

### Alternatives rejected

- **Yellow lightning** (the cartoon icon colour): plausible, but less like real lightning. It is a three-line change in `LIGHTNING` if wanted.
- **Keeping tip flames but smaller:** the user asked for none.

### Numbers (measured)

- **Frame rate:** 54–60 fps across `replay-follow`, `replay-pinch`, `replay-charge`, `replay-burst` and `replay-mixed` for Fire, Lightning and Rasengan at 390×844 and 1440×900 on the Intel UHD 630. The one 54 was Fire's `replay-burst` at 390, mid-explosion; the rest were 58–60. All 30 shots pass.
- **Scene chunk:** 290.5 KiB with `gzip -9`, against 290.6 KiB for 3d measured the same way. (The 291.5 KiB in 3d used a different gzip setting; compare like with like.)
- **Tests:** 48 pass; lint and tsc are clean.

### What looks off

- **"Normal lightning colour" is my reading.** If yellow was meant, it is a quick swap.
- **The Lightning burst is still heavy at full size.** The recolour didn't change its thickness.
- **A relaxed hand in Fire now shows no fire at all.** That may feel empty between gestures.

## Slice 5: deploy prep and the demo-clip checklist

### What shipped

- **Static export** (`output: "export"`): `pnpm build` writes `out/` (32 files). There is no server code, so there's nothing to run at request time.
- **`vercel.json` headers**, because a static export ignores `next.config` `headers()` (Next 16 docs, "Static Exports › Unsupported Features"):
  - `Permissions-Policy: camera=(self)`, with microphone, geolocation and display-capture off;
  - a Content Security Policy: `default-src 'self'`, `connect-src 'self'`, `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`, no objects, no framing, no form posts;
  - `Referrer-Policy: no-referrer`, `nosniff`, `COOP: same-origin`;
  - caching: a year, immutable, on `/_next/static`; a week plus stale-while-revalidate on the model and WASM (their paths aren't content-hashed); an hour on the replay.
- **`scripts/serve-static.mjs` and `pnpm preview`:** serves `out/` with the headers read from `vercel.json`, so local runs see the deployed policy.
- **The screenshot harness now runs against that server** instead of `next start`. Any CSP violation fails a scenario, except the one known below.
- **`docs/DEMO_CLIP.md`:** setup, capture settings, a timed shot list, fallback and reduced-motion takes, a real-device numbers take, cut lengths and aspect ratios, and captions.
- **README deploy section** with post-deploy checks. The page description now matches the effects.

### Decisions

- **The CSP is a privacy feature, not just hardening.** "No video is uploaded" was a promise in code review; with `connect-src 'self'` the browser enforces that the page can't send anything to another origin. `'unsafe-inline'` stays in `script-src` because a static export inlines Next's bootstrap scripts and has no per-request nonce. There's no user-generated content to inject, so the risk that leaves is small. The policy's job here is the network lockdown.
- **`'wasm-unsafe-eval'` rather than `'unsafe-eval'`:** MediaPipe's WASM compiles under the narrower keyword. Live tracking, recording and every error state pass with it.
- **No `packageManager` pin.** This machine has pnpm 12.18.0; I couldn't verify that Vercel provides pnpm 12, and the lockfile (v9) installs with its default pnpm. Pinning risked a failed first deploy for no gain.

### Alternatives rejected

- **Keeping a Node server (`next start`)** and setting headers in `next.config`: it adds a runtime for an app that has none.
- **A hash-based CSP** (hashing the inline scripts at build time): stricter, but it would need rewriting on every build and could break silently. Not worth it for a page with no user content.
- **Patching MediaPipe to turn its logging off** (see below): it would mean reaching into minified private fields. The CSP block is simpler.

### What failed or surprised me

1. **MediaPipe Tasks sends usage logs to Google.** The first run with the CSP flagged a blocked `POST https://odml.pa.googleapis.com/v1/log` in 10 of 52 shots. Reading `vision_bundle.mjs` (tasks-vision 1.3.0):
   - every task creates a logger that batches usage events (task type such as `HandLandmarker`, running mode, latency and counts) as protobuf;
   - it posts them with an API key every 60 s and on `close()`;
   - it has no option to turn it off;
   - it sends no frames or landmarks that I could see.

   Every earlier slice sent these. The error states showed it because they `close()` the tracker straight after loading it; a live session would send after a minute. The CSP now blocks it. On the first failure the logger records an error and stops its timer, so each session shows one console error and makes no further attempts.
2. **`pkill -f <pattern>` killed my own shell** twice, because the shell's command line contained the pattern. I now find processes by port.

### Measured

- **Screenshot suite** against `out/` with the headers on, on the Intel UHD 630: all 26 scenarios pass at 390×844 and 1440×900. The only CSP violation is the MediaPipe log request, which is expected. In the fake-camera live shot, the tracker ran on the GPU delegate at 20 fps with 17.5 ms inference. These are headless fake-camera numbers, not a real device.
- **Bundle:** initial JS 184.9 KiB gzip; scene chunk 291.5 KiB gzip (`scripts/bundle-size.mjs`). The export didn't change them.
- **Deployed size:** `out/` is 24.2 MiB, and almost all of it loads only after "Start camera":

  | File | Raw | gzip -9 | brotli 11 |
  | --- | --- | --- | --- |
  | `vision_wasm_internal.wasm` | 14.24 MiB | 4.05 MiB | 2.84 MiB |
  | `hand_landmarker.task` | 7.46 MiB | 5.55 MiB | 5.12 MiB |
  | `vision_wasm_internal.js` | 0.32 MiB | 0.08 MiB | 0.06 MiB |
  | `demo.json` | 0.30 MiB | 0.09 MiB | 0.06 MiB |

  Starting the camera downloads about 8 MiB with brotli. These are local compression measurements; Vercel's actual transfer sizes need checking after deploy.
- **Needs real-device measurement:** FPS, tracker rate and inference time on a real camera and a phone. `DEMO_CLIP.md` has a numbers take for this.

### What looks off

- **Nothing has been deployed.** The Vercel config is untested on Vercel itself: whether it picks up `vercel.json` headers for a static Next export as expected, whether it compresses `.wasm` and `.task`, and which pnpm it uses. The README lists the checks to run after the first deploy.
- **Users will see one red console error** for the blocked MediaPipe request. It's harmless, but anyone opening DevTools will notice it.
- **The model isn't compressible** (5.1 MiB even with brotli), so the first camera start on a slow phone connection will take a while. The intro's demo hides some of it, but there's no progress indicator for the download.
- **Carried over:** the demo still passes behind the headline, and nothing has been tried with a real hand on the deployed build.

## Slice 6: after the first deploy (Rasengan charge, flame streaks)

The site is live on Vercel and works on a phone, according to my first real-device test. That test raised two things: the Rasengan should charge and explode like the other effects, and Fire and Blue fire sometimes showed "rough stuff" while charging.

### What shipped

- **The Rasengan now uses the same gesture as the rest:** hold a fist to charge, open it to explode.
  - An open palm holds one. A pinch shrinks it to the fingertips. Neither releases it.
  - A fist squeezes it, then swells it to 1.8× its resting size while the spin speeds up and lines spiral in.
  - Opening the hand explodes it: the sphere blows out into a disc, which tears into five spiral blades, plus the shared shockwave, flash and shake.
  - The palm then stays empty for 0.8 s, so the blast isn't covered by a new orb.
- **The flame streaks are gone,** and a flame that is growing or fading keeps its proportions instead of flattening into a wide sliver.
- **Charge lines fade out before the edge of their quad.** Some used to be cut off in a straight line.

### Decisions

- **One charge rule for every effect.** `OrbController` now wraps `FistCharge` instead of having its own open-to-charge, close-to-release logic. The old rule exploded whenever the fingers closed, which is the opposite of what the other three effects teach.
- **Spin is accumulated, not `time × speed`,** so speeding up during a charge doesn't make the swirl jump.

### What failed or surprised me

1. **The streaks were my bug, not the phone's GPU.** In the phone recording they filled a box exactly as wide as a flame's quad.
   - The flame shader divides height by intensity, so in a flame at 2% intensity the top of the quad is 50 flame-heights up. The edge noise was scaled by that height with no limit, so above the tip it overpowered the shape and filled the quad with dashes.
   - It happened whenever a flame was fading in or out: opening, closing or turning the hand.
2. **The screenshots never caught it,** because every fire still was taken with the gesture settled at full strength. Rendering the shader by itself at 2%, 5%, 10%, 25%, 50% and 100% reproduced it on the desktop at once.

### Measured

- **Stray pixels above the flame** (two 200×310 px renders per intensity, one plain and one swirling):

  | Intensity | Before | After |
  | --- | --- | --- |
  | 2% | 18,246 | 0 |
  | 5% | 5,598 | 0 |
  | 10% | 1,297 | 0 |
  | 25% and up | 0 | 0 |

- **Frame rate** (Intel UHD 630, headless, both widths): 59–60 fps in 18 of the 20 charge, release, play and follow shots. The other two read 41 and 49.
- **Tests:** 48 pass; the four orb tests were rewritten for the new gesture. All 26 scenarios pass at both widths.
- **Bundle:** initial JS 184.9 KiB gzip; scene chunk 291.9 KiB gzip (+0.4 KiB).
- **Still needed:** frame rate, tracker rate and inference time from the phone (`?debug`).

### What looks off

- **The new Rasengan has only been seen on the synthetic hands.**
- **At full charge it is about twice the size of the fist,** so it hides the hand completely.
- **It has no sideways-palm pose;** the other three hold their flame or ball on top of the hand.

## Slice 7: a name, a glove and sound

I wasn't sure about "Conjure with your hands", and wanted a graphic on the homepage and sound effects.

### What shipped

- **The name is Fistful.** "Conjure with your hands" could sit on any gesture demo. The signature move here is holding a fistful of something and letting it go, so the name is the instruction.
- **A cartoon glove on the homepage** (`lib/glove/draw.ts`). It is drawn on a 2D canvas from the same 21 landmarks the tracker produces: tapered limbs and a hull for the palm, in flat light, shade and outline. The real effect shaders run on top of it.
  - The homepage has its own 9 s clip (`intro.json`): one big hand holds, clenches, charges and releases, then loops.
  - The glove also appears in the demo and over opened recordings, which used to show effects floating in empty space.
- **The homepage layout gives the hand its own space:** right of the copy on wide screens, above it on phones. This fixes "the demo passes behind the headline", carried over since slice 3c.
- **Sound, synthesised with Web Audio** (`lib/sfx/`). Filtered noise and oscillators follow the same hold, charge and release values as the visuals. There are no audio files.
  - Rasengan: a whirl that spins up. Fire: rumble and embers. Lightning: buzz and sparks, then a crack and thunder. Particles has none.
  - A Sound toggle (A) is in the controls, and the choice is remembered. The homepage is always silent.
- **The charged Rasengan is see-through,** so the fist inside shows. It also swells to 1.7× instead of 1.8×.

### Decisions

- **Draw the graphic from landmarks rather than illustrate it.** It can't drift out of step with the effects, it demonstrates the product, and it costs 30 KB of gzipped clip data instead of a video.
- **A glove, not a hand:** it needs no skin tone, and the cuff gives it a clean end without an arm running off the page.
- **Sound is on by default, but only after Start or the demo is pressed,** and the homepage says there is sound.
- **No flash or shake on the homepage.** The copy and buttons shouldn't jump every nine seconds.
- **With reduced motion the homepage is now a still picture** of the glove holding the effect. It used to be empty. The screenshot suite checks that two frames 0.7 s apart are identical.

### Alternatives rejected

- **A static illustration or a looping video:** heavier, and separate from what the site does.
- **Recorded or stock sound effects:** they would need licences and downloads, and couldn't follow a charge of any length.

### What failed or surprised me

1. **The still homepage moved for two seconds.** Holding a clip at 2 s played it up to 2 s first. The new check caught it.
2. **A ring of dots just off the Rasengan's rim, there since slice 3c.** The shader skipped the sphere outside its radius, and `fwidth` is undefined at the edge of a branch. Removing the skip fixed it.
3. **The compressor didn't stop explosions clipping.** Its attack let the first milliseconds through, with lightning peaking at 1.28. A soft clip after it caps the output below 1.

### Measured

- **Sound level** (offline render, RMS): idle is silent; held −31 to −25 dB; fully charged −21 to −17 dB, both before the soft clip was added; explosion −11 dB, peaking at 0.95 or less, after it.
- **Sound in the built site** (headless): nothing on the homepage, sound in the demo for four effects, silence for Particles and after stopping, suspended when toggled off.
- **Frame rate** (Intel UHD 630, headless): 56–60 fps in 31 of the 32 shots that report it; the other read 50.
- **Screenshots:** all 27 scenarios pass at both widths (one added, `intro-fist`). **Tests:** 56 pass (8 new).
- **Bundle:** initial JS 186.6 KiB gzip (+1.7); scene chunk 294.1 KiB gzip (+2.2).

### What looks off

- **The sound has been measured, not heard,** so the character and balance need an ear.
- **The glove's fist tucks the thumb behind the fingers** rather than across them.
- **On short phones** the glove gets small and may touch the name.
- **The charged flame still covers the fist.** Only the Rasengan is see-through.

## Slice 8: a real design, Chidori, a galaxy, and better explosions

My notes after slice 7: the page looked bland, the controls looked plain, I wasn't sure about the name Fistful, letting go of Particles was underwhelming, lightning should be Naruto's Chidori, the explosions sounded mechanical (the charging sounds were great), and sound should be off by default.

### What shipped

- **The name is Hand Playground,** the repo's own name.
- **The homepage is an anime poster.** A bright flat ground with ink text, manga focus lines, and a dark disc behind the glove. The title is cut out like a sticker.
  - Each effect has its own colours (`lib/effects.ts`). Picking one recolours the page, the glove, the controls and the camera picture's two tones.
- **New controls.** A dock of cel-style icons where the active effect opens to show its name; sound, settings and stop at the top; and a settings panel with the effect's moves, three switches and recording. On phones the panel is a sheet along the bottom.
- **Chidori replaces Lightning.** A white-hot core with fine branching bolts that are re-struck 15 times a second (`lib/vfx/bolts.ts`).
- **Particles is rebuilt around the release.** An open hand spins a two-armed galaxy, a pinch draws it into a comet, and a fist crushes it into a ring racing round the hand. Opening the hand blows it across the whole screen; about a second later it is pulled back in. It has sound now.
- **New explosions,** one per effect (`lib/sfx/blast.ts`). The hold and charge sounds for the first four effects are unchanged.
- **Sound is off until you turn it on,** and the choice is remembered.

### Decisions

- **A dark disc on a bright page.** Glowing effects need something dark to glow against, which is why the old page was all navy. The disc gives them that and frees the rest of the page.
- **One ink on every ground.** All five grounds and their line colours are light enough for the same ink text. A test checks each pair against WCAG AA (4.5:1).
- **Bolts are geometry, not a shader.** Branches need to fork at real points and run off the screen. A full-screen shader would have to measure every pixel against every segment.
- **Streaks are quads stretched along each particle's velocity.** Slow ones are dots and fast ones are lines, so the same 65,536 particles can be both a galaxy and an explosion.
- **Explosions are made of noise only.** The old ones led with a sine falling in pitch, which is how a drum machine makes a kick. The new ones use low-passed noise for weight, loudness that flutters, highs that die first, overdrive and an echo.

### Alternatives rejected

- **Recorded explosions.** I found few I could be sure were free to use, and the synthesised ones can be matched to each effect.
- **A light page without the disc.** Lightning and particles are added light, so they disappear on a light ground.
- **Keeping all the controls as a text row.** It was ten items long, and most are set once.

### What failed or surprised me

1. **The title font brought 36 KiB of gzipped CSS.** Dela Gothic One is Japanese, and Google's version has a rule for each slice of its characters. Hosting only its Latin file (13 KB) took the CSS to 3.4 KiB.
2. **Focus lines struck out the text.** Near-horizontal lines behind small type read as strikethrough. They now fade out behind the copy.
3. **The first particle blast was plain white.** Thousands of overlapping pastel streaks add up to white, so streaks in flight now use stronger colours.
4. **The first Chidori ran as low as 43 fps.** Smaller glows round each bolt brought it to 50 or more.
5. **An explosion takes 80–200 ms to render,** enough to freeze the picture, so a worker does it.

### Measured

- **Frame rate** (Intel UHD 630, headless, tier high unless a scenario fixes it): 51 of the 56 readings are 59 or 60 fps; the other five are 50, 52, 54, 55 and 55.
- **Sound level** (offline render, RMS): held −31 to −21 dB, charged −19 to −14 dB, explosion −10 to −9 dB, highest peak 0.89.
- **Sound in the built site** (headless): no audio at all until Sound is on, then sound in all five effects and silence on the homepage. The longest frame while turning it on was 67 ms.
- **Bundle:** initial JS 190.3 KiB gzip (+3.7); scene chunk 295.0 KiB gzip (+0.9); CSS 3.4 KiB gzip.
- **Screenshots:** all 28 scenarios pass at both widths (one added, `settings`). **Tests:** 77 pass (21 new).

### What looks off

- **The explosions have been measured, not heard.**
- **None of this has been seen over a real camera picture.** The new two-tone colours were only checked on the browser's test pattern.
- **The particle galaxy looks paler on the homepage,** where its arms leave the dark disc for the violet page.
- **The Chidori's core hides the fist at full charge,** as in the show.
- **A particle pinch is hard to see on the white glove.** It should stand out more on a real hand.

## Slice 9: stars back on the fingers, and a dark homepage

My notes after slice 8: the fonts and interface are very good now, but there were too many particles, they no longer stayed on my fingers, and I wasn't sure about the very colourful homepage.

### What shipped

- **Particles cling to the fingertips again.** Each star belongs to one finger: most sit in a small bright cluster, the rest circle it on a tilted orbit. A pinch brings all five clusters together. The ring round a fist and the full-screen release are kept, and afterwards the stars fly back to the fingers.
- **A quarter as many:** 16,384 at most, down from 65,536 (medium 9,216, low 4,096).
- **The homepage is dark.** It uses each effect's stage colour, the same as while playing. The bright colour is now only an accent: the title's outline, the main button, the active effect and the glove's cuff.

### Decisions

- **Most stars move at their finger's own speed.** A spring alone always trails a moving target. The finger's speed is now part of the force, so there is nothing to catch up with. One star in five is left loose, to leave a trail.
- **Keep the colour worlds, turn them down.** Picking an effect still changes the whole page, but between dark colours.

### Alternatives rejected

- **The galaxy round the palm from slice 8.** It looked good in stills, but it hung near the hand rather than being held by it, and playing with your fingers did nothing.
- **One neutral dark page for all effects.** It would lose the link between an effect and its colour.

### What failed or surprised me

- **The screenshot suite passed with the particles invisible.** A dropped line stopped a shader compiling. The page reported it as a console error, which the suite printed but didn't count. Any shader error now fails the run; I checked that against the broken build.

### Measured

- **Frame rate** (Intel UHD 630, headless): 52 of the 56 readings are 59 or 60 fps; the others are 58, 57, 50 and 50.
- **Screenshots:** all 28 scenarios pass at both widths. **Tests:** 78 pass (one new, for fingertip speed).
- **Bundle:** initial JS 190.3 KiB gzip (no change); scene chunk 295.4 KiB gzip (+0.4).

### What looks off

- **How well the stars stick to fast, real fingers is untested.** The demo hands move smoothly; a camera adds its own delay, which this can't remove.
- **The fingertip clusters are nearly white on the white glove.** They should show more colour on a real hand.

## After slice 9: served from the lab

The playground now lives at lab.mitolu.dev/hand-playground, next to the other experiments.

- **Decision:** it keeps its own repo and Vercel project, and the lab forwards the path to it. Next.js's `basePath` covers the app's own files; the model, the MediaPipe runtime and the two replays add the prefix themselves (`lib/base.ts`). The build moves the export into `out/hand-playground/`, so files sit where their URLs say.
- **Rejected:** its own subdomain. It needed no code changes, but one address for the whole lab is easier to share.
- **Cost:** browsers grant the camera per site, so allowing it here allows it for all of lab.mitolu.dev.
- **What looks off:** the `record` screenshot scenario fails at 390px, because the download never starts. It failed the same way before this change.

## Slice 10: the first load on a slow connection

On a poor connection, the live site took 36–52 seconds from "Start camera" to the camera view. All that time it said "Waiting for the camera…", when it was really downloading. Worse, a press on "Start camera" before the page's own code had arrived did nothing.

### What shipped

- **"Loading hand tracking…" with real progress.** It replaces "Waiting for the camera…" as soon as the camera is on.
- **An early press counts.** A one-line script in the HTML remembers it, the page says it is still loading, and the camera starts once the code is there.
- **Cancel works at once.** Before, it left the download running and the camera on until the download finished. Allowing the camera after cancelling now turns it straight off again.

### Decisions

- **The app downloads the runtime and model itself,** both at once, and hands them to MediaPipe. MediaPipe fetches them one after the other, with no progress and no way to stop.
- **Progress counts bytes after decompression.** Compressed responses don't say how long they are, so the total comes from the files' sizes at build time.
- **The CSP's `connect-src` gained `blob:`.** MediaPipe only accepts a URL for its runtime, so it gets one that points at memory. It can't reach the network.

### Alternatives rejected

- **Downloading the files on page load.** It would hide the wait, but cost about 10 MB to everyone who only looks.
- **Filling the browser's cache, then letting MediaPipe fetch as before.** Where the cache is small or off, that downloads everything twice.

### Measured

- **Repeat visits start a little slower:** mostly 0.6–1.1 s to the camera view, from 0.4–0.6 s, with one run at 3.4 s (six visits each, headless, local server). The browser can't reuse its compiled copy of a runtime that comes from memory.
- **Tests:** 81 pass (three new, for the download). Two screenshot scenarios added, `loading-tracker` and `early-click`.

### What failed or surprised me

- **The `record` failure noted above had nothing to do with 390px.** The tracker warms up for about two seconds after the first start, so the test's 2.2 s recording held 0.1 to 0.6 s of data, or none at all, at either width. The narrow run just always came first. The test now records for 5 s.

### What looks off

- **Not yet tried on a real phone on a slow network.**
- **A recording stopped in those first two seconds can come out empty.** The page then says "Nothing was recorded."

## Slice 11: the camera is there at once, and it can face away

Feedback before launch: the camera takes long to be ready, and there is no back camera for people who don't want to show themselves.

### Why it was slow

- **"Start camera" began a 9.9 MB download** (compressed: 4.1 MB runtime, 5.9 MB model). From the live site, on my connection, those took 5 s and 22 s when fetched one after the other.
- **The camera was on long before it was shown.** The page kept its picture back until hand tracking had loaded too.

### What shipped

- **Hand tracking downloads ahead.** Once the page has loaded and the browser is idle, it fetches the runtime and model. Not with data saver on, on a 2G connection, or without a camera.
- **The picture shows as soon as the camera is on,** with a "Loading hand tracking" bar over it until hands can be followed.
- **A switch-camera button** (C), where there is more than one. On a phone it goes between front and back; with several webcams it goes round them. The back camera isn't mirrored, and the choice is remembered.
- **The camera picture can be switched off** (V, or in the settings). Gloves follow your hands on an empty stage. This works on laptops, which have no back camera.

### Decisions

- **Downloading ahead reverses a decision from slice 10,** which rejected it for costing 10 MB to people who only look. The wait turned out to be the first thing people mentioned.
- **The picture first, then the tracker's setup.** Setting it up blocks the page for up to a second or so. If the browser is asking for permission, it happens behind the question instead.
- **Phones switch by direction, not by device,** because they list each lens on the back as its own camera.
- **The hidden picture is covered, not removed,** since a browser may stop delivering frames of a video it doesn't draw.

### Alternatives rejected

- **Tracking in a worker.** It would remove the freeze and free the main thread, but it's a large change to make untested on iPhones days before launch. It is the next thing to try.
- **Keeping the tracker alive between sessions.** Restarting would be quicker, but a phone can drop its graphics context in the background, and only a reload would fix it.

### Measured

`scripts/startup-time.mjs`: Intel UHD 630, headless Chromium, fake camera, network limited to 20 Mbps, click 4–5 s after the page loaded, two runs each.

| From the click to | Before | After |
| --- | --- | --- |
| the camera picture | 4.6 and 5.6 s | 0.16 and 0.16 s |
| hands being tracked | 9.2 and 6.4 s | 1.7 and 1.1 s |

- **Clicking the moment the page loads** (one run, before the last change to the order): picture 0.18 s, tracking 6.5 s. The download is still there; it just doesn't hide the camera.

### What failed or surprised me

- **Downloading ahead alone wasn't enough.** With the files already there, setting up the tracker began at once and froze the page for 2 to 3 s *before* the picture appeared. Putting the picture first fixed it.

### What looks off

- **Switching has only run on two fake cameras in Chromium,** not on a phone.
- **The first hand may still cause a short freeze,** while the tracker's second model compiles.

## Slice 12: a wand

I asked for a two-finger interaction or something from Harry Potter. They are the same thing: two raised fingers are how you would hold a wand.

### What shipped

- **Spells, a sixth effect.** Point two fingers (one works too) and a wand appears along them, lit at the tip and leaving a line of light.
  - **A flick** fires a red bolt.
  - **A circle** drawn in the air raises a shield for four seconds.
  - **A bolt that meets a shield bounces off it.** With two hands in view, or two people, that makes a duel.
  - **A fist charges and opens,** as in every other effect, into a burst of light.
- **A new gesture, "point",** next to pinch, fist and open.
- **A demo clip of its own,** synthetic like the others. The homepage and the demo change to it when Spells is picked.

### Decisions

- **Few, simple shapes.** A circle is found by its geometry: closed, round enough and turning all the way. That needs no templates or training, and it's hard to do by accident.
- **Every threshold is in hand sizes,** so it works near and far.
- **Pointing is checked before fist.** One straight finger over three curled ones averages out to a fist, so pointing used to start a charge.
- **Red bolt, blue shield, gold light on green.** No other effect uses green.

### Alternatives rejected

- **More spells with more shapes** (a triangle, a spiral). People would have to learn them, and recognisers confuse similar shapes.
- **Saying the spell out loud.** It needs the microphone, which the site blocks on purpose.
- **Pinching with both hands to stretch something.** Many hand-tracking demos already do it.

### What failed or surprised me

- **The tracker is slower than a flick.** It ran at 9–18 detections a second here, so a flick may be two or three samples. The first version measured speed between drawn frames, which is wrong when the hand only moves on some of them. It now measures distance over a time window.
- **MediaPipe doesn't see my cartoon glove as a hand,** so it can't stand in for one in tests. MediaPipe's own test photos can.

### Measured

- **Real tracker, real photos** (MediaPipe's test images as the camera, 30 readings each): one finger and two fingers read as "point" every time, a fist as "fist", two open hands as "open". Moving the pointing photo in a circle raised a shield and jerking it sideways fired a bolt, at 11 detections a second.
- **Synthetic clip:** the shield and both bolts are cast at 60, 30 and 15 detections a second, within 50 ms of each other.
- **Frame rate** (Intel UHD 630, headless): 56–60 fps in all 46 readings, Spells included.
- **Screenshots:** all 39 scenarios pass at both widths (nine added: two for the camera, seven for Spells). **Tests:** 105 pass (24 new).
- **Bundle:** initial JS 192.6 KiB gzip; scene chunk 299.6 KiB gzip.

### Also

- **Shared links now show a picture,** taken from the homepage by `scripts/share-image.mjs`. Before, a post would have shown a bare link.

### What looks off

- **Nobody has cast a spell with a live hand yet.** Photos don't blur, tremble or half-close their fingers. The flick's threshold is the likeliest to need tuning.
- **The wand reaches far above the hand,** so with a hand near the top of the picture its tip is off screen.
- **The new sounds have been checked by numbers, not by ear.**

## Slice 13: the title is the toy, and a coach

I tried it on my laptop and it didn't feel intuitive. And the glove on the homepage, showing you what to expect, felt tacky. I asked how other experiments like this one open.

### What others do

- **Handfield** (hand-controlled particles) opens straight onto the thing itself, already moving with your mouse, with one button: "Use my hands".
- **Fingerspelling** (sign language, by webcam) has one line, one button and a privacy note.
- **Meta's guide to teaching hand gestures** says to teach one or two at a time, by a looping demonstration that stays until the person has done it; to make the first screen something to play with; to use neutral hands rather than "bulky mittens".

Mine did the opposite of all of it: a mitten performed for you, a table listed every move, and once the camera was on there was no help at all.

### What shipped

- **The title is playable.** The name fills the page and the effect follows the mouse among its letters. Press and hold: it charges and the letters strain toward it. Let go: it explodes and they fly, then spring back. In Spells the mouse is the wand's tip, and bolts knock the letters they pass. Left alone, it plays by itself.
- **No glove, no table of moves.** One line says what to press.
- **A coach, on camera.** A small hand shows one move; it stays until you have done it, then the next. Moves you find by yourself are ticked off. If your hand is missing, cut off or too far away, it says so.
- **Switching effects without touching the laptop.** The effects moved to the top of the screen, and resting a fingertip on one for 0.75 s picks it.
- **Drawn hands are plain now,** a dark shape with a bright edge, in the demo and when the camera picture is hidden.
- **"Play without a camera"** on every camera error leads back to the title, which needs none.

### Decisions

- **The mouse is a hand source,** like the camera and the replay: it produces 21 landmarks, open or clenched. So the homepage has no special versions of the effects; charging, bursts and even wand flicks came for free.
- **A quick click counts.** Holding is the gesture, but people click first, so a click is stretched to half a second and gives a small blast.
- **Letters are drawn three times** (shadow, edge, face) in separate layers. Otherwise each letter's thick edge covers its neighbour's face when they move apart.
- **On the homepage a wand bolt shakes the page but doesn't invert it.** With a mouse you flick far more often than with a hand.

### Alternatives rejected

- **A real hand filmed or modelled in 3D** in place of the glove. It would still be someone else doing it.
- **A tutorial screen before the camera view.** It delays the fun; the coach teaches while you play.
- **Swiping to change effect.** It clashes with the wand's flick.

### What failed or surprised me

- **The wand playing by itself fired twice.** Hurrying back to its starting place looked like a flick to the spell code. A test caught it.
- **Pressing Start very early lost the camera.** The mouse's code arrived after the press and took over from it. The screenshot suite's early-click scenario caught it.
- **Fingertip picking can't be at the bottom,** where the effects used to be: with a fingertip down there, the rest of the hand is out of the picture and the tracker loses it.

### Measured

- **Real tracker, MediaPipe's photos of real hands as the camera:** two open hands ticked off the first move, a missing hand was asked for after 5 s, and a pointing fingertip moved onto the row picked the effect under it.
- **Frame rate of the new title** (Intel UHD 630, headless, while charging and exploding): 52–60 fps at 1440 px, 59–60 at 390 px, in 48 readings over four effects.
- **Screenshots:** all 41 scenarios pass at both widths (two added, one replaced). **Tests:** 125 pass (20 more than before).
- **Bundle:** initial JS 200.4 KiB gzip (192.6 before); scene chunk 296.6 KiB gzip.

### What looks off

- **Nobody has learned the moves from the coach with a live hand yet.** The hold and rest times are guesses.
- **"Cut off" rarely gets its own message:** when a photo was half out of the picture the tracker lost the hand altogether, so the coach asks where it is instead.
