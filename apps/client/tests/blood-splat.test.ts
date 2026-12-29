import { describe, expect, it } from 'vitest';
import { splatTextures } from '../src/combat-fx/fx-textures';

/*
 * Blood on the ground (#310). It was a cut-out: a hard outline with drops thrown out of it, one of
 * them as long as an arm under a fallen player, and a reviewer took it for a second object.
 */

const { data, width: size } = splatTextures().map.image as { data: Uint8Array; width: number };
const alpha = (x: number, y: number) => data[(y * size + x) * 4 + 3]! / 255;

/** How far out the blood is thicker than `than` along each of 180 ways from the middle (0..0.5). */
const edge = (than: number) =>
  Array.from({ length: 180 }, (_, i) => {
    const a = (i / 180) * Math.PI * 2;
    for (let r = size / 2 - 1; r > 0; r--) {
      const x = Math.floor(size / 2 + Math.cos(a) * r);
      const y = Math.floor(size / 2 + Math.sin(a) * r);
      if (alpha(x, y) > than) return r / size;
    }
    return 0;
  });
const mean = (of: number[]) => of.reduce((a, b) => a + b) / of.length;

describe('blood on the ground', () => {
  it('runs out softly: a third of the way out from the middle it is thinning', () => {
    const thick = edge(0.85);
    const thin = edge(0.05);
    expect(mean(thin.map((r, i) => (r - thick[i]!) / r))).toBeGreaterThan(0.25);
  });

  it('is one pool with an uneven edge, and nothing sticks out of it', () => {
    const out = edge(0.3);
    const even = mean(out);
    expect(Math.max(...out) / even, 'no arm').toBeLessThan(1.35);
    const spread = Math.sqrt(mean(out.map((r) => (r - even) ** 2))) / even;
    expect(spread, 'not round').toBeGreaterThan(0.06);
  });

  it('ends inside its tile', () => {
    for (let i = 0; i < size; i++)
      for (const a of [alpha(i, 0), alpha(0, i), alpha(i, size - 1), alpha(size - 1, i)])
        expect(a).toBe(0);
  });
});
