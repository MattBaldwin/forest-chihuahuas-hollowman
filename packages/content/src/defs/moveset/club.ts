import MovesetType from '../../types/moveset';

/** A one-handed bludgeon swung in a short arc (stick, club). */
export default MovesetType.define({
  id: 'moveset.club',
  damageType: 'PHYSICAL',
  strikes: 'WOOD',
  hitRadius: 0.2,
  // Forehand, backhand, and an overhead that ends the chain (#310).
  light: {
    windupMs: 100,
    activeMs: 100,
    recoveryMs: 300,
    damageMultiplier: 1,
    staminaCost: 10,
    arcDegrees: 90,
    knockback: 0.12,
    // The finisher's push leaves the target out of reach: the next chain's opener closes in again.
    stepIn: 0.8,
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
      knockback: 0.35,
      // Only when the target is at the edge of its reach: a blow lands with the stick, not the tip.
      stepIn: 0.4,
      // A bent elbow: from further off it would be drawn short of what it hits. The step makes it up.
      reachLess: 0.2,
      sweep: 'LEFT_TO_RIGHT',
      motion: 'backhand',
      chainAfterMs: 100,
      blockAfterMs: 100,
    },
    {
      windupMs: 250,
      activeMs: 100,
      recoveryMs: 350,
      damageMultiplier: 1.6,
      staminaCost: 14,
      arcDegrees: 20,
      hitStaggerMs: 250,
      knockback: 0.9,
      // It closes in on whoever the blows before drove back.
      stepIn: 1,
      sweep: 'RIGHT_TO_LEFT',
      motion: 'overhead',
      chainAfterMs: 250,
      dodgeAfterMs: 50,
      blockAfterMs: 150,
      moveAfterMs: 250,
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
    // The roundhouse gives ground like the backhand: a light body flies (#486, Rattlers).
    knockback: 0.35,
    sweep: 'RIGHT_TO_LEFT',
    motion: 'roundhouse',
  },
});
