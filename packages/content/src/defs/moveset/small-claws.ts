import MovesetType from '../../types/moveset';

/** The quick scratch of something small that comes in numbers (#310: Rattlers). */
export default MovesetType.define({
  id: 'moveset.small-claws',
  damageType: 'PHYSICAL',
  strikes: 'CLAWS',
  hitRadius: 0.25,
  light: {
    windupMs: 350,
    activeMs: 100,
    recoveryMs: 250,
    damageMultiplier: 1,
    staminaCost: 8,
    arcDegrees: 60,
    lungeMax: 1.6,
    lungeTo: 0.28,
    leadMaxMs: 200,
    turnMaxDegrees: 60,
    sweep: 'RIGHT_TO_LEFT',
    motion: 'forehand',
  },
  heavy: {
    windupMs: 550,
    activeMs: 100,
    recoveryMs: 400,
    damageMultiplier: 2.2,
    staminaCost: 18,
    arcDegrees: 20,
    lungeMax: 2.3,
    lungeTo: 0.28,
    leadMaxMs: 300,
    turnMaxDegrees: 60,
    hitStaggerMs: 250,
    motion: 'overhead',
  },
});
