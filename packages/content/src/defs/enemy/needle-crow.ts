import EnemyType from '../../types/enemy';

/**
 * Needle Crows (#47; bible → Minions: "drop from the canopy"): crows with beaks like knitting
 * needles. One sits in the crowns above a trail, drops on whoever walks beneath, stabs once and is
 * back up among the branches before you can swing: the "something falls in front of the camera"
 * enemy. Out of a melee weapon's reach except in the dive. Shy of firelight, as every minion is.
 *
 * Every number is agent's choice for the balance pass.
 */
export default EnemyType.define({
  id: 'enemy.needle-crow',
  name: 'Needle Crow',
  model: 'models/enemies/needle-crow',
  healthMax: 12,
  stats: { DAMAGE: 6, REACH: 0.5 },
  xpTier: 1,
  goreProfile: 'gore-profile.splinter',
  body: { radius: 0.2, height: 0.35 },
  walkSpeed: 1.0,
  runSpeed: 6,
  flight: {
    perchTag: 'crow',
    perchRadius: 30,
    hoverHeight: 8,
    flySpeed: 6,
    diveSpeed: 14,
    climbSpeed: 5,
    diveRadius: 6,
    diveCooldownSeconds: 6,
    diveTimeoutSeconds: 3,
  },
  // A minion of the Hollowman: no firelight (#52).
  fearsFire: true,
  ai: {
    temperament: 'HUNTER',
    leashRadius: 40,
    heavyAttackShare: 0,
    attackCooldownMs: 600,
  },
  // Looking down from a crown: it sees all round.
  perception: { sightRange: 20, sightHalfAngleDegrees: 180, nearSenseRadius: 4, hearing: 1.5 },
  light: { kind: 'AVOID', threshold: 0.25 },
});
