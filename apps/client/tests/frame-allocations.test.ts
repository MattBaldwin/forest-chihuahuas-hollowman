import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type * as Three from 'three';
import { describe, expect, it, vi } from 'vitest';
import { zones } from '../src/world';
import { CHIHUAHUAS, frameHarness, PLAYERS } from './fixtures/frame-harness';

/**
 * #157: the steady-state frame allocates nothing (10 players + 40 chihuahuas, the camera, the
 * zone air). Two checks:
 * - a counting wrapper on the Three.js math types (Vector3, Quaternion, Matrix4, Euler, Color)
 *   catches any of them created per frame;
 * - the V8 heap, measured in a plain Node process (see fixtures/frame-heap.ts): after a warm-up
 *   and a full GC, 600 frames may grow the heap by far less than one object per entity per frame.
 *   What remains is V8 boxing numbers passed into three.js's own setters (`position.set`,
 *   `updateProjectionMatrix` while the aim zoom changes): no object, array, closure or string of
 *   ours. three.js's `AnimationMixer.update` (clip evaluation) is measured and reported
 *   separately; it boxes numbers internally too.
 */
const counts = vi.hoisted(() => ({ n: 0, on: false }));
vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof Three>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a mixin needs any[] args
  const counted = <C extends new (...args: any[]) => object>(Base: C): C =>
    class extends Base {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      constructor(...args: any[]) {
        super(...args);
        if (counts.on) counts.n++;
      }
    };
  return {
    ...three,
    Vector3: counted(three.Vector3),
    Quaternion: counted(three.Quaternion),
    Matrix4: counted(three.Matrix4),
    Euler: counted(three.Euler),
    Color: counted(three.Color),
  };
});

const bands = () =>
  JSON.stringify(zones().map((z) => ({ outerRadius: z.outerRadius, atmosphere: z.atmosphere })));

function heapGrowth(...args: string[]): { frames: number; grown: number } {
  const script = fileURLToPath(new URL('./fixtures/frame-heap.ts', import.meta.url));
  const out = execFileSync(process.execPath, ['--import', 'tsx', script, ...args], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, FCH_ZONE_BANDS: bands() },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return JSON.parse(out) as { frames: number; grown: number };
}

describe('per-frame allocations (#157)', () => {
  it('creates no Three.js math objects in 600 frames of 10 players + 40 chihuahuas', () => {
    const { step, drawer, camera } = frameHarness(zones());
    expect(drawer.size).toBe(PLAYERS + CHIHUAHUAS);
    for (let i = 0; i < 600; i++) step(); // warm up (lazy caches, first-use branches)
    counts.n = 0;
    counts.on = true;
    for (let i = 0; i < 600; i++) step();
    counts.on = false;
    expect(counts.n).toBe(0);
    expect(camera.camera.position.y).toBeGreaterThan(0);
  });

  it('keeps heap growth over 600 frames within budget, with the animation mixer running', () => {
    const withMixer = heapGrowth();
    const ours = heapGrowth('--no-mixer');
    const entities = PLAYERS + CHIHUAHUAS;
    console.info(
      `[alloc] ${withMixer.frames} frames × ${entities} entities: +${withMixer.grown} bytes with ` +
        `three.js's AnimationMixer (${(withMixer.grown / withMixer.frames / entities).toFixed(1)} ` +
        `B/entity/frame); our code alone +${ours.grown} bytes ` +
        `(${(ours.grown / ours.frames).toFixed(1)} B/frame)`,
    );
    // Everything, mixer included. Characters switch off the actions of clips they are not
    // showing, so each one runs 1–2 actions. What remains is inside three.js: the mixer's
    // AnimationAction methods (`_updateTime`, `_updateTimeScale`, `_updateWeight`) return
    // numbers that V8 boxes once its inlining budget runs out (with a larger budget,
    // `--max-inlined-bytecode-size-cumulative=4000`, the same run grows ~0.55 MB). Before #157:
    // ~6.4 MB (214 B/entity/frame); measured after: 2.8–3.7 MB. The cap is the worst run + 10%.
    expect(withMixer.grown).toBeLessThan(4.1 * 1024 * 1024);
    // Our code alone (the mixer's clip evaluation stubbed out): ~45 KB, V8 number boxing in
    // three.js setters. One 16-byte object per entity per frame would be 480 KB.
    expect(ours.grown).toBeLessThan(96 * 1024);
  }, 120_000);
});
