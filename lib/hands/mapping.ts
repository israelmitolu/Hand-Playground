export interface CoverTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  srcW: number;
  srcH: number;
  /** Flip x, so the view reads like a mirror. The video gets the same flip in CSS. */
  mirrored?: boolean;
}

/**
 * The transform CSS `object-fit: cover` applies to a srcW×srcH video inside a
 * boxW×boxH box. Overlays use it so drawn landmarks sit on the cropped video.
 */
export function coverTransform(srcW: number, srcH: number, boxW: number, boxH: number): CoverTransform {
  if (srcW <= 0 || srcH <= 0) return { scale: 1, offsetX: 0, offsetY: 0, srcW: 1, srcH: 1 };
  const scale = Math.max(boxW / srcW, boxH / srcH);
  return {
    scale,
    offsetX: (boxW - srcW * scale) / 2,
    offsetY: (boxH - srcH * scale) / 2,
    srcW,
    srcH,
  };
}

/** Least share of the frame, per axis, that stays on screen. */
export const MIN_VISIBLE = 0.7;

/**
 * Like object-fit: cover, but never crops more than 30% of either axis. On a
 * portrait screen, plain cover keeps only the middle ~quarter of a landscape
 * frame and hands near its edges vanish; plain contain shrinks them to a thin
 * band. This crops a little and letterboxes the rest. The video element is
 * sized from the same transform, so landmarks and pixels always agree.
 */
export function fitTransform(srcW: number, srcH: number, boxW: number, boxH: number, mirrored = false): CoverTransform {
  if (srcW <= 0 || srcH <= 0) return { scale: 1, offsetX: 0, offsetY: 0, srcW: 1, srcH: 1, mirrored };
  const cover = Math.max(boxW / srcW, boxH / srcH);
  const scale = Math.min(cover, boxW / (MIN_VISIBLE * srcW), boxH / (MIN_VISIBLE * srcH));
  return { scale, offsetX: (boxW - srcW * scale) / 2, offsetY: (boxH - srcH * scale) / 2, srcW, srcH, mirrored };
}

/** Room for the homepage's copy and hand side by side (matches the media query in globals.css). */
const isWide = (w: number, h: number) => w >= 960 || w >= h * 1.4;
/** Height of the homepage copy on narrow screens, px. */
const COPY_HEIGHT = 480;

/**
 * The transform for everything drawn from landmarks. On the homepage
 * (`backdrop`) the hand keeps to its own part of the page, clear of the copy:
 * the right side on wide screens, above it on narrow ones.
 */
export function stageFit(srcW: number, srcH: number, boxW: number, boxH: number, mirrored = false, backdrop = false): CoverTransform {
  if (!backdrop) return fitTransform(srcW, srcH, boxW, boxH, mirrored);
  const wide = isWide(boxW, boxH);
  const left = wide ? boxW * 0.46 : 0;
  const t = fitTransform(srcW, srcH, boxW - left, wide ? boxH : Math.max(boxH * 0.3, boxH - COPY_HEIGHT), mirrored);
  return { ...t, offsetX: t.offsetX + left };
}

/**
 * Normalized landmark → box pixels under a cover transform. The video is
 * centred in the box, so mirroring x about the frame's centre matches a CSS
 * scaleX(-1) on the video.
 */
export function toBox(nx: number, ny: number, t: CoverTransform): { x: number; y: number } {
  const x = t.mirrored ? 1 - nx : nx;
  return {
    x: x * t.srcW * t.scale + t.offsetX,
    y: ny * t.srcH * t.scale + t.offsetY,
  };
}
