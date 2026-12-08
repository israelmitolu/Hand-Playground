export interface CoverTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  srcW: number;
  srcH: number;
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

/** Normalized landmark → box pixels under a cover transform. */
export function toBox(nx: number, ny: number, t: CoverTransform): { x: number; y: number } {
  return {
    x: nx * t.srcW * t.scale + t.offsetX,
    y: ny * t.srcH * t.scale + t.offsetY,
  };
}
