import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Sphere, Texture, Vector3 } from 'three';
import { readBody } from '../src/scenes/look-trial/body';
import { beforeAll, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import type { LookTrial } from '../src/scenes/look-trial/look-trial';
import type { Scatter } from '../src/scenes/look-trial/scatter';
import walk from './look-trial-walk.json';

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

interface Plants extends Omit<Scatter, 'rows' | 'near' | 'sun' | 'goal'> {
  near: number;
  sun: Vector3;
  rows: {
    crop: { floor?: number; stays?: boolean };
    cells: { shown: number; count: number; sphere: Sphere }[];
    counts: number[];
  }[];
}
let plants: Plants;
beforeAll(async () => {
  const { LookTrial: Trial } = await import('../src/scenes/look-trial/look-trial');
  // The real figures (#327), as look-trial-whole.test.ts builds them.
  const still = (name: string) => ({
    shape: readBody(
      new Uint8Array(readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url)))
        .buffer,
    ).geometry,
    paint: { color: new Texture(), relief: new Texture() },
  });
  const trial: LookTrial = new Trial(
    QUALITY_PRESETS.MEDIUM,
    { dispose: () => undefined } as never,
    {
      standing: still('hollowed-standing'),
      sitting: still('hollowed-sitting'),
      guardian: still('guardian'),
    },
  );
  ({ plants } = trial as unknown as { plants: Plants });
}, 60_000);

/** The sun by day and at dusk and the moon, as in the game. */
const SUN: Record<string, [number, number, number]> = {
  day: [-0.512, 0.44, -0.737],
  dusk: [-0.546, 0.29, -0.786],
  night: [-0.421, 0.551, -0.721],
};
/** Pictures between two recorded places, 4.6 m apart: a tenth of a second each, as fast as someone runs. */
const BETWEEN = 15;

it.each([
  ['day', 'sideways'],
  ['dusk', 'sideways'],
  ['night', 'sideways'],
  ['dusk', 'upright'],
  ['night', 'upright'],
])(
  "keeps a fifth of the plants' distances and full grass at the feet all along the walk (%s, %s)",
  (time, held) => {
    // The game's own lens (`third-person-camera`), as wide as each way of holding a phone makes it.
    const upright = held === 'upright';
    const camera = new PerspectiveCamera(upright ? 74 : 65, upright ? 390 / 844 : 844 / 390);
    plants.sun.set(...SUN[time]!);
    plants.lamp = time === 'night';
    plants.apart = walk.apart.map(([x, y, z, r, cost]) => ({
      sphere: new Sphere(new Vector3(x, y, z), r),
      cost: cost!,
    }));
    const { steps } = walk;
    const [from, to, a, b] = [0, 1, 2, 3].map(() => new Vector3()) as [
      Vector3,
      Vector3,
      Vector3,
      Vector3,
    ];
    let now = (plants as unknown as { now: number }).now + 1000;
    let least = 1;
    let plain = 0;
    for (let i = 0; i <= (steps.length - 1) * BETWEEN; i++) {
      const k = Math.min(steps.length - 2, Math.floor(i / BETWEEN));
      const f = i / BETWEEN - k;
      from.fromArray(steps[k]!.from).lerp(a.fromArray(steps[k + 1]!.from), f);
      to.fromArray(steps[k]!.at).lerp(b.fromArray(steps[k + 1]!.at), f);
      camera.position.copy(from);
      camera.lookAt(to);
      plants.others = steps[k]!.others;
      plants.update(camera, (now += 0.1));
      least = Math.min(least, plants.near);
      // Grass, not what keeps a shorter promise of its own.
      for (const { crop, cells } of plants.rows)
        if (crop.floor === 7)
          for (const { shown, count, sphere } of cells)
            if (
              shown > 0 &&
              Math.hypot(sphere.center.x - from.x, sphere.center.z - from.z) + sphere.radius < 6
            )
              plain += count;
    }
    expect(least).toBeGreaterThanOrEqual(0.2 - 1e-6);
    expect(plain).toBe(0);
    if (upright) expect(least).toBe(1);
  },
  60_000,
);
