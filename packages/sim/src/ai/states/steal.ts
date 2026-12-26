import {
  cacheEdge,
  goTo,
  toCache,
  type AiCache,
  type AiState,
  type AiView,
  type Brain,
} from '../brain';

/**
 * A thief (#50) slithers to the nearest cache with something in it and takes one item, then runs
 * for the dark (`ESCAPE`). Held still while watched like any stalker (the runtime): it only ever
 * moves while no one looks. If the cache empties, or it cannot get there (light it keeps out of,
 * or no way), it gives up for a while.
 */
export const steal: AiState = {
  name: 'STEAL',
  enter(b, v) {
    b.face = null;
    b.target = null;
    const cache = nearest(b, v);
    b.raid = cache?.id ?? null;
    if (cache) goTo(b, cacheEdge(v, b, cache), 'WALK');
  },
  tick(b, v) {
    if (b.carrying !== null) return 'ESCAPE';
    const thief = b.def.ai.thief;
    const cache = v.raidable().find((c) => c.id === b.raid) ?? null;
    if (!thief || !cache || b.blocked) {
      giveUp(b, v);
      return 'PATROL';
    }
    if (toCache(v, b, cache) <= thief.reach) {
      b.carrying = v.steal(b, cache);
      if (b.carrying === null) {
        giveUp(b, v);
        return 'PATROL';
      }
      // It runs away from the cache it robbed.
      b.fleeFrom = { x: cache.at.x, z: cache.at.z };
      b.robbedAt = { x: cache.at.x, z: cache.at.z };
      return 'ESCAPE';
    }
    goTo(b, cacheEdge(v, b, cache), 'WALK');
    return undefined;
  },
};

function nearest(b: Brain, v: AiView): AiCache | null {
  let best: AiCache | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const cache of v.raidable()) {
    const d = toCache(v, b, cache);
    if (d < bestDistance) {
      best = cache;
      bestDistance = d;
    }
  }
  return best;
}

/** No raid now: it waits out its cooldown before it tries again. */
function giveUp(b: Brain, v: AiView): void {
  b.raid = null;
  b.raidReadyAt = v.tick + v.ticks(b.def.ai.thief?.raidCooldownSeconds ?? 0);
  goTo(b, null, 'STOP');
}
