import { INPUT_BUTTON } from '@fch/protocol';
import { goTo, type AiState } from '../brain';

/** It fights on at a target this much further off than its reach; and one that cannot step. */
const SLACK = 1.25;
const HELD_SLACK = 1.1;

/**
 * In reach: faces the target and swings, light or heavy by its share, with a pause after each
 * attack. The combat core decides whether a swing lands; the AI only presses its buttons.
 */
export const attack: AiState = {
  name: 'ATTACK',
  enter(b) {
    goTo(b, null, 'STOP');
  },
  tick(b, v) {
    const target = b.target;
    if (target === null || !v.targetable(target)) {
      b.target = null;
      b.face = null;
      return 'IDLE';
    }
    const at = v.position(target);
    if (!at) return 'IDLE';
    b.face = { x: at.x, z: at.z };
    // Out of reach (with a little slack, so it does not flicker at the edge): close in again. One
    // held where it stands has no step to make up for that: it would strike the air (#372).
    const slack = b.watched ? HELD_SLACK : SLACK;
    if (v.toBody(b.eid, target) > v.attackReach(b) * slack && v.free(b.eid)) return 'CHASE';
    // The turn has passed to another (#372): back out of its way.
    if (b.turn !== target && v.free(b.eid) && !b.attacking && !b.watched) return 'CHASE';
    if (
      v.tick >= b.attackReadyAt &&
      v.free(b.eid) &&
      !b.attacking &&
      b.turn === target &&
      v.mayStrike(b, target)
    ) {
      b.turnUntil = v.tick;
      b.buttons =
        v.rng.next() < b.def.ai.heavyAttackShare
          ? INPUT_BUTTON.ATTACK_HEAVY
          : INPUT_BUTTON.ATTACK_LIGHT;
    }
    return undefined;
  },
};
