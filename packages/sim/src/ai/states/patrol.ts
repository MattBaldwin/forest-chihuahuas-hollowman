import {
  arrived,
  goTo,
  noticed,
  withinLeash,
  type AiState,
  type AiView,
  type Brain,
} from '../brain';
import { besieges, isHeldUp, laySiege, startSiege, turnTo } from '../firelight';

/** Back near home: this far past its patrol radius, metres, a returning enemy notices again. */
const HOME_MARGIN = 2;
/** Light in its way home it goes round by this much, metres, trying that side for this long, seconds. */
const DETOUR = 8;
const DETOUR_SECONDS = 3;
/** One without a patrol of its own, called to camp (#51) or finding no spot, wanders this far, metres. */
const WANDERS = 6;

/** Called to camp, it hurries while still this far from it, metres. */
const HURRIES = 30;

/** A spot near home to walk to, or null when it finds none. */
function spotNearHome(b: Brain, v: AiView) {
  const own = b.def.ai.patrolRadius;
  const first = v.walkablePointNear(b, b.home, b.summoned ? Math.max(own, WANDERS) : own);
  // Nowhere there (light it avoids, a tent): a little further out.
  return first ?? v.walkablePointNear(b, b.home, own + WANDERS);
}

/** Whether it is still well outside its patrol round home. */
function farFromHome(b: Brain, v: AiView): boolean {
  const me = v.position(b.eid);
  if (!me) return false;
  const d = Math.hypot(me.x - b.home.x, me.z - b.home.z);
  return d > b.def.ai.patrolRadius + (b.summoned ? HOME_MARGIN : HOME_MARGIN + DETOUR);
}

/** Stopped on its way home: a spot off to one side of it, the other side if that failed just now. */
function wayRound(b: Brain, v: AiView) {
  const me = v.position(b.eid);
  if (!me) return null;
  if (v.tick - b.turnedAt < v.ticks(DETOUR_SECONDS)) b.prowlDir = -b.prowlDir;
  b.turnedAt = v.tick;
  const home = Math.atan2(b.home.z - me.z, b.home.x - me.x);
  for (const by of [1.2, 2, -1.2, -2]) {
    const a = home + by * b.prowlDir;
    const spot = { x: me.x + Math.cos(a) * DETOUR, z: me.z + Math.sin(a) * DETOUR };
    if (v.walkable(b, spot)) return spot;
  }
  return null;
}

/** Stuck on one spot this many times in a row, a patroller gives up the walk it was on. */
const GIVES_UP = 2;

/**
 * Walks to a random spot within its patrol radius of home, then idles there. Returning from its
 * leash, it notices nothing until it is back near home. When a burning camp fire keeps it from its
 * home (#51, #52), it lays siege to it instead (`firelight.ts`).
 */
export const patrol: AiState = {
  name: 'PATROL',
  enter(b, v) {
    b.face = null;
    if (besieges(b, v)) startSiege(b, v);
    else {
      b.besieging = false;
      b.siegeFrom = null;
      goTo(b, spotNearHome(b, v), 'WALK');
    }
  },
  tick(b, v) {
    const siege = besieges(b, v);
    if (b.returning) {
      const me = v.position(b.eid);
      if ((b.summoned || siege) && withinLeash(b, me)) b.returning = false;
      const near = me && Math.hypot(me.x - b.home.x, me.z - b.home.z);
      if (near !== null && near !== undefined && near <= b.def.ai.patrolRadius + HOME_MARGIN) {
        b.returning = false;
      }
    }
    const next = b.returning ? undefined : noticed(b, v);
    if (next) return next;
    if (siege) {
      laySiege(b, v);
      return undefined;
    }
    // The fire has gone out, or it was called off it: on to its home.
    if (b.besieging) {
      b.besieging = false;
      b.siegeFrom = null;
      b.face = null;
      goTo(b, spotNearHome(b, v), 'WALK');
      return undefined;
    }
    const me = v.position(b.eid);
    if (b.summoned && b.goal && me && isHeldUp(b, v, me)) {
      // Something it cannot see past or push aside: from another side.
      b.siegeFrom = null;
      const round = wayRound(b, v) ?? spotNearHome(b, v);
      if (round) turnTo(b, round, 'WALK');
      return undefined;
    }
    if (b.summoned && b.goal) {
      const far = me && Math.hypot(me.x - b.home.x, me.z - b.home.z) > HURRIES;
      b.pace = far ? 'RUN' : 'WALK';
    }
    if ((b.returning || b.summoned) && (b.blocked || arrived(b, v)) && farFromHome(b, v)) {
      // Light it avoids lies across its way home: round that, not standing before it (#394).
      const to = b.blocked ? wayRound(b, v) : spotNearHome(b, v);
      if (to) {
        turnTo(b, to, 'WALK');
        return undefined;
      }
    }
    // What holds it is not on its map, so a new path only leads back into it: somewhere else instead.
    if (b.stuckTimes >= GIVES_UP) return 'IDLE';
    if (!b.goal || b.blocked || arrived(b, v)) return 'IDLE';
    return undefined;
  },
};
