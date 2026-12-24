import { arrived, goTo, noticed, type AiState } from '../brain';

/** Walks to a random spot within its patrol radius of home, then idles there. */
export const patrol: AiState = {
  name: 'PATROL',
  enter(b, v) {
    goTo(b, v.walkablePointNear(b, b.home, b.def.ai.patrolRadius), 'WALK');
  },
  tick(b, v) {
    const next = noticed(b, v);
    if (next) return next;
    if (!b.goal || b.blocked || arrived(b, v)) return 'IDLE';
    return undefined;
  },
};
