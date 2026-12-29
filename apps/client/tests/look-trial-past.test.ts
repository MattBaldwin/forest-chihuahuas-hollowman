import { createRng } from '@fch/shared';
import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { edgeOf } from '../src/scenes/look-trial/edge';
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
  // The figures as this branch takes them: a body read from its file, and its paint (#326),
  // as in look-trial-camera.test.ts.
  const { readBody } = await import('../src/scenes/look-trial/body');
  const still = (name: string) => ({
    shape: readBody(
      new Uint8Array(readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url)))
        .buffer,
    ).geometry,
    paint: { color: new Texture(), relief: new Texture() },
  });
  const trial = new LookTrial(QUALITY_PRESETS.MEDIUM, { dispose: () => undefined } as never, {
    standing: still('hollowed-standing'),
    sitting: still('hollowed-sitting'),
    guardian: still('guardian'),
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

const atTower = (x: number, z: number) => Math.hypot(x - TOWER.x, z - TOWER.z) < 8.6;

describe('the forest floor (#393)', () => {
  it('has no bare green on the flanks, where a player can walk as well', () => {
    const rng = createRng('look-trial/past-test');
    const near = new Spots(1, cover);
    const share = (from: number, to: number) => {
      let [asked, bare] = [0, 0];
      while (asked < 3000) {
        const [x, z] = [rng.float(from, to), rng.float(WOOD.z - WOOD.rz, 28)];
        const d = trailDistance(x, z);
        if (out(x, z) > 0.98 || d < 2.4 || worn(x, z, d) > 0.05 || !clear(x, z, 0.8)) continue;
        asked++;
        if (!near.within(x, z, 0.4)) bare++;
      }
      return bare / asked;
    };
    // Without the flanks' own cover more than half of them is.
    expect(share(-WOOD.rx, -23)).toBeLessThan(0.02);
    expect(share(25, WOOD.rx)).toBeLessThan(0.02);
  });

  it('is closed by a hedge: over the fallen trunks nobody sees a bare floor behind', () => {
    const { hedge, bushes } = edgeOf(WOOD, atTower, 'look-trial');
    // A shrub as a ball: `shrub` is about as high as it is wide.
    const balls = [...hedge, ...bushes].map((b) => ({ ...b, r: 0.8 * b.size }));
    let [asked, open] = [0, 0];
    for (let a = 0; a < 360; a += 2) {
      const [c, s] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
      const eye = { x: WOOD.x + (WOOD.rx - 4) * c, z: WOOD.z + (WOOD.rz - 4) * s };
      if (atTower(eye.x + 4 * c, eye.z + 4 * s)) continue;
      for (const turn of [-0.7, -0.35, 0, 0.35, 0.7]) {
        const [dx, dz] = [
          Math.cos((a * Math.PI) / 180 + turn),
          Math.sin((a * Math.PI) / 180 + turn),
        ];
        asked++;
        // From the camera, over a player's head, down to the ground 14 m past the trunks.
        const shut = balls.some((b) => {
          const along = (b.x - eye.x) * dx + (b.z - eye.z) * dz;
          if (along < 0 || along > 20) return false;
          const aside = Math.hypot(b.x - eye.x - dx * along, b.z - eye.z - dz * along);
          return Math.hypot(aside, Math.max(0, 2 * (1 - along / 20) - b.r)) < b.r;
        });
        if (!shut) open++;
      }
    }
    expect(asked).toBeGreaterThan(700);
    expect(open / asked).toBeLessThan(0.03);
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
