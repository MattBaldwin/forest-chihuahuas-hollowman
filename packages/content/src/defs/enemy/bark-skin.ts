import EnemyType from '../../types/enemy';

/**
 * Bark Skins (#48; bible → Minions: "look like trees and move when unseen"). Tree mimics. Idle,
 * one passes for a tree; it moves only while no player's view holds it, so it creeps up through
 * the dark and behind cover. Where it has reached the edge of a player's view in cover it waits,
 * still a tree, and strikes whoever walks within reach: it never has to move in plain sight.
 * Counters: a Scout chihuahua's `reveal` pins it and drops the disguise (#67), and fire, which it
 * takes double. Bark shrugs off a third of everything else.
 *
 * Every number is agent's choice for the balance pass.
 */
export default EnemyType.define({
  id: 'enemy.bark-skin',
  name: 'Bark Skin',
  model: 'models/enemies/bark-skin',
  healthMax: 110,
  // Long branch arms: it reaches as far as a splitting maul.
  stats: { DAMAGE: 16, REACH: 1.8 },
  moveset: 'moveset.great-claws',
  resist: { PHYSICAL: 0.35, FIRE: -1 },
  // Its trunk, the body it fights with: taller than a person, short enough that a swing at its
  // shoulder (combat's strikeHeightFraction) meets a player. The crown above is the model's.
  body: { radius: 0.5, height: 2.6 },
  xpTier: 2,
  goreProfile: 'gore-profile.splinter',
  walkSpeed: 1.4,
  runSpeed: 3.6,
  disguise: { as: 'TREE', droppedBy: ['REVEALED'] },
  // A minion of the Hollowman: no firelight (#52).
  fearsFire: true,
  ai: {
    temperament: 'HUNTER',
    // It stands where it is, like a tree, until something comes near.
    patrolRadius: 0,
    leashRadius: 30,
    heavyAttackShare: 0.4,
    attackCooldownMs: 700,
    movesOnlyWhenUnseen: true,
    strikesWhileHeld: true,
    heldBy: ['REVEALED'],
  },
  perception: {
    sightRange: 18,
    // No face: it notices all round.
    sightHalfAngleDegrees: 180,
    hearing: 1.5,
    memorySeconds: 20,
  },
});
