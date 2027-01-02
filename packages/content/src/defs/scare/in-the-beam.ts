import ScareType from '../../types/scare';

/**
 * In the beam (#491), at night: one stands still off the way ahead, out of sight, until the
 * flashlight's beam falls on it or they come close. It turns into the light, a beat, then screams
 * and runs. Numbers are agent's choice.
 */
export default ScareType.define({
  id: 'scare.in-the-beam',
  enemy: 'enemy.hollowed',
  waits: 'IN_THE_OPEN',
  phases: ['NIGHT'],
  // Beside them, level or a little behind, about 8 to 9 m off: out of their view (60° either
  // side, from their eyes and the camera behind them), where the beam lights it past its 0.5 once
  // they turn that way (within ~9.7 m). Anywhere the beam could reach first would already be in
  // view, and a scare is never put in view.
  ahead: [-2, 0],
  aside: [7.8, 9],
  within: 7,
  whenLit: true,
  beatMs: 700,
  weight: 1,
});
