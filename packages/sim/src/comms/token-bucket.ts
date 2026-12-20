/**
 * A token bucket: `capacity` actions back to back, then one more every `refillMs`. Time is
 * passed in (no clock reads), so it is deterministic and testable.
 */
export class TokenBucket {
  private readonly capacity: number;
  private readonly refillMs: number;
  private tokens: number;
  private lastMs: number | null = null;

  constructor(capacity: number, refillMs: number) {
    this.capacity = capacity;
    this.refillMs = refillMs;
    this.tokens = capacity;
  }

  /** Spend one token if there is one at `nowMs`; false (nothing spent) otherwise. */
  take(nowMs: number): boolean {
    this.refill(nowMs);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  private refill(nowMs: number): void {
    if (this.lastMs !== null && nowMs > this.lastMs && this.refillMs > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + (nowMs - this.lastMs) / this.refillMs);
    }
    // A clock that went backwards never mints tokens; it just moves the reference.
    this.lastMs = nowMs;
  }
}
