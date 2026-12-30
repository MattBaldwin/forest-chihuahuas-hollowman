/**
 * Performance budgets per quality preset (#156, ADR 0022, `docs/performance.md`). Bible
 * Non-Negotiables 9–11 set the targets; these numbers split them into counters we can measure
 * every frame (the stats overlay colours each value against them) and gate in CI (the
 * deterministic ones: draw calls, triangles, programs, GPU memory, bytes, sim tick time).
 *
 * Pure data, no Three.js import: `tools/perf` reads it in Node too. Keep `docs/performance.md`
 * in step. Never raise a number to make a gate pass: record the overrun as known debt
 * (`tools/perf/known-debt.json`) against the issue that will fix it.
 */
import type { QualityLevel } from '../quality';

export interface FrameBudget {
  /** Whole frame, CPU or GPU, in ms (60 fps from Medium up; Low promises 30 fps under load). */
  readonly frameMs: number;
  /** Draw calls per frame, every pass included (shadow maps, post). */
  readonly drawCalls: number;
  /** Triangles per frame, every pass included. */
  readonly triangles: number;
  /** GPU memory in textures and render buffers, bytes. */
  readonly textureBytes: number;
  /** Linked shader programs alive. */
  readonly programs: number;
  /** CPU ms per frame for each part of the frame. */
  readonly cpu: {
    /** Sending input and running local prediction. */
    readonly sim: number;
    /** Everything the scene does before drawing: views, animation, camera, culling setup. */
    readonly scene: number;
    /** Three.js render calls (every pass), CPU side. */
    readonly render: number;
    /** The rest of the frame: overlay, store updates, DOM. */
    readonly ui: number;
  };
  /** Shadow-casting lights, not counting each player's own flashlight. */
  readonly shadowLights: number;
  /** Whether the local player's flashlight may cast shadows on top of `shadowLights`. */
  readonly localFlashlightShadow: boolean;
}

const MB = 1024 * 1024;

/** Per preset, at 1080p. Agent's choice in #156 from the issue's proposal; see ADR 0022. */
export const FRAME_BUDGETS: Readonly<Record<QualityLevel, FrameBudget>> = {
  LOW: {
    frameMs: 1000 / 30,
    drawCalls: 300,
    triangles: 300_000,
    textureBytes: 128 * MB,
    programs: 40,
    cpu: { sim: 1, scene: 3, render: 3, ui: 1 },
    shadowLights: 0,
    localFlashlightShadow: false,
  },
  MEDIUM: {
    frameMs: 1000 / 60,
    drawCalls: 600,
    triangles: 800_000,
    textureBytes: 256 * MB,
    programs: 60,
    cpu: { sim: 1, scene: 2, render: 3, ui: 1 },
    shadowLights: 1,
    localFlashlightShadow: true,
  },
  HIGH: {
    frameMs: 1000 / 60,
    drawCalls: 1000,
    triangles: 1_500_000,
    textureBytes: 512 * MB,
    programs: 80,
    cpu: { sim: 1, scene: 2, render: 4, ui: 1 },
    shadowLights: 2,
    localFlashlightShadow: true,
  },
  ULTRA: {
    frameMs: 1000 / 60,
    drawCalls: 1500,
    triangles: 3_000_000,
    textureBytes: 1024 * MB,
    programs: 100,
    cpu: { sim: 1, scene: 3, render: 4, ui: 1 },
    shadowLights: 3,
    localFlashlightShadow: true,
  },
};

/** Budgets that do not depend on the preset. */
export const GLOBAL_BUDGETS = {
  /** Server sim time per room per tick, ms (20 Hz leaves 50 ms; the rest is the network). */
  serverTickMs: 5,
  /**
   * CI gate on the Node sim tick (10 players + their chihuahuas): half the server budget, so a
   * production host twice as slow as a CI runner still fits.
   */
  ciSimTickMs: 5 / 2,
  /** Average downstream per client, bytes per second (bible: under 40 kbps = 5 KB/s). */
  networkDownBytesPerSecond: 4 * 1024,
  /** Average upstream per client, bytes per second (inputs at 20 Hz). */
  networkUpBytesPerSecond: 2 * 1024,
  /** Bible Non-Negotiable 11: under 20 MB (gzipped JS + required assets) before first play. */
  firstPlayableBytes: 20 * 1000 * 1000,
  /**
   * Texture and buffer uploads per frame on the 60 s benchmark path, from the flight on (#412,
   * `perf:check`): a ceiling so they can't grow back unseen, not a target, until the phone's
   * numbers set the real ones. Per frame, because most of it recurs every frame (dynamic
   * buffers): totals over the path grow with the frame rate.
   *
   * Set from 8 runs on SwiftShader (Medium, about 53 frames each), the highest of them plus 25 %:
   * the spread between runs was under 10 %. Those flew by the clock, where a slower machine moves
   * further along the path each frame, and the first frame outlasted most of the circle round the
   * camp. Since #439 the check flies in fixed steps of a second and counts the flight, as then, and the
   * worst frame of the circle, under the same limits.
   */
  pathUploads: {
    /** Calls per frame, mean (8 runs: 82.4 to 84). */
    callsMean: 105,
    /** Calls in the worst frame (8 runs: 260 to 270). */
    callsWorst: 340,
    /** Bytes per frame, mean (8 runs: 480 to 502 kB). */
    bytesMean: 630_000,
    /** Bytes in the worst frame (8 runs: 2.26 to 2.50 MB). */
    bytesWorst: 3_150_000,
  },
} as const;

export type BudgetState = 'ok' | 'warn' | 'over';

/** Fraction of a budget above which a value shows as a warning. */
export const WARN_FRACTION = 0.85;

/** How a measured value sits against its budget (lower is better for every metric). */
export function budgetState(value: number, budget: number): BudgetState {
  if (!(budget > 0) || !Number.isFinite(value)) return 'ok';
  if (value > budget) return 'over';
  if (value > budget * WARN_FRACTION) return 'warn';
  return 'ok';
}

/**
 * The frame rate's state for the one-line counter (#393 review: a steady 60 fps read red). A
 * 60 Hz screen's frames jitter just over 16.7 ms, so the rate is judged, not the frame time: in
 * budget at 95% of the target rate or more, amber down to 80%, red below that.
 */
export function fpsState(fps: number, frameBudgetMs: number): BudgetState {
  if (!(frameBudgetMs > 0) || !Number.isFinite(fps)) return 'ok';
  const target = 1000 / frameBudgetMs;
  if (fps >= target * FPS_OK_FRACTION) return 'ok';
  if (fps >= target * FPS_WARN_FRACTION) return 'warn';
  return 'over';
}
/** At or above this share of the target rate, the counter is in budget. */
export const FPS_OK_FRACTION = 0.95;
/** Below this share, it is red. */
export const FPS_WARN_FRACTION = 0.8;
