import { describe, expect, it } from 'vitest';
import { bandWidening, MAX_WIDEN, MIN_BAND_PX } from '../src/scenes/gathering/target-marker';

/**
 * #397 follow-up 5: the camp fire's ring far off broke into dashes. Its near and far sides, seen
 * edge-on from low down, drew under a pixel across; its left and right sides stayed whole. Each
 * part of the band is widened so it shows at least MIN_BAND_PX across, and only the parts seen
 * edge-on.
 */
const BAND = 0.12;
// A landscape phone: 390 CSS px tall, a 60° vertical field of view.
const FOCAL = 195 / Math.tan(Math.PI / 6);
const eye = { x: 0, y: 2.4, z: 0 };

/** The band's size across on screen (px) at a point `d` m straight ahead, widened by `k`. */
function shownAcross(d: number, k: number, radial: { x: number; z: number }): number {
  const h = eye.y;
  const along = Math.abs(radial.x);
  const across = Math.abs(radial.z);
  return k * BAND * FOCAL * Math.hypot((along * h) / (d * d + h * h), across / Math.hypot(d, h));
}

describe('the ring band stays whole far off (#397 follow-up 5)', () => {
  it('the near side 10 m off was under a pixel; widened, it shows MIN_BAND_PX', () => {
    const near = { x: -1, z: 0 }; // the band runs along the line of sight
    expect(shownAcross(10, 1, near)).toBeLessThan(1);
    const k = bandWidening({ x: 10, y: 0, z: 0 }, near, eye, FOCAL, BAND);
    expect(k).toBeGreaterThan(1);
    expect(shownAcross(10, k, near)).toBeCloseTo(MIN_BAND_PX, 5);
  });

  it('14 m off (the fire in the owner frame) it is widened to the cap, near MIN_BAND_PX', () => {
    const near = { x: -1, z: 0 };
    const k = bandWidening({ x: 14, y: 0, z: 0 }, near, eye, FOCAL, BAND);
    expect(k).toBe(MAX_WIDEN);
    expect(shownAcross(14, k, near)).toBeGreaterThan(0.9 * MIN_BAND_PX);
  });

  it('the left and right sides, seen across, keep their own width', () => {
    const side = { x: 0, z: 1 };
    expect(bandWidening({ x: 14, y: 0, z: 0 }, side, eye, FOCAL, BAND)).toBe(1);
  });

  it('close by, nothing is widened', () => {
    for (const radial of [
      { x: -1, z: 0 },
      { x: 0, z: 1 },
      { x: Math.SQRT1_2, z: Math.SQRT1_2 },
    ])
      expect(bandWidening({ x: 3, y: 0, z: 0 }, radial, eye, FOCAL, BAND)).toBe(1);
  });

  it('never more than MAX_WIDEN, and at least 1, all round the ring at any distance', () => {
    for (const d of [0.5, 2, 5, 10, 20, 40, 80])
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const k = bandWidening(
          { x: d, y: 0, z: 0 },
          { x: Math.cos(a), z: Math.sin(a) },
          eye,
          FOCAL,
          BAND,
        );
        expect(k).toBeGreaterThanOrEqual(1);
        expect(k).toBeLessThanOrEqual(MAX_WIDEN);
      }
  });

  it('with no view (eye on the point, no focal length) the band keeps its width', () => {
    expect(bandWidening({ x: 0, y: 0, z: 0 }, { x: 1, z: 0 }, eye, FOCAL, BAND)).toBe(1);
    expect(bandWidening({ x: 14, y: 0, z: 0 }, { x: 1, z: 0 }, eye, 0, BAND)).toBe(1);
  });
});
