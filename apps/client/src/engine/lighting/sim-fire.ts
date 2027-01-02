import type { CampfireState, SimEvent } from '@fch/protocol';

/** What the drawn fire takes from the sim's (#52). */
export interface FireLook {
  /** Light radius, metres. */
  radius: number;
  /** 0 (out) to 1 (full). */
  strength: number;
}

/**
 * Follows the sim's camp fire (#52) when the game simulates one (`?campfire=on`): the drawn
 * fire's light radius and strength track its burn-down, its growth when fed, and going out.
 * Between the sim's updates (about once a second) it carries on at the rate the sim gave, so the
 * light changes smoothly. Without a sim fire it changes nothing: the look's own fire, as before.
 */
export class SimFireFollower {
  private last: CampfireState | null = null;
  private at = 0;

  /**
   * `known` gives the fire as the authority last sent it, whenever that was (the interaction
   * store). The scene listens for events only once it is built, after the join's sync has gone
   * by (#397: a fire that started out was drawn burning under "Fire out", the worst moment to lie
   * to the player): with no event of its own yet, the follower starts from it.
   */
  private readonly known: () => CampfireState | null;

  constructor(known: () => CampfireState | null = () => null) {
    this.known = known;
  }

  /** Take the latest `CAMPFIRE` among `events` (seconds `now`). */
  handle(events: readonly SimEvent[], now: number): void {
    for (const e of events) {
      if (e.type !== 'CAMPFIRE') continue;
      this.last = e;
      this.at = now;
    }
  }

  /** The fire's look at `now` for a look whose full-size fire is `fullRadius`; null: unchanged. */
  look(now: number, fullRadius: number): FireLook | null {
    if (!this.last) {
      this.last = this.known();
      this.at = now;
    }
    const e = this.last;
    if (!e) return null;
    if (!e.lit || e.fullRadius <= 0) return { radius: 0, strength: 0 };
    const since = Math.max(0, Math.min(2, now - this.at));
    const radius = Math.max(0, Math.min(e.fullRadius, e.radius + e.radiusPerSecond * since));
    const share = radius / e.fullRadius;
    return { radius: fullRadius * share, strength: share };
  }
}
