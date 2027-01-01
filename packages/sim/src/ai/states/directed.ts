import { goTo, type AiState } from '../brain';

/**
 * Goes where its directive says, at its pace, and faces where it says (#485: a building's stalker,
 * directed by the building's rules). Without a directive it idles.
 */
export const directed: AiState = {
  name: 'DIRECTED',
  tick(b) {
    const d = b.directive;
    if (!d) {
      b.face = null;
      return 'IDLE';
    }
    goTo(b, d.goal, d.goal ? d.pace : 'STOP');
    b.face = d.face;
    return undefined;
  },
};
