import type { AiState } from '../brain';
import { nextPerch, PERCH_REACHED } from './perch';

/**
 * A flier (#47) climbs back into the canopy after a dive (or away from light, a fright or a
 * blow): to another perch if there is one, and rests there before it dives again.
 */
export const retreat: AiState = {
  name: 'RETREAT',
  enter(b, v) {
    b.target = null;
    b.face = null;
    nextPerch(b, v);
    b.diveReadyAt = v.tick + v.ticks(b.def.flight?.diveCooldownSeconds ?? 6);
  },
  tick(b, v) {
    const flight = b.def.flight;
    if (!flight || !b.perch) return 'PERCH';
    const me = v.position(b.eid);
    if (!me) return undefined;
    b.flyTo = b.perch;
    b.flySpeed = flight.climbSpeed;
    const there = Math.hypot(me.x - b.perch.x, me.y - b.perch.y, me.z - b.perch.z);
    return there <= PERCH_REACHED ? 'PERCH' : undefined;
  },
};
