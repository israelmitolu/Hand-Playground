# Hand Playground

Anime-style effects (Rasengan, fire, Chidori) and a wand that follow your hands, using
your webcam. Hand tracking runs in the browser with MediaPipe; no video leaves
the tab. The Content Security Policy only allows requests to this site, which
also blocks the usage stats MediaPipe tries to send to Google.

## Run

```sh
pnpm install        # also copies the MediaPipe WASM into public/mediapipe
pnpm dev            # http://localhost:3000/hand-playground
```

Effects: Rasengan, Fire, Blue fire, Chidori, Particles and Spells (keys 1–6). The first
four are cel-shaded; Particles is up to 16,384 stars, simulated on the GPU, that cling to your fingertips.
In all of them, hold a fist to charge and open it to let go. In Fire, Blue fire
and Chidori, turn your palm sideways to hold the flame (or ball of lightning) on
it. In Spells, point two fingers to hold a wand: flick it to fire a bolt, draw a
circle to raise a shield, which turns bolts away. S toggles the hand skeleton, M the mirrored view, A the sound (off until you
turn it on). With the camera on, C switches to another camera (the back one on a
phone) and V hides the picture and draws your hands instead. Quality
(particle count, resolution, bloom) adapts to measured frame time; reduced
motion drops the impact flash and shake and calms everything else.

URL flags: `?debug` shows the perf and gesture readout. `?replay` plays the
synthetic demo without a camera. `&at=3200` starts the demo 3.2 s in.
`&effect=rasengan|fire|bluefire|chidori|light|spells` picks an effect, `&tier=low|medium|high` fixes the quality tier,
`&mirror=0` starts unmirrored.

On the homepage the mouse (or a finger) is the hand: press and hold to charge, let
go to blast the title apart; with Spells, flick and draw circles. On camera a coach
shows one move at a time until you have done it, and on a laptop you can switch
effects from where you stand by resting a fingertip on one.

## Checks

```sh
pnpm lint           # eslint + tsc --noEmit
pnpm test           # vitest (add --silent=false to see [measured] lines)
pnpm build            # static export into out/
pnpm preview          # serves out/ with vercel.json's headers on :4173
pnpm shots --slice N   # screenshots at 390px and 1440px into docs/screenshots/slice-N
                       # [--only a,b] [--effect chidori] [--view 390] [--software for SwiftShader]
                       # [--fast] runs everything at once: looks only, no frame rates
node scripts/startup-time.mjs  # click to picture, click to tracking [--mbps 20] [--wait 5000]
node scripts/bundle-size.mjs   # initial vs lazy JS, after a build
```

## Deploy (Vercel)

The site is a static export (`output: "export"`); there is no server code.
It lives at **lab.mitolu.dev/hand-playground**: this repo has its own Vercel
project, and the lab (mitolu-labs, `vercel.json`) forwards that path to it. So
everything sits under `/hand-playground` (`BASE_PATH` in `lib/base.ts`), and the
project's own `/` redirects there.

1. Push to GitHub and import the repo in Vercel. `vercel.json` sets the build
   up as plain static files from `out/`; no environment variables are needed. `pnpm install` runs the postinstall
   that copies the MediaPipe WASM into `public/`.
2. `vercel.json` sets the headers, because a static export ignores
   `next.config` headers:
   - `Permissions-Policy: camera=(self)`, everything else off;
   - a CSP with `connect-src 'self' blob:` and, for MediaPipe, `'wasm-unsafe-eval'`.
     `blob:` is for its runtime, which we download and hand over from memory; it
     can't reach the network;
   - a one-week cache on the model and WASM, a one-year immutable cache on
     `/hand-playground/_next/static`.
3. After the first deploy, check:
   - `curl -sI https://lab.mitolu.dev/hand-playground` shows the CSP and Permissions-Policy;
   - `curl -sI https://lab.mitolu.dev/hand-playground/mediapipe/wasm/vision_wasm_internal.wasm`
     shows `application/wasm` and a compressed `content-encoding`;
   - the camera starts on a phone (HTTPS is required; Vercel provides it);
   - the console's only CSP error is the blocked `odml.pa.googleapis.com` request.

`docs/DEMO_CLIP.md` is the checklist for recording the portfolio clip.

## Layout

- `lib/hands/`: framework-free tracking (camera, tracker, smoothing, gestures,
  pipeline, sources for camera, replay and the homepage's mouse, a toy hand model and
  how to draw it, recording format, landmark store, mapping)
- `lib/perf/`: rate meters, quality tiers
- `lib/effects.ts`: each effect's name, colours and moves; the whole page is coloured from it
- `lib/sfx/`: synthesised sound effects (Web Audio, no audio files); explosions are rendered in a worker
- `lib/vfx/`: charge-and-release logic, lightning geometry, wand and spells, the title's letters
- `lib/coach.ts`, `lib/dwell.ts`: teaching the moves, picking with a resting fingertip
- `lib/store.ts`: Zustand, UI state only; per-frame hand data never goes through React
- `components/`: React UI; `components/scene/` is what three.js draws
- `app/fonts/`: the title font, Dela Gothic One (SIL Open Font License, included)
- `docs/CASE_STUDY.md`: decisions, measurements and what went wrong, per slice

## Replays

`public/replays/demo.json` (two hands) and `spells.json` (one hand with a wand) are **synthetic**, generated by
`pnpm replay:synthetic` (`scripts/make-replay.mjs`). Recordings made with
"Record hand data" have the same format, with `"source": "recorded"`.
