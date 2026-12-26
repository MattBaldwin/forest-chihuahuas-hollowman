import { INPUT_BUTTON } from '@fch/protocol';
import type { AiState } from '../brain';
import { insideFire } from './perch';

/** How high above its target's feet a diving flier strikes from, metres: at the face. */
export const STRIKE_HEIGHT = 1.1;

/**
 * A flier (#47) drops at its target, straight and fast, following it as it moves. In reach it
 * stabs once (the combat core decides whether it lands, and a block stops it as any blow), then
 * climbs away. A dive that cannot strike in time gives up and climbs.
 */
export const dive: AiState = {
  name: 'DIVE',
  enter(b, v) {
    b.struck = false;
    b.diveUntil = v.tick + v.ticks(b.def.flight?.diveTimeoutSeconds ?? 3);
    if (b.target !== null) v.announceDive(b, b.target);
  },
  tick(b, v) {
    const flight = b.def.flight;
    const target = b.target;
    if (!flight || target === null || !v.targetable(target)) return 'RETREAT';
    const at = v.position(target);
    if (!at) return 'RETREAT';
    b.face = { x: at.x, z: at.z };
    if (b.struck) {
      // Holds still through its stab, then is gone.
      b.flyTo = null;
      return v.free(b.eid) && !b.attacking ? 'RETREAT' : undefined;
    }
    if (v.tick >= b.diveUntil) return 'RETREAT';
    // Its target reached the fire (#52): it pulls up.
    if (insideFire(b, v, at)) return 'RETREAT';
    b.flyTo = { x: at.x, y: at.y + STRIKE_HEIGHT, z: at.z };
    b.flySpeed = flight.diveSpeed;
    const me = v.position(b.eid);
    const level = me !== null && Math.abs(me.y - (at.y + STRIKE_HEIGHT)) <= 0.6;
    if (
      level &&
      v.toBody(b.eid, target) <= v.attackReach(b) &&
      v.free(b.eid) &&
      v.mayStrike(b, target)
    ) {
      b.buttons = INPUT_BUTTON.ATTACK_LIGHT;
      b.struck = true;
      b.flyTo = null;
    }
    return undefined;
  },
};
