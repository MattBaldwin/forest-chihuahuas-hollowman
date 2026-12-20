/**
 * Network bytes per second, down and up, for the stats overlay and the benchmark (#156). The
 * transports report each message they send or receive (`net/metered-transport.ts`), by channel.
 * Snapshots are binary (ADR 0027) and counted at their exact wire size by the transports
 * (`SnapshotReceiver`), in single player too, so it shows what multiplayer would cost. Other
 * sizes are the JSON length of the message: close to the msgpack wire size for these
 * mostly-numeric messages. Colyseus decodes those before the handler and the worker posts
 * structured clones, so neither keeps their wire bytes; the size is measured on one message in
 * `SAMPLE_EVERY` per channel and the others count at that channel's last measured size: the
 * messages of a channel are close in size from tick to tick, and serialising every snapshot on
 * the main thread would cost more than the rest of the meter. Counting only happens while the
 * perf monitor is on (`enabled`), so it costs nothing otherwise.
 */

/** Serialise one message in this many per channel to measure its size. */
export const SAMPLE_EVERY = 8;

export type NetChannel =
  | 'snapshot'
  | 'roster'
  | 'event'
  | 'intent-result'
  | 'lobby'
  | 'input'
  | 'intent';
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

  private readonly channels = new Map<NetChannel, { count: number; size: number }>();

  /** Count a message (any JSON-serialisable value) on a channel, in one direction. */
  message(direction: 'down' | 'up', channel: NetChannel, message: unknown): void {
    if (!this.enabled) return;
    let c = this.channels.get(channel);
    if (!c) {
      c = { count: 0, size: 0 };
      this.channels.set(channel, c);
    }
    if (c.count++ % SAMPLE_EVERY === 0) c.size = JSON.stringify(message)?.length ?? 0;
    this.bytes(direction, c.size);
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
