import { describe, expect, it } from 'vitest';
import { findStars } from '../scripts/loading-picture-stars';

/** A 120 × 60 night sky, with a trunk from x = 92 to the right edge. */
function sky(): Uint8ClampedArray {
  const [w, h] = [120, 60];
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const colour = x >= 92 ? [42, 32, 26] : [16, 32, 56 + Math.round(y / 6)];
      px.set([...colour, 255], i);
    }
  }
  return px;
}

function dot(px: Uint8ClampedArray, cx: number, cy: number, colour: number[]): void {
  for (let y = cy - 5; y <= cy + 5; y++) {
    for (let x = cx - 5; x <= cx + 5; x++) {
      if (Math.hypot(x - cx, y - cy) <= 4.5) px.set([...colour, 255], (y * 120 + x) * 4);
    }
  }
}

describe('findStars (#353)', () => {
  it('takes a pale dot in clear sky for a star, and leaves lamps and dots on edges alone', () => {
    const px = sky();
    dot(px, 20, 30, [226, 232, 240]); // a star
    dot(px, 50, 30, [255, 214, 150]); // a lamp: warm
    dot(px, 72, 30, [240, 236, 226]); // a lit window: pale but warmer than blue
    dot(px, 90, 30, [214, 220, 228]); // pale, but at the trunk's edge
    const stars = findStars(px, 120, 60);
    expect(stars).toHaveLength(1);
    expect(stars[0]!.x).toBeCloseTo(20, 0);
    expect(stars[0]!.y).toBeCloseTo(30, 0);
    // Painted over with the sky round it, not a mix of anything else.
    expect(stars[0]!.sky[2]).toBeGreaterThan(stars[0]!.sky[0] + 30);
  });

  it('leaves a pale patch bigger than a star alone', () => {
    const px = sky();
    for (let y = 20; y < 40; y++)
      for (let x = 20; x < 40; x++) px.set([220, 226, 236, 255], (y * 120 + x) * 4);
    expect(findStars(px, 120, 60)).toEqual([]);
  });
});
