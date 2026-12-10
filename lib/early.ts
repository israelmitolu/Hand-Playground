/**
 * On a slow connection the buttons show well before the code behind them is
 * there. This script sits in the HTML itself and remembers a press (on any
 * [data-early] button) on <html>, where the styles can answer it; Stage acts on
 * it as soon as it runs.
 */
export const EARLY_SCRIPT = `window.__early=function(e){var b=e.target.closest("button[data-early]");if(b)document.documentElement.dataset.early=b.dataset.early};addEventListener("click",window.__early,true)`;

/** The button pressed before the page was ready, if any. Stops listening: from here on React handles clicks. */
export function takeEarlyClick(): string | undefined {
  const w = window as Window & { __early?: (e: MouseEvent) => void };
  if (w.__early) window.removeEventListener("click", w.__early, true);
  const { dataset } = document.documentElement;
  const pressed = dataset.early;
  delete dataset.early;
  return pressed;
}
