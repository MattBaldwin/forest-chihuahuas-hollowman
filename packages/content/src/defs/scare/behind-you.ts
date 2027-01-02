import ScareType from '../../types/scare';

/**
 * Behind you (#491): a branch snaps behind the player and one is running at them, 8 to 10 m off.
 * Put behind them, out of their sight (the camera's too), it sets off at once: its scream is the
 * warning, and it never runs so soon that its first swing could come unfairly. Numbers are agent's
 * choice.
 */
export default ScareType.define({
  id: 'scare.behind-you',
  enemy: 'enemy.hollowed',
  waits: 'IN_THE_OPEN',
  phases: ['DAY', 'DUSK', 'NIGHT'],
  ahead: [-10, -8],
  aside: [0, 3],
  within: 12,
  beatMs: 0,
  // Out of sight by nature, so it is heard first (its scream, from where it stands), and its first
  // blow comes no sooner than 1.2 s after that, by night too (#505).
  fairMs: 1200,
  weight: 1,
});
