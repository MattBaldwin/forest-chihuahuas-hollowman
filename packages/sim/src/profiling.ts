/**
 * Optional timing of the sim's fixed tick (#156). The sim has no wall clock (it is banned in
 * sim/worldgen), so the host passes one in. Without a profiler `tickOnce()` runs exactly as
 * before; with one it calls `now()` around each system and reports the durations. Timing never
 * changes what a tick does: the system order, the RNG streams and `snapshot()` are untouched.
 */

/** Receives one tick's timings. Implemented by `TickProfiler`, or by a host's own collector. */
export interface SimProfiler {
  /** A monotonic clock in milliseconds (`performance.now` in browsers, workers and Node). */
  now(): number;
  /** One system's run time for the tick just simulated, in ms. */
  system(name: string, ms: number): void;
  /** The whole tick (every system plus the sim's own bookkeeping), in ms. */
  tick(ms: number): void;
  /** When false the sim skips timing (no clock reads) until it is true again. Default on. */
  readonly enabled?: boolean;
}

/** Summary of a window of ticks (all times in ms). */
export interface TickTimingSummary {
  /** Ticks in the window. */
  ticks: number;
  mean: number;
  p50: number;
  p95: number;
  max: number;
  /** Mean ms per tick for each system, in the order the systems run. */
  systems: { name: string; mean: number; max: number }[];
}

/** The q-quantile (0..1) of `values` by nearest rank; 0 for an empty list. Sorts a copy. */
export function quantile(values: ArrayLike<number>, q: number): number {
  const n = values.length;
  if (n === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  const rank = Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1));
  return sorted[rank] as number;
}

/**
 * Keeps the last `window` ticks' timings and summarises them on demand. Recording is a few
 * array writes, so it can stay on in production (the server logs a summary periodically).
 */
export class TickProfiler implements SimProfiler {
  readonly now: () => number;
  /** Turn timing off to make the profiled sim run exactly like an unprofiled one. */
  enabled = true;
  private readonly size: number;
  private readonly ticks: Float64Array;
  private count = 0;
  private next = 0;
  private readonly systems = new Map<string, { sum: number; max: number; n: number }>();

  constructor(now: () => number, window = 200) {
    this.now = now;
    this.size = Math.max(1, Math.floor(window));
    this.ticks = new Float64Array(this.size);
  }

  system(name: string, ms: number): void {
    let s = this.systems.get(name);
    if (!s) {
      s = { sum: 0, max: 0, n: 0 };
      this.systems.set(name, s);
    }
    s.sum += ms;
    s.n += 1;
    if (ms > s.max) s.max = ms;
  }

  tick(ms: number): void {
    this.ticks[this.next] = ms;
    this.next = (this.next + 1) % this.size;
    this.count = Math.min(this.count + 1, this.size);
  }

  /** Ticks recorded since the last `reset()` that are still in the window. */
  get recorded(): number {
    return this.count;
  }

  summary(): TickTimingSummary {
    const window = this.ticks.subarray(0, this.count);
    let sum = 0;
    let max = 0;
    for (const v of window) {
      sum += v;
      if (v > max) max = v;
    }
    return {
      ticks: this.count,
      mean: this.count > 0 ? sum / this.count : 0,
      p50: quantile(window, 0.5),
      p95: quantile(window, 0.95),
      max,
      systems: [...this.systems].map(([name, s]) => ({
        name,
        mean: s.n > 0 ? s.sum / s.n : 0,
        max: s.max,
      })),
    };
  }

  /** Start a new window (e.g. after each periodic report). */
  reset(): void {
    this.count = 0;
    this.next = 0;
    this.systems.clear();
  }
}
