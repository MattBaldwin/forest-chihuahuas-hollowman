import { setImmediate as nextTurn } from 'node:timers/promises';
import { TICK_MS } from '@fch/protocol';

/** Longest stretch `runInSlices` works before it yields (agent's choice: a quarter of a tick). */
export const SLICE_MS = TICK_MS / 4;

/**
 * Run a step generator to its end, yielding to the event loop whenever a slice has run `sliceMs`,
 * so timers (every room's tick) and I/O run in between (#149). Returns the generator's result.
 */
export async function runInSlices<T>(
  steps: Generator<void, T, undefined>,
  sliceMs = SLICE_MS,
): Promise<T> {
  let sliceStart = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - sliceStart < sliceMs) continue;
    await nextTurn();
    sliceStart = performance.now();
  }
}
