import MovesetType from '../../types/moveset';

/** The long, slow sweep of something far bigger than a person (#310: Bark Skins). */
export default MovesetType.define({
  id: 'moveset.great-claws',
  damageType: 'PHYSICAL',
  strikes: 'CLAWS',
  hitRadius: 0.25,
  light: {
    windupMs: 600,
    activeMs: 100,
    recoveryMs: 400,
    damageMultiplier: 1,
    staminaCost: 8,
    arcDegrees: 60,
    lungeMax: 0.8,
    leadMaxMs: 200,
    turnMaxDegrees: 60,
    sweep: 'RIGHT_TO_LEFT',
    motion: 'forehand',
  },
  heavy: {
    windupMs: 900,
    activeMs: 100,
    recoveryMs: 600,
    damageMultiplier: 2.2,
    staminaCost: 18,
    arcDegrees: 20,
    lungeMax: 1.7,
    leadMaxMs: 300,
    turnMaxDegrees: 60,
    hitStaggerMs: 250,
    motion: 'overhead',
  },
});
