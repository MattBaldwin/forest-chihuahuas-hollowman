import MovesetType from '../../types/moveset';

/** A one-handed bludgeon swung in a short arc (stick, club). */
export default MovesetType.define({
  id: 'moveset.club',
  damageType: 'PHYSICAL',
  hitRadius: 0.2,
  // Forehand, backhand, and an overhead that ends the chain (#310).
  light: {
    windupMs: 200,
    activeMs: 100,
    recoveryMs: 300,
    damageMultiplier: 1,
    staminaCost: 10,
    arcDegrees: 90,
    sweep: 'RIGHT_TO_LEFT',
    motion: 'forehand',
    chainAfterMs: 100,
    blockAfterMs: 100,
  },
  chain: [
    {
      windupMs: 150,
      activeMs: 100,
      recoveryMs: 300,
      damageMultiplier: 1,
      staminaCost: 10,
      arcDegrees: 90,
      sweep: 'LEFT_TO_RIGHT',
      motion: 'backhand',
      chainAfterMs: 100,
      blockAfterMs: 100,
    },
    {
      windupMs: 250,
      activeMs: 100,
      recoveryMs: 450,
      damageMultiplier: 1.6,
      staminaCost: 14,
      arcDegrees: 20,
      hitStaggerMs: 250,
      sweep: 'RIGHT_TO_LEFT',
      motion: 'overhead',
      chainAfterMs: 300,
      dodgeAfterMs: 100,
      blockAfterMs: 250,
    },
  ],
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
