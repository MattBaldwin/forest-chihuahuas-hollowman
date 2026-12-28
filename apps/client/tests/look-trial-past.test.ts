import { createRng } from '@fch/shared';
import { BoxGeometry } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { CAMP, STAIRS, TOWER, trailDistance, worn } from '../src/scenes/look-trial/layout';
import { Spots } from '../src/scenes/look-trial/near';
import type { Crop } from '../src/scenes/look-trial/scatter';
import { type Post, type Slab, WOOD } from '../src/scenes/look-trial/steer';

/** What the textures show is no matter here, and painting them takes most of the time. */
vi.mock('../src/scenes/look-trial/textures', async (original) => {
  const { Texture } = await import('three');
  const real = Object.entries(await original<object>());
  const none = Object.fromEntries(
    real.map(([name, v]) => [name, typeof v === 'function' ? () => new Texture() : (v as unknown)]),
  );
  const all = new Proxy({}, { get: () => new Texture() });
  return { ...none, painting: () => ({ next: () => ({ done: true, value: all }) }) };
});

interface Foot {
  x: number;
  z: number;
}
/** Everything that covers the ground. */
let cover: Foot[];
let posts: Post[];
let slabs: Slab[];
beforeAll(async () => {
  const { LookTrial } = await import('../src/scenes/look-trial/look-trial');
  const still = () => new BoxGeometry();
  const trial = new LookTrial(QUALITY_PRESETS.MEDIUM, { dispose: () => undefined } as never, {
    standing: still(),
    sitting: still(),
    guardian: still(),
  }) as unknown as { plants: { rows: { crop: Crop }[] }; posts: Post[]; slabs: Slab[] };
  ({ posts, slabs } = trial);
  cover = trial.plants.rows
    .filter(({ crop }) => crop.floor)
    .flatMap(({ crop: { matrices } }) =>
      Array.from({ length: matrices.length / 16 }, (_, i) => ({
        x: matrices[i * 16 + 12]!,
        z: matrices[i * 16 + 14]!,
      })),
    );
}, 60_000);

/** How far out of the middle of the wood, 1 at its closed edge. */
const out = (x: number, z: number) => Math.hypot((x - WOOD.x) / WOOD.rx, (z - WOOD.z) / WOOD.rz);
const clear = (x: number, z: number, by: number) =>
  posts.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + by) &&
  slabs.every((p) => Math.hypot(p.x - x, p.z - z) > Math.hypot(p.w, p.d) + by);

describe('the forest floor (#393)', () => {
  it('has no bare green anywhere a player can walk', () => {
    const rng = createRng('look-trial/past-test');
    const near = new Spots(1, cover);
    let [asked, bare] = [0, 0];
    while (asked < 3000) {
      const [x, z] = [rng.float(-WOOD.rx, WOOD.rx), rng.float(WOOD.z - WOOD.rz, 28)];
      const d = trailDistance(x, z);
      if (out(x, z) > 0.98 || d < 2.4 || worn(x, z, d) > 0.05 || !clear(x, z, 0.8)) continue;
      asked++;
      if (!near.within(x, z, 0.9)) bare++;
    }
    expect(bare / asked).toBeLessThan(0.01);
  });

  it('goes on behind the fallen trunks, thinner the further off', () => {
    const per = (from: number, to: number) => {
      const [a, b] = [1 + from / 40, 1 + to / 40];
      const n = cover.filter((p) => out(p.x, p.z) > a && out(p.x, p.z) < b).length;
      return n / (Math.PI * WOOD.rx * WOOD.rz * (b * b - a * a));
    };
    expect(per(2, 8)).toBeGreaterThan(0.4);
    expect(per(20, 26)).toBeGreaterThan(0.1);
    expect(per(20, 26)).toBeLessThan(per(2, 8));
  });

  it('keeps the way, the camp and the foot of the tower clear on the flanks and outside', () => {
    for (const { x, z } of cover) {
      if (x > -22 && x < 24 && z > -80 && z < 28) continue;
      expect(worn(x, z, trailDistance(x, z)), `${x} ${z}`).toBeLessThan(0.6);
      expect(Math.hypot(x - CAMP.x, z - CAMP.z)).toBeGreaterThan(CAMP.r);
      expect(Math.hypot(x - STAIRS.x, z - STAIRS.z)).toBeGreaterThan(2.6);
      expect(Math.max(Math.abs(x - TOWER.x), Math.abs(z - TOWER.z))).toBeGreaterThan(2);
    }
  });
});
