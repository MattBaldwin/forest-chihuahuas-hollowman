import { SERVER_TICK_HZ } from '@fch/protocol';

/** How much slower the client's ticks come while it lets some go by. Too little to see (#460). */
export const LETS_GO = 0.15;

/**
 * The client sends a command a tick and the authority applies one a tick, so what a hitch leaves
 * waiting there would wait for ever, and every hit answer that much late. The authority says how
 * many ticks that is (`INPUTS_WAITING`); this holds the client's own clock back until they are gone.
 * Prediction and authority still see the same commands, one by one: nothing is skipped or guessed.
 */
export class InputPace {
  /** Seconds still to let go by. */
  private owed = 0;

  waiting(ticks: number): void {
    this.owed = Math.max(0, ticks) / SERVER_TICK_HZ;
  }

  reset(): void {
    this.owed = 0;
  }

  /** How far the client's tick clock goes in a frame of `dt` seconds. */
  seconds(dt: number): number {
    if (this.owed <= 0) return dt;
    const held = Math.min(this.owed, dt * LETS_GO);
    this.owed -= held;
    return dt - held;
  }
}
