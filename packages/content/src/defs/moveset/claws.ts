import MovesetType from '../../types/moveset';

/**
 * A person-sized creature's claws (#310: the Hollowed). The player reads the arm going back and has
 * time to act: the light rake takes half a second to come, the heavy one, both steps and from
 * above, a good deal longer (much longer, and a walk would take a player out from under it).
 */
export default MovesetType.define({
  id: 'moveset.claws',
  damageType: 'PHYSICAL',
  strikes: 'CLAWS',
  hitRadius: 0.25,
  light: {
    windupMs: 500,
    activeMs: 100,
    recoveryMs: 350,
    damageMultiplier: 1,
    staminaCost: 8,
    arcDegrees: 60,
    lungeMax: 2.1,
    leadMaxMs: 200,
    turnMaxDegrees: 60,
    sweep: 'RIGHT_TO_LEFT',
    motion: 'forehand',
  },
  heavy: {
    windupMs: 650,
    activeMs: 100,
    recoveryMs: 600,
    damageMultiplier: 2.2,
    staminaCost: 18,
    arcDegrees: 20,
    lungeMax: 2.6,
    leadMaxMs: 300,
    turnMaxDegrees: 60,
    hitStaggerMs: 250,
    motion: 'overhead',
  },
});
