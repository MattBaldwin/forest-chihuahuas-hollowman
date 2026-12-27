import EnemyType from '../../types/enemy';

/**
 * Playable build 1 only (#393, combat lane's numbers): the day's visitor, a Hollowed that a
 * beginner who only taps Attack with bare hands beats at 3–4 fps, ending at about half health. The
 * night wave keeps `enemy.hollowed`. Otherwise a copy of it:
 *
 * The Hollowed (#46; bible → Minions: "shamble, then sprint"): former campers, emptied out. The
 * lowest tier and the most common. Unaware, one shambles slower than a person walks; the moment it
 * notices someone it sprints, and calls the others nearby, who sprint too: a pack turning all at
 * once is the scare. Its sprint beats a player's walk but not their sprint, so running works while
 * stamina lasts. A flashlight in the face stops it for a moment (bible → "Light and fire are
 * weapons"). Full gore, dismemberment included (art direction: once-human minions).
 *
 * Every number is agent's choice for the balance pass.
 */
export default EnemyType.define({
  id: 'enemy.hollowed-straggler',
  name: 'Hollowed',
  model: 'models/enemies/hollowed',
  healthMax: 20,
  stats: { DAMAGE: 8 },
  moveset: 'moveset.claws',
  xpTier: 1,
  goreProfile: 'gore-profile.flesh',
  walkSpeed: 1.0,
  runSpeed: 5.6,
  // A minion of the Hollowman: no firelight (#52).
  fearsFire: true,
  ai: {
    temperament: 'HUNTER',
    patrolRadius: 8,
    leashRadius: 40,
    heavyAttackShare: 0.15,
    attackCooldownMs: 1300,
    alertRadius: 14,
  },
  perception: {
    sightRange: 22,
    sightHalfAngleDegrees: 70,
    awarenessRise: 2,
  },
  light: { kind: 'STUNNED_BY', threshold: 0.5, stunMs: 1500, cooldownMs: 4000 },
});
