/**
 * The page's one AudioContext. Browsers only let sound start from a click or a
 * key press, so it is created there (see Stage) and everything else asks for it.
 */
let ctx: AudioContext | null = null;

export const audioContext = () => ctx;

/** Call from a click or keydown handler. */
export function startAudio(): void {
  if (typeof AudioContext === "undefined") return;
  ctx ??= new AudioContext();
  if (ctx.state !== "running") void ctx.resume().catch(() => {});
}

/** Sound off, or the tab hidden: stops the audio clock, so nothing drones on. */
export function pauseAudio(): void {
  if (ctx?.state === "running") void ctx.suspend().catch(() => {});
}
