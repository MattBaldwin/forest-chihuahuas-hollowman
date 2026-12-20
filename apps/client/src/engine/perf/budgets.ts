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
