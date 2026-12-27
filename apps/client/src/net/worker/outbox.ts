import type { FromWorker } from './messages';

/**
 * How long the page may go without a sign of life before the worker holds its messages back,
 * ms (#406). The page posts one every `ALIVE_EVERY_MS`; a frame a little slow never reaches this.
 */
export const HOLD_AFTER_MS = 100;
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
  private held: FromWorker[] = [];
  private gameId = -1;

  constructor(post: (message: FromWorker) => void, now: () => number) {
    this.post = post;
    this.now = now;
  }

  /** Whether the page has been silent too long, so messages are held. */
  get holding(): boolean {
    return this.lastAlive !== null && this.now() - this.lastAlive > HOLD_AFTER_MS;
  }

  /** A message for the page: posted now, or held while the page is silent. */
  send(message: FromWorker): void {
    if (message.type !== 'READY') this.gameId = message.gameId;
    if (this.holding || this.held.length > 0) this.held.push(message);
    else this.post(message);
  }

  /** The page is alive: send what was held, as one batch. */
  alive(): void {
    this.lastAlive = this.now();
    if (this.held.length === 0) return;
    const messages = this.held;
    this.held = [];
    this.post({ type: 'BATCH', gameId: this.gameId, messages });
  }

  /** A new game: nothing held from the last one, and no sign of life yet. */
  reset(): void {
    this.held = [];
    this.lastAlive = null;
  }
}
