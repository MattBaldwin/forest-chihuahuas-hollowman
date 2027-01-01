import MovesetType from '../../types/moveset';

/** Something heavy held in the fist and brought down hard (a rock). */
export default MovesetType.define({
  id: 'moveset.hand-stone',
  damageType: 'PHYSICAL',
  strikes: 'STONE',
  hitRadius: 0.25,
  light: {
    windupMs: 200,
    activeMs: 100,
    recoveryMs: 300,
    damageMultiplier: 1,
    staminaCost: 10,
    arcDegrees: 30,
    motion: 'slam',
  },
  // The same blow by its numbers, from the side.
  chain: [
    {
      windupMs: 200,
      activeMs: 100,
      recoveryMs: 300,
      damageMultiplier: 1,
      staminaCost: 10,
      arcDegrees: 30,
      motion: 'hook',
    },
  ],
  heavy: {
    windupMs: 500,
    activeMs: 100,
    recoveryMs: 450,
    damageMultiplier: 2,
    staminaCost: 22,
    arcDegrees: 10,
    hitStaggerMs: 350,
    motion: 'overhand',
  },
});
