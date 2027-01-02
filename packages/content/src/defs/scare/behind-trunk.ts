import ScareType from '../../types/scare';

/**
 * From behind the trunk (#491): one waits behind a thick tree beside the way and bursts out 5 to
 * 7 m ahead of the player and to the side. Numbers are agent's choice.
 */
export default ScareType.define({
  id: 'scare.behind-trunk',
  enemy: 'enemy.hollowed',
  waits: 'BEHIND_COVER',
  phases: ['DAY', 'DUSK', 'NIGHT'],
  ahead: [12, 30],
  aside: [2, 6],
  within: 6.5,
  beatMs: 0,
  weight: 1,
});
