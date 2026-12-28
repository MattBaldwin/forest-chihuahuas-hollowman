import type { FromWorker } from './messages';

/**
 * How long the page may go without a sign of life before the worker holds its messages back,
 * ms (#406), on a page that keeps up. The page posts one every `ALIVE_EVERY_MS`.
 */
export const HOLD_AFTER_MS = 100;
/**
 * A slow phone's steady frames (110-150 ms) space its signs of life as far apart: the wait
 * stretches to twice the longest of the last `PACE_SAMPLES` gaps, up to this, so a page that is
 * slow but steady is never held from frame to frame (measured: holding every few frames cost
 * 8-17 ms more per update at 117-167 ms frames). Only a real stall is held.
 */
export const HOLD_AFTER_MAX_MS = 500;
const PACE_SAMPLES = 8;
/** How long without a sign of life before the world stops, ms (#406). */
export const STALL_AFTER_MS = 1000;
/** How often the page says it is alive, ms. */
export const ALIVE_EVERY_MS = 50;

/**
 * The worker's messages to a page that has stopped answering (#406). The page's main thread can
 * stall (a long task, a frozen tab) while the worker runs on: everything posted meanwhile would
 * arrive as a burst once it is back, one React update per old snapshot. Past `HOLD_AFTER_MS`
 * without a sign of life the messages are held, and the next sign of life sends them as one
 * BATCH, which the page publishes as one store write. Order is kept. Until the first sign of
 * life (tests, a page that never sends one) nothing is held.
 */
export class HeldOutbox {
  private readonly post: (message: FromWorker) => void;
  private readonly now: () => number;
  private lastAlive: number | null = null;
  /** The last few gaps between signs of life, ms: the page's own pace. */
  private gaps: number[] = [];
  private held: FromWorker[] = [];
  private gameId = -1;

  constructor(post: (message: FromWorker) => void, now: () => number) {
    this.post = post;
    this.now = now;
  }

  /** Whether the page has been silent too long, so messages are held. */
  get holding(): boolean {
    return this.lastAlive !== null && this.now() - this.lastAlive > this.holdAfter;
  }

  /** How long a silence is held for, ms: by the page's own recent pace. */
  get holdAfter(): number {
    return Math.min(HOLD_AFTER_MAX_MS, Math.max(HOLD_AFTER_MS, 2 * Math.max(0, ...this.gaps)));
  }

  /** A message for the page: posted now, or held while the page is silent. */
  send(message: FromWorker): void {
    if (message.type !== 'READY') this.gameId = message.gameId;
    if (this.holding || this.held.length > 0) this.held.push(message);
    else this.post(message);
  }

  /** The page is alive: send what was held, as one batch. */
  alive(): void {
    const now = this.now();
    if (this.lastAlive !== null)
      this.gaps = [...this.gaps, now - this.lastAlive].slice(-PACE_SAMPLES);
    this.lastAlive = now;
    if (this.held.length === 0) return;
    const messages = this.held;
    this.held = [];
    this.post({ type: 'BATCH', gameId: this.gameId, messages });
  }

  /** A new game: nothing held from the last one, and no sign of life yet. */
  reset(): void {
    this.held = [];
    this.lastAlive = null;
    this.gaps = [];
  }
}
