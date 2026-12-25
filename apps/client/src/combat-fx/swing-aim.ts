/**
 * What a drawn swing is about to hit (#310): asks the sim's own strike test, so the weapon is drawn
 * onto a target exactly when, and only when, the sim is going to land the blow. Presentation only:
 * the authority still decides.
 */
import { TICK_MS } from '@fch/protocol';
import { DEFAULT_CHARACTER, DEFAULT_COMBAT, sweepStrike, type ResolvedAttack } from '@fch/sim';
import type { Strike, SwingTarget } from '../characters/swing-layer';

/** A fighter as the aim sees it: where it is drawn, and its drawn facing (0 looks down +Z). */
export interface AimBody {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const RADIUS = DEFAULT_CHARACTER.radius;
const HEIGHT = 2 * (DEFAULT_CHARACTER.halfHeight + RADIUS);
const TICK_S = TICK_MS / 1000;
/** Further than any strike: not worth asking about (m). */
const FAR = 5;

const found: SwingTarget = { distance: 0, bearing: 0, after: 0 };

/**
 * The nearest of `targets` a strike from `from`, facing `simYaw` (0 faces -Z, + turns left), will
 * land on; null when it will hit nothing. The result is reused by the next call.
 */
export function aimStrike(
  strike: Strike,
  from: AimBody,
  simYaw: number,
  targets: Iterable<AimBody>,
): SwingTarget | null {
  let best: SwingTarget | null = null;
  const origin = { x: from.x, y: from.y + HEIGHT * DEFAULT_COMBAT.strikeHeightFraction, z: from.z };
  for (const t of targets) {
    const dx = t.x - from.x;
    const dz = t.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance > FAR || (best && distance >= found.distance)) continue;
    const box = { x: t.x, y: t.y, z: t.z, radius: RADIUS, height: HEIGHT };
    for (let i = 0; i < strike.active; i++) {
      if (!sweepStrike(origin, strike as ResolvedAttack, simYaw, i, box, DEFAULT_COMBAT)) continue;
      const bearing = Math.atan2(-dx, -dz) - simYaw;
      found.distance = distance;
      found.bearing = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      found.after = i * TICK_S;
      best = found;
      break;
    }
  }
  return best;
}
