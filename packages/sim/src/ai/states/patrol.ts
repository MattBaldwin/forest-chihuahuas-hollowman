import { arrived, goTo, noticed, type AiState } from '../brain';

/** Back near home: this far past its patrol radius, metres, a returning enemy notices again. */
const HOME_MARGIN = 2;

/** Stuck on one spot this many times in a row, a patroller gives up the walk it was on. */
const GIVES_UP = 2;

/**
 * Walks to a random spot within its patrol radius of home, then idles there. Returning from its
 * leash, it notices nothing until it is back near home.
 */
export const patrol: AiState = {
  name: 'PATROL',
  enter(b, v) {
    goTo(b, v.walkablePointNear(b, b.home, b.def.ai.patrolRadius), 'WALK');
  },
  tick(b, v) {
    if (b.returning) {
      const me = v.position(b.eid);
      const near = me && Math.hypot(me.x - b.home.x, me.z - b.home.z);
      if (near !== null && near !== undefined && near <= b.def.ai.patrolRadius + HOME_MARGIN) {
        b.returning = false;
      }
    }
    const next = b.returning ? undefined : noticed(b, v);
    if (next) return next;
    // What holds it is not on its map, so a new path only leads back into it: somewhere else instead.
    if (b.stuckTimes >= GIVES_UP) return 'IDLE';
    if (!b.goal || b.blocked || arrived(b, v)) return 'IDLE';
    return undefined;
  },
};
