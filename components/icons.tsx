import { INK } from "@/lib/effects";
import type { Effect } from "@/lib/store";

const svg = { viewBox: "0 0 48 48", "aria-hidden": true, focusable: false } as const;
const outline = { stroke: INK, strokeWidth: 3, strokeLinejoin: "round", strokeLinecap: "round" } as const;

const FLAME = "M25 3c2 8 13 13 13 25a14 14 0 0 1-28 1c0-6 3-9 5-13 1 3 2 5 4 6 2-6 1-13 6-19Z";
const FLAME_CORE = "M25 22c1 5 6 7 6 13a7 7 0 0 1-14 0c0-3 2-5 3-7 1 2 2 2 3 3 1-3 0-6 2-9Z";

function Flame({ outer, inner }: { outer: string; inner: string }) {
  return (
    <svg {...svg}>
      <path d={FLAME} fill={outer} {...outline} />
      <path d={FLAME_CORE} fill={inner} />
    </svg>
  );
}

/** Each effect drawn the way the stage draws it: flat colour, hard edge, ink line. */
export function EffectIcon({ effect }: { effect: Effect }) {
  switch (effect) {
    case "rasengan":
      return (
        <svg {...svg}>
          <circle cx="24" cy="24" r="19" fill="#3aa0ff" {...outline} />
          <g fill="none" stroke="#fff" strokeLinecap="round">
            <path d="M24 10a14 14 0 0 1 14 14" strokeWidth="3.5" />
            <path d="M24 38a14 14 0 0 1-14-14" strokeWidth="3.5" />
            <path d="M15 20a10 10 0 0 1 9-5M33 28a10 10 0 0 1-9 5" strokeWidth="3" />
          </g>
          <circle cx="24" cy="24" r="5.5" fill="#fff" />
        </svg>
      );
    case "fire":
      return <Flame outer="#ff5a1f" inner="#ffe04a" />;
    case "bluefire":
      return <Flame outer="#2f7bff" inner="#b8f4ff" />;
    case "chidori":
      return (
        <svg {...svg}>
          <path d="M28 3 10 27h11l-5 18 22-27H26l8-15Z" fill="#e9fbff" {...outline} />
          <path d="m32 5-7 14h10L21 36l3.500-12" fill="#63c4ff" opacity="0.9" />
        </svg>
      );
    case "light":
      return (
        <svg {...svg}>
          <path d="M24 2c2 13 7 18 20 22-13 4-18 9-20 22-2-13-7-18-20-22C17 20 22 15 24 2Z" fill="#ff6fb5" {...outline} />
          <path d="M24 14c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z" fill="#fff3d0" />
        </svg>
      );
    case "spells":
      return (
        <svg {...svg}>
          <path d="M6 38 25 19l4 4L10 42a2.800 2.800 0 0 1-4-4Z" fill="#a9653a" {...outline} />
          <path d="M33 2c1.500 8.500 4.500 11.500 13 13-8.500 1.500-11.500 4.500-13 13-1.500-8.500-4.500-11.500-13-13 8.500-1.500 11.500-4.500 13-13Z" fill="#ffe27a" {...outline} />
        </svg>
      );
  }
}

const line = { fill: "none", stroke: "currentColor", strokeWidth: 2.25, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500Z" fill="currentColor" stroke="currentColor" strokeWidth="1.500" strokeLinejoin="round" />
      {on ? <path d="M15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" {...line} /> : <path d="m16 9.500 5 5m0-5-5 5" {...line} />}
    </svg>
  );
}

export function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 8h7m6 0h3M4 16h3m6 0h7" {...line} />
      <circle cx="14" cy="8" r="2.750" {...line} />
      <circle cx="10" cy="16" r="2.750" {...line} />
    </svg>
  );
}

export function SwitchCameraIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4.500 11a7.500 7.500 0 0 1 13.500-3.500M19.500 13a7.500 7.500 0 0 1-13.500 3.500" {...line} />
      <path d="M18.500 3.500v4.250h-4.250M5.500 20.500v-4.250h4.250" {...line} />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
    </svg>
  );
}

export function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="6" y="6" width="12" height="12" rx="2.500" fill="currentColor" />
    </svg>
  );
}
