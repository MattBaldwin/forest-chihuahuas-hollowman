import { goTo, noticed, type AiState } from '../brain';

/** Stands and looks about for a while, then patrols (if it has a patrol). */
export const idle: AiState = {
  name: 'IDLE',
  enter(b, v) {
    goTo(b, null, 'STOP');
    const [lo, hi] = v.config.idleSeconds;
    b.until = v.tick + v.ticks(lo + v.rng.next() * (hi - lo));
  },
  tick(b, v) {
    const next = noticed(b, v);
    if (next) return next;
    if (v.tick >= b.until && b.def.ai.patrolRadius > 0) return 'PATROL';
    return undefined;
  },
};
