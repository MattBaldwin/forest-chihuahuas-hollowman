/**
 * What a drawn swing is about to hit (#310): asks the sim's own strike test, so the weapon is drawn
 * onto a target exactly when, and only when, the sim is going to land the blow. Presentation only:
 * the authority still decides.
 */
import { TICK_MS } from '@fch/protocol';
import {
  DEFAULT_CHARACTER,
  DEFAULT_COMBAT,
  strikeHeight,
  sweepStrike,
  type ResolvedAttack,
} from '@fch/sim';
import type { Strike, SwingTarget } from '../characters/swing-layer';

/** A fighter as the aim sees it: where it is drawn, and its drawn facing (0 looks down +Z). */
export interface AimBody {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A fighter it could hit; without a size it is a player's. */
export interface AimTarget extends AimBody {
  readonly radius?: number | undefined;
  readonly height?: number | undefined;
  /** They reel from a blow (`Foe`). */
  readonly reeling?: boolean;
  /**
   * Where the authority has them, when they are drawn elsewhere: the local player is drawn ahead of
   * it by the connection, a third of a metre at a run.
   */
  readonly truth?: { readonly x: number; readonly z: number } | null;
}

const RADIUS = DEFAULT_CHARACTER.radius;
/** A player's hit capsule, head to foot (m). */
export const PLAYER_HEIGHT = 2 * (DEFAULT_CHARACTER.halfHeight + RADIUS);
const HEIGHT = PLAYER_HEIGHT;
const TICK_S = TICK_MS / 1000;
/** Further than any strike: not worth asking about (m). */
const FAR = 5;
/** The steps a gap that may still close is tried in. */
const CLOSING_STEPS = 4;

const found: SwingTarget = {
  distance: 0,
  bearing: 0,
  after: 0,
  height: undefined,
  radius: undefined,
};

/**
 * The nearest of `targets` a strike from `from`, facing `simYaw` (0 faces -Z, + turns left), will
 * land on; null when it will hit nothing. The result is reused by the next call.
 *
 * `closing`: the attacker may still come this much nearer before the blow lands (m); one that needs
 * some of it to hit gets the distance it will have then.
 */
export function aimStrike(
  strike: Strike,
  from: AimBody,
  simYaw: number,
  targets: Iterable<AimTarget>,
  height = HEIGHT,
  closing = 0,
): SwingTarget | null {
  let best: SwingTarget | null = null;
  const shoulderY = from.y + height * DEFAULT_COMBAT.strikeHeightFraction;
  const origin = { x: from.x, y: shoulderY, z: from.z };
  const { reach, hitRadius } = strike as ResolvedAttack;
  for (const t of targets) {
    const dx = t.x - from.x;
    const dz = t.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance > FAR || (best && distance >= found.distance)) continue;
    const box = {
      x: t.x,
      y: t.y,
      z: t.z,
      radius: t.radius ?? RADIUS,
      height: t.height ?? HEIGHT,
    };
    origin.y = strikeHeight({ feetY: from.y, shoulderY, reach, hitRadius }, box);
    const { x, z } = t.truth ?? t;
    const gap = Math.hypot(x - from.x, z - from.z) || 1;
    const steps = closing > 0 ? CLOSING_STEPS : 0;
    let after = -1;
    let nearer = 0;
    for (let k = 0; k <= steps && after < 0; k++) {
      nearer = steps > 0 ? Math.min(gap, (closing * k) / steps) : 0;
      box.x = x - ((x - from.x) / gap) * nearer;
      box.z = z - ((z - from.z) / gap) * nearer;
      for (let i = 0; i < strike.active && after < 0; i++)
        if (sweepStrike(origin, strike as ResolvedAttack, simYaw, i, box, DEFAULT_COMBAT))
          after = i;
    }
    if (after < 0) continue;
    const bearing = Math.atan2(-dx, -dz) - simYaw;
    found.distance = Math.max(0, distance - nearer);
    found.bearing = Math.atan2(Math.sin(bearing), Math.cos(bearing));
    found.after = after * TICK_S;
    found.height = origin.y === shoulderY ? undefined : origin.y - from.y;
    found.radius = t.radius;
    best = found;
  }
  return best;
}
