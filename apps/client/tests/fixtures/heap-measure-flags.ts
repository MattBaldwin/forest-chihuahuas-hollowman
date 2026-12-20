/**
 * The V8 flags the measuring process runs with (the test passes them; they must be set at
 * start-up, before the heap and the compiler threads exist):
 * - a fixed 64 MiB young-generation semi-space: no scavenge can run inside a window (600 frames
 *   allocate ~2 MiB), so after a full GC the `heapUsed` delta is exactly the bytes allocated,
 *   garbage included, not "allocated minus whatever the last scavenge happened to free";
 * - `--single-threaded`: no background compiler or GC threads, so V8 optimizes the same
 *   functions in the same order on every run, whatever the machine's load;
 * - a larger cumulative inlining budget: with the default one, whether three.js's
 *   `AnimationAction` helpers are inlined (and so whether their number returns are boxed on the
 *   heap) depends on which caller V8 optimizes first. That boxing is a property of V8's
 *   heuristics, not of our code, and accounted for ~0.4 MiB of run-to-run swing.
 */
export const HEAP_MEASURE_FLAGS = [
  '--min-semi-space-size=64',
  '--max-semi-space-size=64',
  '--single-threaded',
  '--max-inlined-bytecode-size-cumulative=4000',
];
