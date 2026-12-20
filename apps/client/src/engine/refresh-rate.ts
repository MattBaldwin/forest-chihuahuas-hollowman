/**
 * Estimates the display's refresh interval from frame times. With vsync a frame can never be
 * shorter than one refresh, so the lowest *sustained* frame interval the game has shown (the
 * median of a window, so a single short frame from timer jitter does not count) is the refresh
 * interval. Cheap scenes (the main menu) run at the refresh rate, so the estimate is known before
 * play starts. Allocation-free after construction.
 */
export class RefreshRateEstimator {
  private readonly window: Float64Array;
  private readonly sorted: Float64Array;
  private filled = 0;
  private best = Infinity;

  constructor(windowFrames = 60) {
    this.window = new Float64Array(windowFrames);
    this.sorted = new Float64Array(windowFrames);
  }

  /** Feed one frame's duration (seconds). */
  observe(dt: number): void {
    if (!(dt > 0) || dt > 0.25) return;
    this.window[this.filled++] = dt * 1000;
    if (this.filled < this.window.length) return;
    this.filled = 0;
    this.sorted.set(this.window);
    this.sorted.sort();
    const median = this.sorted[this.sorted.length >> 1]!;
    if (median < this.best) this.best = median;
  }

  /** The refresh interval in ms, or null before a full window has been seen. */
  get intervalMs(): number | null {
    return Number.isFinite(this.best) ? this.best : null;
  }
}

/** The app's estimate, fed by the render loop for every scene. */
export const displayRefresh = new RefreshRateEstimator();
