/**
 * Dynamic resolution (docs/design/visual-quality-bar.md): render at native resolution, and drop
 * the render scale only while frames miss the budget. Frame time is smoothed; the scale steps
 * down quickly when frames are slow and creeps back up after a sustained run of on-budget
 * frames. Steps are coarse and rate-limited because each change resizes the render targets.
 */
export class DynamicResolution {
  /** Current scale on top of the preset's pixel ratio (1 = native). */
  scale = 1;
  private readonly min: number;
  private readonly budgetMs: number;
  private avgMs: number;
  private cooldown = 0;
  private onBudgetFor = 0;

  constructor(minScale: number, targetFps = 60) {
    this.min = Math.min(1, Math.max(0.25, minScale));
    this.budgetMs = 1000 / targetFps;
    this.avgMs = this.budgetMs;
  }

  /** Feed one frame's duration (seconds). Returns true when `scale` changed. */
  update(dt: number): boolean {
    if (this.min >= 1 || !(dt > 0)) return false;
    const ms = Math.min(dt * 1000, 250);
    this.avgMs += (ms - this.avgMs) * 0.1;
    this.cooldown = Math.max(0, this.cooldown - dt);
    // vsync caps the frame rate, so "on budget" is as fast as we can see, not faster.
    this.onBudgetFor = this.avgMs < this.budgetMs * 1.08 ? this.onBudgetFor + dt : 0;
    if (this.cooldown > 0) return false;
    if (this.avgMs > this.budgetMs * 1.2 && this.scale > this.min) {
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
