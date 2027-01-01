import { goTo, type AiState } from '../brain';

/**
 * The strong kind in the firelight (#482, `entersFirelight`; the runtime's `breaches` pass moves
 * it from stage to stage). Announced, it stands at the edge of the light facing whoever it is
 * after; its one blow struck, it runs out of the light by the shortest way. In between it is in
 * `CHASE`, after them, in the light.
 */
export const breach: AiState = {
  name: 'BREACH',
  enter(b) {
    const on = b.breach;
    if (!on || on.stage === 'ANNOUNCE') goTo(b, null, 'STOP');
    else if (on.out) goTo(b, { x: on.out.x, z: on.out.z }, 'RUN');
  },
  tick(b, v) {
    const on = b.breach;
    if (!on) return b.target !== null ? 'CHASE' : 'IDLE';
    if (on.stage === 'ANNOUNCE') {
      goTo(b, null, 'STOP');
      const there = v.position(on.target);
      b.face = there ? { x: there.x, z: there.z } : null;
      return undefined;
    }
    if (on.stage === 'OUT' && on.out) {
      b.face = null;
      if (!b.goal || b.blocked) goTo(b, { x: on.out.x, z: on.out.z }, 'RUN');
      return undefined;
    }
    return 'CHASE';
  },
};
