/**
 * Tracks sim ticks against render time so the renderer can interpolate between
 * the two most recent sim states. Render frames run at display rate; the sim at
 * 20 Hz. `alpha` is how far (0..1) the current frame is between tick N-1 and N.
 *
 * Until a transport drives it (#16/#18), the client advances it locally.
 */
export class TickClock {
  private accumulator = 0;
  private ticks = 0;
  readonly tickSeconds: number;

  constructor(tickHz: number) {
    if (!(tickHz > 0)) throw new RangeError(`tickHz must be > 0, got ${tickHz}`);
    this.tickSeconds = 1 / tickHz;
  }

  /** Advance by frame time; returns the number of whole ticks that elapsed. */
  advance(dtSeconds: number): number {
    this.accumulator += Math.max(0, dtSeconds);
    let n = 0;
    while (this.accumulator >= this.tickSeconds) {
      this.accumulator -= this.tickSeconds;
      n++;
    }
    this.ticks += n;
    return n;
  }

  get tick(): number {
    return this.ticks;
  }

  /** Interpolation alpha in [0, 1). */
  get alpha(): number {
    return this.accumulator / this.tickSeconds;
  }
}
