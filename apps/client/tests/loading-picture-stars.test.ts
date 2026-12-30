import { describe, expect, it } from 'vitest';
import { placeStars, STAR_CLEARANCE } from '../scripts/loading-picture-stars';

const [W, H] = [240, 160];
const SKY = [16, 32, 60];
const SOLID = [38, 30, 26];

/**
 * A night sky with what a still puts in it: a tower's braces (two crossing bars), a branch
 * (a thin line), a trunk at the right edge, and a pale cloud.
 */
function picture(): { px: Uint8ClampedArray; solid: (x: number, y: number) => boolean } {
  const solid = (x: number, y: number) =>
    x >= 220 ||
    (x > 40 && x < 100 && y > 60 && Math.abs(y - 60 - (x - 40)) < 2) ||
    (x > 40 && x < 100 && y > 60 && Math.abs(y - 120 + (x - 40)) < 2) ||
    Math.abs(y - (30 + x * 0.1)) < 1;
  const cloud = (x: number, y: number) => Math.hypot(x - 170, y - 120) < 18;
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      px.set(
        [...(solid(x, y) ? SOLID : cloud(x, y) ? [120, 132, 150] : SKY), 255],
        (y * W + x) * 4,
      );
  return { px, solid: (x, y) => solid(x, y) || cloud(x, y) };
}

describe('stars placed by the grade (#388)', () => {
  it('fills open sky, and keeps every star clear of the edge, braces, branches and clouds', () => {
    const { px, solid } = picture();
    const stars = placeStars(px, W, H, { size: 1, cell: 6, density: 1, out: [] });
    expect(stars.length).toBeGreaterThan(80);
    for (const { x, y, r } of stars) {
      const clear = r + STAR_CLEARANCE;
      // Not cut by the frame (the top edge included).
      expect(Math.min(x, y, W - 1 - x, H - 1 - y)).toBeGreaterThan(clear);
      // Nothing but sky under its glow or just round it: no brace, no branch, no cloud.
      for (let dy = -clear; dy <= clear; dy++)
        for (let dx = -clear; dx <= clear; dx++) {
          if (Math.hypot(dx, dy) > clear) continue;
          expect(solid(Math.round(x + dx), Math.round(y + dy)), `star at ${x},${y}`).toBe(false);
        }
    }
    // Between the braces, where the sky shows through, too: only where it is clear all round.
    expect(stars.some((s) => s.x > 45 && s.x < 95 && s.y > 65 && s.y < 115)).toBe(true);
  });

  it('puts none on dark leaves, however blue', () => {
    // A crown at night: as blue as the sky over red, darker, and uneven from leaf to leaf.
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const leaf = ((x * 7 + y * 13) % 23) * 1.6;
        px.set([8 + leaf * 0.3, 30 + leaf, 42 + leaf * 1.3, 255], (y * W + x) * 4);
      }
    expect(placeStars(px, W, H, { size: 1, cell: 6, density: 1, out: [] })).toEqual([]);
    // Even where leaves are flat, they are darker than the sky.
    const flat = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) flat.set([6, 24, 36, 255], i * 4);
    expect(placeStars(flat, W, H, { size: 1, cell: 6, density: 1, out: [], skyFloor: 88 })).toEqual(
      [],
    );
  });

  it('leaves the boxes it is told to empty, and is the same on every run', () => {
    const { px } = picture();
    const field = { size: 1, cell: 6, density: 1, out: [[0, 0, 0.5, 0.5]] as const };
    const stars = placeStars(px, W, H, field);
    expect(stars.every((s) => !(s.x < W / 2 && s.y < H / 2))).toBe(true);
    expect(placeStars(px, W, H, field)).toEqual(stars);
  });
});
