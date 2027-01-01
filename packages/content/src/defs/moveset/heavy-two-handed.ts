import MovesetType from '../../types/moveset';

/** A slow, wide two-handed swing (splitting maul, axe). */
export default MovesetType.define({
  id: 'moveset.heavy-two-handed',
  damageType: 'PHYSICAL',
  strikes: 'HEAVY',
  hitRadius: 0.3,
  light: {
    windupMs: 400,
    activeMs: 150,
    recoveryMs: 450,
    damageMultiplier: 1,
    staminaCost: 18,
    arcDegrees: 90,
    hitStaggerMs: 150,
  },
  heavy: {
    windupMs: 750,
    activeMs: 150,
    recoveryMs: 650,
    damageMultiplier: 1.8,
    staminaCost: 32,
    arcDegrees: 120,
    hitStaggerMs: 600,
  },
});
