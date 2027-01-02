import ScareType from '../../types/scare';

/**
 * The first one (#491): the first Hollowed of a new game stands still with its back to the player,
 * off the way ahead, put where they cannot see it yet (behind trees, or past where they can see).
 * At about 12 m, or when light touches it, its head turns, a beat of silence, then it screams and
 * runs. Numbers are agent's choice.
 */
export default ScareType.define({
  id: 'scare.first-one',
  enemy: 'enemy.hollowed',
  waits: 'IN_THE_OPEN',
  phases: ['DAY', 'DUSK', 'NIGHT'],
  // Anywhere in front (±60°), 22 to 45 m off: the playable's place is only ~66 × 98 m (#505).
  ahead: [22, 45],
  // Within the upright phone's picture (about 16 degrees either side of the look, #505), and it sets
  // off only once it has been in it: a blow from outside the picture is unfair, not frightening.
  // Narrow enough that, as they walk on the way they look, it is still in the picture at 12 m
  // (at most about 3.9 m to the side; the picture's 14 degrees from 5.5 m behind the eyes allow
  // 4.2 m there).
  spread: 5,
  // From up to 18 m once it has been 0.3 s in the picture (#505: 12 m was the bottleneck; the
  // owner asked for more of the run).
  within: 18,
  whenLit: true,
  beatMs: 900,
  picture: { halfAngle: 14, holdMs: 300 },
  firstOnly: true,
  weight: 1,
});
