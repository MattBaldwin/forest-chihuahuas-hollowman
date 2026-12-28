/**
 * Whose turn it is to strike (#372). Attackers on one target share a few places
 * (`EnemyAi.attackersAtOnce`). One with a place closes in, strikes, and keeps it until the pause
 * after its attack is over; then whoever has waited longest gets it. The rest press round the
 * target meanwhile (`press.ts`).
 *
 * Nothing is counted up and down: every tick, who has a place is read afresh off the enemies
 * themselves. One that is stunned, blocked, staggered, dead or gone has none, so none can leak.
 */

/** What a turn is decided from, as an enemy's brain holds it. */
export interface TurnTaker {
  readonly eid: number;
  readonly target: number | null;
  /** Whom it has a place at, or null. */
  turn: number | null;
  /** Tick its place is given up once it is not busy: on its strike, or when its patience ends. */
  turnUntil: number;
  /** Tick it last had a place (the longest ago goes first). */
  turnAt: number;
  /** It was struck while it waited: it goes next, and may even be one too many. */
  answers: boolean;
}

export interface TurnRules<T extends TurnTaker> {
  readonly tick: number;
  /** How many places its target has for it. */
  places(b: T): number;
  /** The most there may be, one who answers a blow included. */
  most(b: T): number;
  /** It fights its target from the ground and can act now. */
  able(b: T): boolean;
  /** Its attack, or the pause after one, is not over. */
  busy(b: T): boolean;
  /** Close enough to its target to be given a place. */
  near(b: T): boolean;
  /** How long a place may wait for its first strike, ticks. */
  readonly patience: number;
}

/** Take back the places that are over and hand out the free ones, in an order every run shares. */
export function takeTurns<T extends TurnTaker>(all: Iterable<T>, rules: TurnRules<T>): void {
  const { tick } = rules;
  const waiting: T[] = [];
  const taken = new Map<number, number>();
  for (const b of all) {
    const able = b.target !== null && rules.able(b);
    if (b.target === null) b.answers = false;
    if (b.turn !== null) {
      const over = !rules.busy(b) && tick >= b.turnUntil;
      if (able && b.turn === b.target && !over) {
        taken.set(b.turn, (taken.get(b.turn) ?? 0) + 1);
        continue;
      }
      b.turn = null;
      b.turnAt = tick;
    }
    if (able && rules.near(b)) waiting.push(b);
  }
  // Those who could strike now first: one in its pause has a place only if no one else wants it.
  waiting.sort(
    (a, b) =>
      Number(rules.busy(a)) - Number(rules.busy(b)) ||
      Number(b.answers) - Number(a.answers) ||
      a.turnAt - b.turnAt ||
      a.eid - b.eid,
  );
  for (const b of waiting) {
    const at = b.target as number;
    const n = taken.get(at) ?? 0;
    if (n >= Math.min(rules.most(b), rules.places(b) + (b.answers ? 1 : 0))) continue;
    taken.set(at, n + 1);
    b.turn = at;
    b.turnUntil = tick + rules.patience;
    b.answers = false;
  }
}
