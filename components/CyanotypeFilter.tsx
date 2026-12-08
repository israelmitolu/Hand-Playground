/**
 * Duotone that maps video luminance onto cyanotype tones: shadows to Prussian
 * ink, highlights to a pale rinse blue. The curve holds the lower half near ink
 * so the feed reads as a dark ground and drawn light has contrast. Paper white is reserved for drawn light
 * (skeleton, particles) so it always reads on top of the feed.
 */
export function CyanotypeFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <filter id="cyanotype" colorInterpolationFilters="sRGB">
        <feColorMatrix
          type="matrix"
          values="0.2126 0.7152 0.0722 0 0
                  0.2126 0.7152 0.0722 0 0
                  0.2126 0.7152 0.0722 0 0
                  0      0      0      1 0"
        />
        <feComponentTransfer>
          <feFuncR type="table" tableValues="0.059 0.078 0.180 0.557" />
          <feFuncG type="table" tableValues="0.176 0.220 0.370 0.757" />
          <feFuncB type="table" tableValues="0.290 0.350 0.520 0.871" />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}
