import MovesetType from '../../types/moveset';

/** A one-handed bludgeon swung in a short arc (stick, club). */
export default MovesetType.define({
  id: 'moveset.club',
  damageType: 'PHYSICAL',
  hitRadius: 0.2,
  light: {
    windupMs: 200,
    activeMs: 100,
    recoveryMs: 250,
    damageMultiplier: 1,
    staminaCost: 10,
    arcDegrees: 70,
  },
  heavy: {
    windupMs: 450,
    activeMs: 150,
    recoveryMs: 450,
    damageMultiplier: 1.8,
    staminaCost: 22,
    arcDegrees: 100,
    hitStaggerMs: 300,
  },
});
