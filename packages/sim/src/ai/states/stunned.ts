import { goTo, type AiState } from '../brain';

/** Light has it reeling: it neither moves nor acts until the stun wears off. */
export const stunned: AiState = {
  name: 'STUNNED',
  enter(b) {
    goTo(b, null, 'STOP');
    b.face = null;
  },
  tick(b, v) {
    if (v.tick < b.until) return undefined;
    return b.target !== null && v.targetable(b.target) ? 'CHASE' : 'IDLE';
  },
};
