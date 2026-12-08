# Hand playground (lab experiment)
Webcam hand-tracking particle playground. Portfolio piece for Creative Frontend roles.

## Stack
Next.js, TypeScript strict, React Three Fiber, Zustand, @mediapipe/tasks-vision.

## Rules
- Tracking code is framework-free in lib/hands/ (tracker, smoothing, gestures).
  Rendering reads the latest smoothed state each frame.
- All video stays in the browser. Never upload frames.
- Replay mode (recorded landmarks as JSON) works with no camera.
- Permission denied, no camera and reduced motion are designed states, not afterthoughts.
- Never invent metrics. Real numbers go in docs/CASE_STUDY.md.

## Case study log
After each slice, append to docs/CASE_STUDY.md: decisions made, alternatives
rejected, measured numbers (FPS, bundle size), and what failed or surprised me.