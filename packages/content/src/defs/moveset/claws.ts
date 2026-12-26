import MovesetType from '../../types/moveset';

/**
 * A person-sized creature's claws (#310: the Hollowed). The player reads the arm going back and has
 * time to act: the light rake takes half a second to come, the heavy one, both steps and from
 * above, well over that.
 */
export default MovesetType.define({
  id: 'moveset.claws',
  damageType: 'PHYSICAL',
  hitRadius: 0.25,
  light: {
    windupMs: 500,
    activeMs: 100,
    recoveryMs: 350,
    damageMultiplier: 1,
    staminaCost: 8,
    arcDegrees: 60,
    sweep: 'RIGHT_TO_LEFT',
    motion: 'forehand',
  },
  heavy: {
    windupMs: 750,
    activeMs: 100,
    recoveryMs: 500,
    damageMultiplier: 2.2,
    staminaCost: 18,
    arcDegrees: 20,
    hitStaggerMs: 250,
    motion: 'overhead',
  },
});
