"use client";

import { useUI } from "@/lib/store";

function handLabel(n: number): string {
  if (n === 0) return "No hands in view";
  return n === 1 ? "Tracking 1 hand" : `Tracking ${n} hands`;
}

export function Controls({ onStop }: { onStop: () => void }) {
  const handCount = useUI((s) => s.handCount);
  const showSkeleton = useUI((s) => s.showSkeleton);
  const toggleSkeleton = useUI((s) => s.toggleSkeleton);

  return (
    <nav className="controls" aria-label="Playground controls">
      <p className="controls-status" aria-live="polite">
        <span className="dot" data-active={handCount > 0} aria-hidden="true" />
        {handLabel(handCount)}
      </p>
      <button type="button" className="button-text" aria-pressed={showSkeleton} onClick={toggleSkeleton}>
        Skeleton <kbd>S</kbd>
      </button>
      <button type="button" className="button-text" onClick={onStop}>
        Stop camera
      </button>
    </nav>
  );
}
