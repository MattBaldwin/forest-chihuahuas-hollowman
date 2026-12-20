/**
 * Estimates the authority's sim time from snapshot arrivals, so remote entities can be drawn a
 * fixed delay behind it. Each arrival gives `serverTime - localTime`; the least-delayed arrivals
 * give the largest value, so the estimate ratchets up to new maxima at once and otherwise drifts
 * down slowly, which follows clock drift and server stalls without reacting to jitter.
 */
export class ServerClock {
  private offset: number | null = null;
  private readonly driftPerSample: number;

  constructor(driftPerSample = 0.02) {
    this.driftPerSample = driftPerSample;
  }

  observe(serverTimeMs: number, localNowMs: number): void {
    const sample = serverTimeMs - localNowMs;
    if (this.offset === null || sample > this.offset) this.offset = sample;
    else this.offset += (sample - this.offset) * this.driftPerSample;
  }

  /** Forget the estimate; the next snapshot starts it afresh (after a single-player pause). */
  reset(): void {
    this.offset = null;
  }

  get synced(): boolean {
    return this.offset !== null;
  }

  /** Estimated server time now, or null before the first snapshot. */
  serverNow(localNowMs: number): number | null {
    return this.offset === null ? null : localNowMs + this.offset;
  }
}
