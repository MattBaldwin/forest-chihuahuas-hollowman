/**
 * Child-process half of tests/frame-allocations.test.ts: runs the frame harness in plain Node
 * (real ES module bindings, as in the browser bundle; Vitest's module runner reaches every import
 * through an accessor, which stops V8 inlining and boxes numbers that production code does not)
 * and prints how many bytes 600 steady-state frames allocate.
 *
 * Usage: FCH_ZONE_BANDS='[…]' node <HEAP_MEASURE_FLAGS> --import tsx tests/fixtures/frame-heap.ts
 *          [--no-mixer] [--inject]
 *
 * The measurement is exact and the same on every run (#205). Before #205 it read `heapUsed`
 * across the window with V8's default young generation, so it counted garbage only until the
 * next scavenge, and with concurrent (background-thread) optimization the result depended on
 * which functions V8 finished optimizing first. On CI under load it landed on ~4.0 or ~4.4 MiB
 * against a 4.1 MiB cap. HEAP_MEASURE_FLAGS (./heap-measure-flags.ts) remove both sources of noise.
 */
import v8 from 'node:v8';
import vm from 'node:vm';
import type { AirBand } from '../../src/engine/look/zone-atmosphere';
import { frameHarness } from './frame-harness';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc') as () => void;

const FRAMES = 600;
const WARM_UP = 5000;
const bands = JSON.parse(process.env.FCH_ZONE_BANDS ?? '[]') as AirBand[];
const harness = frameHarness(bands);
if (process.argv.includes('--no-mixer')) {
  // Leave out three.js's own clip evaluation (AnimationMixer internals), to measure our code
  // alone. The default run includes it.
  for (const view of harness.views) {
    (view as unknown as { mixer: { update(dt: number): void } }).mixer.update = () => {};
  }
}
/** Escapes every injected object, so V8 cannot optimize the allocation away. */
let sink: { n: number } | undefined;
if (process.argv.includes('--inject')) {
  // The regression the budget exists to catch: one small object per entity per frame.
  let n = 0;
  for (const view of harness.views) {
    const update = view.update.bind(view);
    view.update = (input, dt) => {
      sink = { n: n++ & 0xffff };
      update(input, dt);
    };
  }
}
for (let i = 0; i < WARM_UP; i++) harness.step();
// The least of three windows: a window can still catch V8 finishing a lazy compile.
let grown = Infinity;
for (let w = 0; w < 3; w++) {
  gc();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < FRAMES; i++) harness.step();
  grown = Math.min(grown, process.memoryUsage().heapUsed - before);
}
if (sink && sink.n < 0) throw new Error('unreachable');
process.stdout.write(JSON.stringify({ frames: FRAMES, grown }));
