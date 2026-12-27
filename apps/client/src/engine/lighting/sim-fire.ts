import type { SimEvent } from '@fch/protocol';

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
  private last: Extract<SimEvent, { type: 'CAMPFIRE' }> | null = null;
  private at = 0;

  /** Take the latest `CAMPFIRE` among `events` (seconds `now`). */
  handle(events: readonly SimEvent[], now: number): void {
    for (const e of events) {
      if (e.type !== 'CAMPFIRE') continue;
      this.last = e;
      this.at = now;
    }
  }

  /** The ground its light keeps safe, as last told; null: none, or it is out. */
  get safe(): { readonly x: number; readonly z: number; readonly safeRadius: number } | null {
    return this.last?.lit ? this.last : null;
  }

  /** The fire's look at `now` for a look whose full-size fire is `fullRadius`; null: unchanged. */
  look(now: number, fullRadius: number): FireLook | null {
    const e = this.last;
    if (!e) return null;
    if (!e.lit || e.fullRadius <= 0) return { radius: 0, strength: 0 };
    const since = Math.max(0, Math.min(2, now - this.at));
    const radius = Math.max(0, Math.min(e.fullRadius, e.radius + e.radiusPerSecond * since));
    const share = radius / e.fullRadius;
    return { radius: fullRadius * share, strength: share };
  }
}
