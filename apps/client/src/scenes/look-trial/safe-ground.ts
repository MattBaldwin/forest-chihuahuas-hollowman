import type { Vector3 } from 'three';

/** The ground a fire keeps safe, as the simulation tells it (m). */
export interface Safe {
  readonly x: number;
  readonly z: number;
  readonly safeRadius: number;
}

/** How long the mist takes to follow most of the way (s): the word of a new size comes in steps. */
const FOLLOWS = 0.6;

/**
 * Carries `out` (x, z and radius, the shaders' `ltSafe`) towards the ground that is `safe` now, over
 * `dt` seconds. A fire that burnt out keeps no ground, and the mist closes in over it. The first one
 * it hears of counts at once.
 */
export function keepSafe(out: Vector3, safe: Safe | null, dt: number): void {
  const want = safe?.safeRadius ?? 0;
  if (safe) {
    // Another fire: its ground opens where it stands, and doesn't slide there.
    if (Math.hypot(safe.x - out.x, safe.z - out.y) > 0.01) out.z = out.z < 0 ? want : 0;
    out.x = safe.x;
    out.y = safe.z;
  }
  if (out.z < 0) out.z = want;
  out.z += (want - out.z) * (1 - Math.exp(-dt / FOLLOWS));
}
