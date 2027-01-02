import { arrived, goTo, type AiState } from '../brain';

/**
 * A beam on it (#486: `light.beams`): it flinches aside, out of the beam's way, for a moment, then
 * takes up what it was after again, from outside the beam.
 */
export const flinch: AiState = {
  name: 'FLINCH',
  enter(b) {
    b.face = null;
    goTo(b, b.flinchTo ?? null, b.flinchTo ? 'RUN' : 'STOP');
  },
  tick(b, v) {
    if (v.tick < b.until && !(b.flinchTo && arrived(b, v))) return undefined;
    b.flinchTo = null;
    return b.target !== null && v.targetable(b.target) ? 'CHASE' : 'IDLE';
  },
};
