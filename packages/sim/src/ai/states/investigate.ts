import { arrived, goTo, mostAware, type AiState } from '../brain';

/**
 * Goes to where something was last noticed and looks around there. A hunter that grows alert on
 * the way gives chase; one that finds nothing goes back to patrolling.
 */
export const investigate: AiState = {
  name: 'INVESTIGATE',
  enter(b) {
    goTo(b, b.lastKnown, 'WALK');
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
      const moved = Math.hypot(b.lastKnown.x - b.goal.x, b.lastKnown.z - b.goal.z);
      if (moved > 2) goTo(b, b.lastKnown, 'WALK');
    }
    if (b.until === Number.POSITIVE_INFINITY && (!b.goal || b.blocked || arrived(b, v))) {
      goTo(b, null, 'STOP');
      b.face = b.lastKnown;
      b.until = v.tick + v.ticks(v.config.searchSeconds);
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
