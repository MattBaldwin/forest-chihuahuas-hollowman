import { goTo, type AiState } from '../brain';

/**
 * Runs at its target: at it while it is seen, otherwise to where it was last known. Attacks once
 * in range; gives up past its leash or once the trail goes cold, and never chases a target it may
 * not (#42 decides who is down, through `targetable`).
 */
export const chase: AiState = {
  name: 'CHASE',
  tick(b, v) {
    const target = b.target;
    if (target === null || !v.targetable(target)) {
      b.target = null;
      return b.lastKnown ? 'INVESTIGATE' : 'IDLE';
    }
    const me = v.position(b.eid);
    if (!me) return undefined;
    if (Math.hypot(me.x - b.home.x, me.z - b.home.z) > b.def.ai.leashRadius) {
      b.awareness.clear();
      b.target = null;
      b.lastKnown = null;
      b.returning = true;
      goTo(b, b.home, 'WALK');
      return 'PATROL';
    }
    const memory = v.ticks(b.def.perception.memorySeconds);
    if (v.tick - b.seenAt > memory) return 'INVESTIGATE';
    if (v.toBody(b.eid, target) <= v.attackReach(b)) return 'ATTACK';
    // Seen this perception: run at it; heard or lost for a moment: to where it was.
    const at = v.tick - b.seenAt <= v.config.perceptionEveryTicks ? v.position(target) : null;
    goTo(b, at ? { x: at.x, z: at.z } : b.lastKnown, 'RUN');
    b.face = null;
    return undefined;
  },
};
