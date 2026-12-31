import MovesetType from '../../types/moveset';

/** Bare fists: quick and cheap, weak. Also used by main-hand items without a moveset. */
export default MovesetType.define({
  id: 'moveset.unarmed',
  damageType: 'PHYSICAL',
  hitRadius: 0.25,
  severs: false,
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
