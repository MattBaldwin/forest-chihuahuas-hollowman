/**
 * Stars for a loading still (#353, #388), drawn by the grade rather than the renderer: the still
 * is rendered without its sky's stars (`?nostars`), and these are placed only where the sky is
 * clear all round them.
 *
 * The grade used to find the renderer's stars and draw them again smaller, leaving alone any dot
 * it was unsure of. But the dots it was unsure of were exactly the bad ones (cut by the top edge,
 * between a tower's braces, against a branch), and left alone they stayed, at full size. Placing
 * every star itself, the grade can keep each one clear of all of that.
 *
 * No imports: the grade runs it in the browser from its source, with `STAR_CLEARANCE` and
 * `SKY_EVEN` set beside it.
 */
export interface PlacedStar {
  x: number;
  y: number;
  /** Radius of its glow (px). */
  r: number;
  /** Its brightness at the middle, 0 to 1. */
  alpha: number;
}

export interface StarField {
  /** Glow radius, times the usual (about 1.3 to 3.5 px). */
  size: number;
  /** One candidate place in each square of this side (px). */
  cell: number;
  /** The share of candidates that become stars, where the sky lets them. */
  density: number;
  /** No star inside these boxes: fractions of the picture, [x0, y0, x1, y1]. */
  out: readonly (readonly [number, number, number, number])[];
  /**
   * The darkest the sky is in this picture (red + green + blue): dark leaves, where they are even
   * enough to pass for sky, are darker still.
   */
  skyFloor?: number;
}

/** Clear of anything this far beyond its glow (px): a branch, a brace, a cloud's edge, the frame. */
export const STAR_CLEARANCE = 4;
/** The most any colour may change across a star's place and still be clear sky (levels of 255). */
export const SKY_EVEN = 7;

export function placeStars(
  px: ArrayLike<number>,
  width: number,
  height: number,
  { size, cell, density, out, skyFloor = 0 }: StarField,
): PlacedStar[] {
  const at = (x: number, y: number) => {
    const i = (Math.round(y) * width + Math.round(x)) * 4;
    return [px[i]!, px[i + 1]!, px[i + 2]!] as const;
  };
  // Clear night sky: blue over red, not pale, so no cloud lit by the moon, no trunk, no leaf.
  const sky = ([r, g, b]: readonly [number, number, number]) =>
    b > r + 8 && b >= g - 4 && r + g + b < 360 && r + g + b >= skyFloor;
  const hash = (x: number, y: number, k: number) =>
    Math.abs(Math.sin(x * (12.9898 + k) + y * (78.233 - k)) * 43758.5453) % 1;
  const stars: PlacedStar[] = [];
  for (let cy = 0; cy < height; cy += cell)
    for (let cx = 0; cx < width; cx += cell) {
      if (hash(cx, cy, 0) >= density) continue;
      const x = cx + hash(cx, cy, 1) * cell;
      const y = cy + hash(cx, cy, 2) * cell;
      // Most small, a few larger: sizes from the square of a hash.
      const h = hash(cx, cy, 3);
      const r = size * (1.3 + h * h * 2.2);
      const clear = r + STAR_CLEARANCE;
      if (Math.min(x, y, width - 1 - x, height - 1 - y) < clear + 1) continue;
      if (
        out.some(
          ([x0, y0, x1, y1]) =>
            x > x0 * width && x < x1 * width && y > y0 * height && y < y1 * height,
        )
      )
        continue;
      // Every sample of the disc it covers, and of a ring round it, is clear sky, and that sky
      // is even: night sky changes by a level or two across a star, while dark leaves, which
      // can be as blue, change by tens (no crown, no cloud's edge, no glow of a lamp).
      const samples: (readonly [number, number, number])[] = [at(x, y)];
      for (const k of [0.33, 0.66, 1])
        for (let a = 0; a < 24; a++) {
          const t = (a / 24) * 2 * Math.PI;
          samples.push(at(x + Math.cos(t) * clear * k, y + Math.sin(t) * clear * k));
        }
      if (!samples.every(sky)) continue;
      const spread = [0, 1, 2].map(
        (c) => Math.max(...samples.map((s) => s[c]!)) - Math.min(...samples.map((s) => s[c]!)),
      );
      if (Math.max(...spread) > SKY_EVEN) continue;
      stars.push({ x, y, r, alpha: 0.3 + hash(cx, cy, 4) * 0.6 });
    }
  return stars;
}
