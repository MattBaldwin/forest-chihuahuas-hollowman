import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type * as Three from 'three';
import { describe, expect, it, vi } from 'vitest';
import { zones } from '../src/world';
import { CHIHUAHUAS, frameHarness, PLAYERS } from './fixtures/frame-harness';
import { HEAP_MEASURE_FLAGS } from './fixtures/heap-measure-flags';

/**
 * #157: the steady-state frame allocates nothing (10 players + 40 chihuahuas, the camera, the
 * zone air). Two checks:
 * - a counting wrapper on the Three.js math types (Vector3, Quaternion, Matrix4, Euler, Color)
 *   catches any of them created per frame;
 * - the V8 heap, measured in a plain Node process (see fixtures/frame-heap.ts): after a warm-up
 *   and a full GC, the exact bytes 600 frames allocate must stay far below one object per entity
 *   per frame. The child runs with fixed V8 flags (fixtures/heap-measure-flags.ts) that make the
 *   count the same on every run (#205). What remains is V8 boxing numbers passed into three.js's
 *   own setters (`position.set`, `updateProjectionMatrix` while the aim zoom changes): no object,
 *   array, closure or string of ours. three.js's `AnimationMixer.update` (clip evaluation) is
 *   measured and reported separately; it boxes numbers internally too.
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
  const out = execFileSync(
    process.execPath,
    [...HEAP_MEASURE_FLAGS, '--import', 'tsx', script, ...args],
    {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, FCH_ZONE_BANDS: bands() },
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  return JSON.parse(out) as { frames: number; grown: number };
}

let mixerRun: { frames: number; grown: number } | undefined;
/** The default run (mixer included), shared by the budget and the injection tests. */
const withMixerRun = () => (mixerRun ??= heapGrowth());

/** Heap caps (bytes allocated in 600 frames), lowered in #205 once the count became exact. */
const MIXER_BUDGET = 2 * 1024 * 1024;
const OURS_BUDGET = 64 * 1024;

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
    const withMixer = withMixerRun();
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
    // AnimationAction methods (`_updateTime`, `_updateWeight`) return numbers that V8 boxes.
    // Before #157: ~6.4 MB. Measured since #205 (exact, the same on every run): 1,902,624 bytes
    // (63 B/entity/frame). The cap is that + 10%.
    expect(withMixer.grown).toBeLessThan(MIXER_BUDGET);
    // Our code alone (the mixer's clip evaluation stubbed out): 37,112 bytes, V8 number boxing in
    // three.js setters. One 16-byte object per entity per frame would be 480 KB.
    expect(ours.grown).toBeLessThan(OURS_BUDGET);
  }, 120_000);

  it('fails the budget when one object per entity per frame is added (#205)', () => {
    // The same run with a small object allocated in every character's update: the check must
    // see at least its bytes, and they must break both caps.
    const injected = heapGrowth('--inject');
    const baseline = withMixerRun();
    const added = injected.grown - baseline.grown;
    const entities = PLAYERS + CHIHUAHUAS;
    console.info(`[alloc] injected one object per entity per frame: +${added} bytes`);
    expect(added).toBeGreaterThanOrEqual(injected.frames * entities * 16);
    expect(added).toBeGreaterThan(OURS_BUDGET);
    expect(injected.grown).toBeGreaterThan(MIXER_BUDGET);
  }, 120_000);
});
