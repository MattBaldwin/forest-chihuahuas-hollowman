import { arrived, goTo, mostAware, type AiState } from '../brain';
import { asNearAs, besieges, isHeldUp } from '../firelight';

/** Laying siege to a camp fire, it looks around this long, seconds. */
const GLANCE_SECONDS = 1;

/**
 * Goes to where something was last noticed and looks around there. A hunter that grows alert on
 * the way gives chase; one that finds nothing goes back to patrolling.
 */
export const investigate: AiState = {
  name: 'INVESTIGATE',
  enter(b, v) {
    goTo(b, asNearAs(b, v, b.lastKnown), 'WALK');
    b.siegeFrom = null;
    b.until = Number.POSITIVE_INFINITY;
  },
  tick(b, v) {
    const top = mostAware(b, v);
    if (top && top.awareness >= v.config.alertAwareness && b.def.ai.temperament === 'HUNTER') {
      b.target = top.eid;
      return 'CHASE';
    }
    // Follow fresher news.
    if (b.lastKnown && b.goal && b.lastKnownAt > b.enteredAt) {
      const to = asNearAs(b, v, b.lastKnown) ?? b.lastKnown;
      if (Math.hypot(to.x - b.goal.x, to.z - b.goal.z) > 2) goTo(b, to, 'WALK');
    }
    const me = v.position(b.eid);
    const heldUp = b.summoned && !!me && isHeldUp(b, v, me);
    if (b.until === Number.POSITIVE_INFINITY && (!b.goal || b.blocked || heldUp || arrived(b, v))) {
      const stopped = b.summoned && (b.blocked || heldUp);
      goTo(b, null, 'STOP');
      b.face = b.lastKnown;
      // Before a burning camp fire it only glances about, and prowls on (#394).
      if (stopped) b.turnedAt = v.tick;
      const glances = stopped || besieges(b, v);
      b.until = v.tick + v.ticks(glances ? GLANCE_SECONDS : v.config.searchSeconds);
    }
    if (v.tick >= b.until) {
      b.lastKnown = null;
      b.target = null;
      b.face = null;
      return 'PATROL';
    }
    return undefined;
  },
};
