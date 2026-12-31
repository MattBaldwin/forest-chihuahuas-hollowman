import EnemyType from '../../types/enemy';

/**
 * The body every wild chihuahua fights and moves with (#64), before it is recruited. The session
 * preset's `chihuahuaEncounters.body` names it; each chihuahua type's own `baseStats` replace its
 * health, bite, speed, armour and senses when one spawns. Spawned only by chihuahua encounters:
 * no enemy table lists it.
 *
 * Wild chihuahuas are wary, not hostile. One holds its ground and watches whoever comes near; it
 * growls before it bites, and bites only whoever provokes it. Hurt, it flinches and yields: it is
 * never beaten, bleeds nothing, and is worth no kill XP (it cannot be killed). The Hollowed leave
 * it alone.
 *
 * Every number is agent's choice for the balance pass.
 */
export default EnemyType.define({
  id: 'enemy.wild-chihuahua',
  name: 'Wild chihuahua',
  model: 'models/chihuahuas/wild',
  faction: 'WILD',
  healthMax: 60,
  // A bite: short, from low down. Its moveset's swing adds its own reach.
  stats: { DAMAGE: 6, REACH: 0.35 },
  moveset: 'moveset.chihuahua-bite',
  body: { radius: 0.18, height: 0.35 },
  xpTier: 1,
  // Never blood: its profile shows no wounds at all.
  goreProfile: 'gore-profile.none',
  walkSpeed: 1.6,
  runSpeed: 6.5,
  ai: {
    temperament: 'GUARDED',
    provokedSeconds: 15,
    // It stays put while it is waiting to be met.
    patrolRadius: 0,
    leashRadius: 25,
    attackCooldownMs: 700,
    // Hurt to its floor (a quarter of its health), it runs.
    fleeBelowHealth: 0.25,
    ignoredByEnemies: true,
  },
  perception: {
    sightRange: 14,
    sightHalfAngleDegrees: 120,
    hearing: 1.2,
    memorySeconds: 10,
  },
});
