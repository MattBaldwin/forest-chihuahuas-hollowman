import type { CampfireState, SimEvent } from '@fch/protocol';

/** What the drawn fire takes from the sim's (#52). */
export interface FireLook {
  /** Light radius, metres. */
  radius: number;
  /** 0 (out) to 1 (full). */
  strength: number;
}

/**
 * How brightly embers glow with `share` of their time left (0..1): falling all the way, to nothing
 * exactly when they are cold, but still easy to see a few seconds before.
 */
export function emberGlow(share: number): number {
  return share > 0 ? Math.min(1, share) ** 0.7 : 0;
}

/** The last of its light goes over into the glow of its embers in this long (s), not in one frame. */
export const DIES_DOWN = 0.5;
/** How long what is drawn takes to close with the latest word of the fire's size (s). */
const CLOSES = 0.8;

/**
 * Follows the sim's camp fire (#52) when the game simulates one (`?campfire=on`): the drawn
 * fire's light radius and strength track its burn-down, its growth when fed, and going out.
 * Between the sim's updates (about once a second) it carries on at the rate the sim gave, so the
 * light changes smoothly. Without a sim fire it changes nothing: the look's own fire, as before.
 */
export class SimFireFollower {
  private last: CampfireState | null = null;
  private at = 0;
  /** When its flame died, and how it looked then: the light goes after the ground is safe no more. */
  private diedAt = -Infinity;
  private shareThen = 0;
  /** How far what is drawn was off from the latest word of its size (m): it closes over `CLOSES`. */
  private off = 0;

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
      const was = this.last;
      const drawn = was?.lit ? this.drawnAt(now) : null;
      if (e.lit) this.diedAt = -Infinity;
      else if (was?.lit && was.fullRadius > 0) {
        this.shareThen = Math.min(1, this.drawnAt(now) / was.fullRadius);
        this.diedAt = now;
      }
      this.last = e;
      this.at = now;
      // Told once a second, and grown since it was fed: its light slides there, it doesn't jump.
      this.off = e.lit && drawn !== null ? drawn - e.radius : 0;
    }
  }

  /** The ground its light keeps safe, as last told; null: none, or it is out. */
  get safe(): { readonly x: number; readonly z: number; readonly safeRadius: number } | null {
    return this.last?.lit ? this.last : null;
  }

  /**
   * How much of their time the embers of a fire that burnt out still have at `now`: 1 as it goes
   * out, 0 once they are cold and fuel alone lights it no more (and while it burns). By the sim's
   * clock, carried on between its updates.
   */
  embers(now: number): number {
    const e = this.last;
    if (!e || e.lit || !e.embersFor || !e.embersLeft) return 0;
    const since = Math.max(0, Math.min(2, now - this.at));
    return Math.min(1, Math.max(0, e.embersLeft - since) / e.embersFor);
  }

  /** How brightly its embers glow at `now` (0..1): they show as the light of the flame goes. */
  glow(now: number): number {
    return emberGlow(this.embers(now)) * (1 - this.dying(now));
  }

  /** How much of a dead flame's light is left: 1 as it dies, 0 once it is gone, or while it burns. */
  private dying(now: number): number {
    const u = Math.min(1, Math.max(0, (now - this.diedAt) / DIES_DOWN));
    return 1 - u * u * (3 - 2 * u);
  }

  private radiusAt(now: number): number {
    const e = this.last!;
    const since = Math.max(0, Math.min(2, now - this.at));
    return Math.max(0, Math.min(e.fullRadius, e.radius + e.radiusPerSecond * since));
  }

  private drawnAt(now: number): number {
    const u = Math.min(1, Math.max(0, (now - this.at) / CLOSES));
    return Math.max(0, this.radiusAt(now) + this.off * (1 - u * u * (3 - 2 * u)));
  }

  /** The fire's look at `now` for a look whose full-size fire is `fullRadius`; null: unchanged. */
  look(now: number, fullRadius: number): FireLook | null {
    if (!this.last) {
      this.last = this.known();
      this.at = now;
    }
    const e = this.last;
    if (!e) return null;
    if (!e.lit) {
      const left = this.shareThen * this.dying(now);
      return { radius: left > 0 ? fullRadius * this.shareThen : 0, strength: left };
    }
    if (e.fullRadius <= 0) return { radius: 0, strength: 0 };
    const share = Math.min(1, this.drawnAt(now) / e.fullRadius);
    return { radius: fullRadius * share, strength: share };
  }
}
