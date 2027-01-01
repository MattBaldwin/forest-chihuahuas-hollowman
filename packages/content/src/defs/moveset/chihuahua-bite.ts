import MovesetType from '../../types/moveset';

/**
 * A chihuahua's bite (#465): the bare-hands timings, with a longer reach. Its body's REACH (0.35 m)
 * is short for something that bites from low down; at the edge of it the bite only missed, and a
 * crew member waited out its pause before the next (traced in sim). The hit radius adds 0.2 m.
 * Bare hands keep `moveset.unarmed`.
 */
export default MovesetType.define({
  id: 'moveset.chihuahua-bite',
  damageType: 'PHYSICAL',
  strikes: 'TEETH',
  hitRadius: 0.45,
  light: {
    windupMs: 150,
    activeMs: 100,
    recoveryMs: 200,
    damageMultiplier: 1,
    staminaCost: 8,
    arcDegrees: 30,
    lungeMax: 0.8,
    leadMaxMs: 200,
    turnMaxDegrees: 60,
  },
  heavy: {
    windupMs: 400,
    activeMs: 100,
    recoveryMs: 350,
    damageMultiplier: 2.2,
    staminaCost: 18,
    arcDegrees: 20,
    hitStaggerMs: 250,
    lungeMax: 1.7,
    leadMaxMs: 300,
    turnMaxDegrees: 60,
  },
});
