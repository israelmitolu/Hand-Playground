# Hand playground

Move particles of light with your hands, using your webcam. Hand tracking
runs in the browser with MediaPipe; no video leaves the tab.

## Run

```sh
pnpm install        # also copies the MediaPipe WASM into public/mediapipe
pnpm dev            # http://localhost:3000  (add ?debug for the perf readout)
```

## Checks

```sh
pnpm lint           # eslint + tsc --noEmit
pnpm build
pnpm shots --slice N   # screenshots at 390px and 1440px into docs/screenshots/slice-N
node scripts/bundle-size.mjs   # initial vs lazy JS, after a build
```

## Layout

- `lib/hands/`: framework-free tracking (camera, tracker, landmark store, mapping)
- `lib/perf/`: rate meters
- `lib/store.ts`: Zustand, UI state only; per-frame hand data never goes through React
- `components/`: React UI
- `docs/CASE_STUDY.md`: decisions, measurements and what went wrong, per slice
