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
  spread: 60,
  within: 12,
  whenLit: true,
  beatMs: 900,
  firstOnly: true,
  weight: 1,
});
