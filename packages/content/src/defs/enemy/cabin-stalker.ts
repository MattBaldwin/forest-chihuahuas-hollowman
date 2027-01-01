import EnemyType from '../../types/enemy';

/**
 * What stalks a cabin (#485; not the Hollowman). It wakes when someone starts the cabin's task,
 * is heard outside, comes in and walks the rooms; it hears running (and comes at a run) and the
 * generator's crank, searches, leaves and comes back until the task is done. It cannot be killed, and it never
 * fights: it catches. Its walk is slower than a player's; its chase is faster than their walk and
 * clearly slower than their sprint, which costs stamina, so running buys a room, not escape.
 * Drawn as the hollowed stand-in until it has a model (part C).
 */
export default EnemyType.define({
  id: 'enemy.cabin-stalker',
  name: 'The Tenant',
  model: 'models/enemies/cabin-stalker',
  healthMax: 500,
  xpTier: 3,
  walkSpeed: 1.4,
  // Player walk 3.6, sprint 6.4 (player-movement config): a full sprint (~5.5 s) gains ~10 m,
  // and at a walk it closes 1 m a second.
  runSpeed: 4.6,
  unkillable: true,
  stalker: {
    wakeAfterSeconds: 6,
    arriveSeconds: 4,
    hearRadius: 12,
    // Running is heard for what it is: it comes to the sound at a run (#485). The cabin is
    // 10 m across, so hearing farther would change nothing; this is what makes running cost.
    runsToRunning: true,
    nearRadius: 9,
    warnSeconds: 2.5,
    searchSeconds: 5,
    stopAtHideShare: 0.5,
    stopSeconds: 3,
    // A peek shorter than this costs a scare (the turn is heard), not the pack (#485).
    leanSeconds: 1.8,
    // From its second search of a visit: at your hiding place 7 times in 10, for 3–5 s.
    lingerShare: 0.7,
    lingerSeconds: [3, 5],
    // After 90 s inside over the hunt it comes back sooner.
    lateAfterSeconds: 90,
    lateReturnAfter: [15, 25],
    leaveAfter: [20, 35],
    returnAfter: [20, 40],
    drawnBackPerHeldSecond: 0.04,
    catchRange: 1.1,
    loseAfterSeconds: 2,
    stepMetres: 0.9,
  },
  ai: { patrolRadius: 4, leashRadius: 60, turnRateDegrees: 360, attackTurnRateDegrees: 120 },
  // It sees well down a hallway, not round corners; it forgets fast once you are out of sight.
  perception: {
    sightRange: 14,
    sightHalfAngleDegrees: 55,
    nearSenseRadius: 1.2,
    darkSightFactor: 0.7,
    awarenessRise: 4,
    memorySeconds: 4,
  },
  light: { kind: 'NONE' },
});
