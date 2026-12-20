/**
 * Child-process half of tests/frame-allocations.test.ts: runs the frame harness in plain Node
 * (real ES module bindings, as in the browser bundle; Vitest's module runner reaches every import
 * through an accessor, which stops V8 inlining and boxes numbers that production code does not)
 * and prints how much the heap grew over 600 steady-state frames.
 *
 * Usage: FCH_ZONE_BANDS='[…]' node --import tsx tests/fixtures/frame-heap.ts [--no-mixer]
 */
import v8 from 'node:v8';
import vm from 'node:vm';
import type { AirBand } from '../../src/engine/look/zone-atmosphere';
import { frameHarness } from './frame-harness';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc') as () => void;

const FRAMES = 600;
const bands = JSON.parse(process.env.FCH_ZONE_BANDS ?? '[]') as AirBand[];
const harness = frameHarness(bands);
if (process.argv.includes('--no-mixer')) {
  // Leave out three.js's own clip evaluation (AnimationMixer internals), to measure our code
  // alone. The default run includes it.
  for (const view of harness.views) {
    (view as unknown as { mixer: { update(dt: number): void } }).mixer.update = () => {};
  }
}
for (let i = 0; i < 5000; i++) harness.step();
// The least of three windows: a window can catch V8 finishing a lazy compile.
let grown = Infinity;
for (let w = 0; w < 3; w++) {
  gc();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < FRAMES; i++) harness.step();
  grown = Math.min(grown, process.memoryUsage().heapUsed - before);
}
process.stdout.write(JSON.stringify({ frames: FRAMES, grown }));
