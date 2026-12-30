import { SERVER_TICK_HZ } from '@fch/protocol';

/** How far back it is looked at how unevenly a player's commands come (ticks). */
export const LOOKS_BACK = 20 * SERVER_TICK_HZ;
/** ... and the least of it that tells anything. */
export const KNOWS_AFTER = 5 * SERVER_TICK_HZ;
/** A hitch is over once commands have come for this long since (ticks). */
export const SETTLED_AFTER = 1.5 * SERVER_TICK_HZ;
/** Until a player's client has let go what they were told of; what waits meanwhile is not counted again. */
export const HEARD_AFTER = 2 * SERVER_TICK_HZ;
/** Fewer empty ticks than this are the unevenness of every day, and no hitch. */
const HITCH = 2;
/** Empty ticks this near each other are of one hitch. */
const ONE_HITCH = SERVER_TICK_HZ / 2;

/**
 * How one player's commands arrive, tick by tick, and how many of those waiting wait for nothing
 * (#460). A client sends one a tick and the authority applies one a tick, so what a hitch leaves
 * waiting never runs off; but what lies ready for the next slow picture has to stay.
 *
 * `newest seq − tick` says how far ahead of the authority's ticks the commands came at any time,
 * whatever was skipped or missing meanwhile. So the past can be played again with what waits now: the
 * fewest that would have been left in all that time are spare. One hitch alone is left out of it.
 * Two are how this player's commands come, and what they need stays.
 */
export class Arrivals {
  private readonly ahead = new Int32Array(LOOKS_BACK);
  /** Ticks since the first command. */
  private now = 0;
  /** The last hitch, first and last empty tick, how many were, and when the one before it ended. */
  private from = -Infinity;
  private to = -Infinity;
  private empty = 0;
  private before = -Infinity;
  private quietUntil = 0;

  /** A tick that found no command waiting; `newest`: the last one there was. */
  ranOut(newest: number): void {
    if (this.now - this.to > ONE_HITCH) {
      this.before = this.to;
      this.from = this.now;
      this.empty = 0;
    }
    this.to = this.now;
    this.empty++;
    this.ahead[this.now % LOOKS_BACK] = newest - this.now;
    this.now++;
  }

  /** A tick that took a command, with so many left waiting. How many of those to let go: 0 mostly. */
  took(newest: number, waiting: number): number {
    const level = newest - this.now;
    this.ahead[this.now % LOOKS_BACK] = level;
    const { now } = this;
    this.now++;
    if (waiting === 0 || now < KNOWS_AFTER || now < this.quietUntil) return 0;
    if (now - this.to < SETTLED_AFTER) return 0;
    const start = Math.max(0, now - LOOKS_BACK + 1);
    const alone = this.empty >= HITCH && this.before < start;
    let least = waiting;
    for (let t = start; t <= now && least > 0; t++) {
      if (alone && t >= this.from && t <= this.to) continue;
      least = Math.min(least, (this.ahead[t % LOOKS_BACK] as number) - level + waiting);
    }
    if (least <= 0) return 0;
    // From here on they come that much later: so would they have before.
    for (let i = 0; i < LOOKS_BACK; i++) this.ahead[i] = (this.ahead[i] as number) - least;
    this.quietUntil = now + HEARD_AFTER;
    return least;
  }
}
