import { displayRefresh } from './refresh-rate';

/** Slowest display (Hz) whose refresh interval may stand in for the frame budget. */
export const MIN_BUDGET_REFRESH_HZ = 45;

/**
 * Dynamic resolution (docs/design/visual-quality-bar.md): render at native resolution, and drop
 * the render scale only while frames miss the budget. Frame time is smoothed; the scale steps
 * down quickly when frames are slow and creeps back up after a sustained run of on-budget
 * frames. Steps are coarse and rate-limited because each change resizes the render targets.
 *
 * The budget is the target frame time, or the display's refresh interval when that is longer:
 * on a 50 Hz display vsync holds every frame at 20 ms, which must count as on budget rather than
 * as 1.2 × a 60 fps budget. Refresh rates below `MIN_BUDGET_REFRESH_HZ` are not trusted as a
 * budget (a machine that never ran faster than that is slow, not on a slow display).
 */
export class DynamicResolution {
  /** Current scale on top of the preset's pixel ratio (1 = native). */
  scale = 1;
  private readonly min: number;
  private readonly targetMs: number;
  private readonly refresh: { readonly intervalMs: number | null };
  private avgMs: number;
  private cooldown = 0;
  private onBudgetFor = 0;

  constructor(
    minScale: number,
    targetFps = 60,
    refresh: { readonly intervalMs: number | null } = displayRefresh,
  ) {
    this.min = Math.min(1, Math.max(0.25, minScale));
    this.targetMs = 1000 / targetFps;
    this.refresh = refresh;
    this.avgMs = this.targetMs;
  }

  /** This frame's budget in ms: the target, or the measured refresh interval when longer. */
  get budgetMs(): number {
    const refresh = this.refresh.intervalMs;
    if (refresh === null || refresh > 1000 / MIN_BUDGET_REFRESH_HZ) return this.targetMs;
    return Math.max(this.targetMs, refresh);
  }

  /** Feed one frame's duration (seconds). Returns true when `scale` changed. */
  update(dt: number): boolean {
    if (this.min >= 1 || !(dt > 0)) return false;
    const ms = Math.min(dt * 1000, 250);
    this.avgMs += (ms - this.avgMs) * 0.1;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const budget = this.budgetMs;
    // vsync caps the frame rate, so "on budget" is as fast as we can see, not faster.
    this.onBudgetFor = this.avgMs < budget * 1.08 ? this.onBudgetFor + dt : 0;
    if (this.cooldown > 0) return false;
    if (this.avgMs > budget * 1.2 && this.scale > this.min) {
      this.scale = Math.max(this.min, round(this.scale - 0.1));
      this.cooldown = 1.5;
      this.onBudgetFor = 0;
      return true;
    }
    if (this.onBudgetFor > 5 && this.scale < 1) {
      this.scale = Math.min(1, round(this.scale + 0.05));
      this.cooldown = 3;
      this.onBudgetFor = 0;
      return true;
    }
    return false;
  }
}

const round = (v: number) => Math.round(v * 100) / 100;
