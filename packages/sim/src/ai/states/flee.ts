import { arrived, goTo, type AiState, type AiView, type Brain } from '../brain';

/**
 * Runs from what it fears (a threat when badly hurt, or light it avoids) to a walkable spot the
 * far side, then settles once it is far enough.
 *
 * #393: something its map does not know can stand in the way (the wood's closed edge, a wall),
 * and running at it again and again it stood in flight for minutes. Now it checks its flight
 * gains ground: when it does not, it turns, an eighth of a turn at a time either side of straight
 * away, to a spot that still puts ground between it and the threat. With no way left it is
 * cornered: it stops fleeing for a while instead of standing still in flight.
 */
export const flee: AiState = {
  name: 'FLEE',
  enter(b, v) {
    b.face = null;
    b.fleeTry = 0;
    startCheck(b, v);
    if (!pickRefuge(b, v)) goTo(b, null, 'STOP');
  },
  tick(b, v) {
    const me = v.position(b.eid);
    const from = b.fleeFrom;
    if (!me || !from) return 'IDLE';
    const away = Math.hypot(me.x - from.x, me.z - from.z);
    if (away >= v.config.fleeDistance && b.lit < lightLimit(b)) {
      b.fleeFrom = null;
      b.target = null;
      b.awareness.clear();
      return 'IDLE';
    }
    let pick = !b.goal || b.blocked;
    if (b.goal && arrived(b, v)) {
      // Got there: on from there, straight away again.
      b.fleeTry = 0;
      pick = true;
    }
    if (v.tick >= b.fleeCheckAt) {
      // No ground gained this way: the next way round.
      if (away < b.fleeCheckAway + GAINS) {
        b.fleeTry++;
        pick = true;
      }
      startCheck(b, v);
    }
    if (!pick || pickRefuge(b, v)) return undefined;
    b.fleeFrom = null;
    b.fleeAgainAt = v.tick + v.ticks(CORNERED_SECONDS);
    goTo(b, null, 'STOP');
    return 'IDLE';
  },
};

/** Ways round straight away from the threat, in eighths of a turn, in the order tried. */
const FAN = [0, 1, -1, 2, -2, 3, -3] as const;
/** A refuge must put at least this much more ground between it and the threat, metres. */
const REFUGE_GAIN = 2;
/** Its flight must gain this much ground on the threat ... */
const GAINS = 0.5;
/** ... every this many seconds, or it tries the next way. */
const CHECK_SECONDS = 1;
/** Cornered, it does not flee again for this long, seconds. */
const CORNERED_SECONDS = 6;

/** The light level it flees from (AVOID), or above any level (other responses). */
function lightLimit(b: Brain): number {
  return b.def.light.kind === 'AVOID' ? b.def.light.threshold : Number.POSITIVE_INFINITY;
}

function startCheck(b: Brain, v: AiView): void {
  const me = v.position(b.eid);
  const from = b.fleeFrom;
  b.fleeCheckAt = v.tick + v.ticks(CHECK_SECONDS);
  b.fleeCheckAway = me && from ? Math.hypot(me.x - from.x, me.z - from.z) : 0;
}

/** Sends it to a refuge from `b.fleeTry` on round the fan; false when no way is left. */
function pickRefuge(b: Brain, v: AiView): boolean {
  const me = v.position(b.eid);
  const from = b.fleeFrom;
  if (!me || !from) return false;
  let dx = me.x - from.x;
  let dz = me.z - from.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) {
    const a = v.rng.next() * 2 * Math.PI;
    dx = Math.cos(a);
    dz = Math.sin(a);
  } else {
    dx /= len;
    dz /= len;
  }
  const straight = Math.atan2(dz, dx);
  const reach = v.config.fleeDistance * 0.6;
  for (let i = b.fleeTry; i < FAN.length; i++) {
    const a = straight + (FAN[i]! * Math.PI) / 4;
    const toward = { x: me.x + Math.cos(a) * reach, z: me.z + Math.sin(a) * reach };
    // No walkable spot out of the light there: it runs that way all the same, as it always did.
    const spot = v.walkablePointNear(b, toward, 4) ?? toward;
    if (Math.hypot(spot.x - from.x, spot.z - from.z) < len + REFUGE_GAIN) continue;
    b.fleeTry = i;
    goTo(b, spot, 'RUN');
    return true;
  }
  return false;
}
