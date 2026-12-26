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
    const at = cache ? standAt(b, v, cache) : null;
    if (at) goTo(b, at, 'WALK');
  },
  tick(b, v) {
    if (b.carrying !== null) return 'ESCAPE';
    const thief = b.def.ai.thief;
    const cache = v.raidable().find((c) => c.id === b.raid) ?? null;
    const at = cache ? standAt(b, v, cache) : null;
    if (!thief || !cache || !at || b.blocked) {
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
    goTo(b, at, 'WALK');
    return undefined;
  },
};

/** How far outside the camp fire's keep-out it stands to reach in, metres (#52). */
const FIRE_EDGE = 0.25;

/**
 * Where it stands to reach into `cache`: its near edge, or, if the camp fire's safe zone covers
 * that (#52), the point on the zone's edge nearest the cache. Null if the cache is out of its
 * reach from there: the fire keeps it from that cache.
 */
function standAt(b: Brain, v: AiView, cache: AiCache): { x: number; z: number } | null {
  const edge = cacheEdge(v, b, cache);
  const out = v.keepOut(b);
  if (!out || Math.hypot(edge.x - out.x, edge.z - out.z) >= out.r) return edge;
  const dx = cache.at.x - out.x;
  const dz = cache.at.z - out.z;
  const d = Math.hypot(dx, dz);
  const r = out.r + FIRE_EDGE;
  const at =
    d > 1e-3 ? { x: out.x + (dx / d) * r, z: out.z + (dz / d) * r } : { x: out.x + r, z: out.z };
  const gap = Math.max(0, Math.hypot(at.x - cache.at.x, at.z - cache.at.z) - cache.radius);
  return gap <= (b.def.ai.thief?.reach ?? 0) ? at : null;
}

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
