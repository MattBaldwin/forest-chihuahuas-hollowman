/**
 * Network bytes per second, down and up, for the stats overlay and the benchmark (#156). The
 * transports report each message they send or receive (`net/metered-transport.ts`). Sizes are the
 * JSON length of the message: close to the msgpack wire size for these mostly-numeric messages,
 * and the same measure in single player (where nothing crosses a network) and multiplayer.
 * Counting only happens while something is reading (`enabled`), so it costs nothing otherwise.
 */
export interface NetRates {
  /** Bytes per second received, averaged over the last window. */
  downBytesPerSecond: number;
  upBytesPerSecond: number;
}

export class NetMeter {
  enabled = false;
  private down = 0;
  private up = 0;
  private windowStart: number;
  private rates: NetRates = { downBytesPerSecond: 0, upBytesPerSecond: 0 };
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(windowMs = 2000, now: () => number = () => performance.now()) {
    this.windowMs = windowMs;
    this.now = now;
    this.windowStart = now();
  }

  /** Count a message (any JSON-serialisable value) in one direction. */
  message(direction: 'down' | 'up', message: unknown): void {
    if (!this.enabled) return;
    this.bytes(direction, JSON.stringify(message)?.length ?? 0);
  }

  bytes(direction: 'down' | 'up', bytes: number): void {
    if (!this.enabled) return;
    if (direction === 'down') this.down += bytes;
    else this.up += bytes;
  }

  /** Current rates; rolls the window over when it has elapsed. */
  read(): NetRates {
    const now = this.now();
    const elapsed = now - this.windowStart;
    if (elapsed >= this.windowMs) {
      const s = elapsed / 1000;
      this.rates = { downBytesPerSecond: this.down / s, upBytesPerSecond: this.up / s };
      this.down = 0;
      this.up = 0;
      this.windowStart = now;
    }
    return this.rates;
  }
}

/** The page's meter (one game at a time). */
export const netMeter = new NetMeter();
