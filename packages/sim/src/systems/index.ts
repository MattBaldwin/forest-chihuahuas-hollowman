/**
 * The sim's systems. To add one, create a file in this folder exporting a
 * `defineSystem(...)` and append it to this array (order is decided by each
 * system's `stage` and `order`, not by its position here).
 */
import { downedSystem } from './downed';
import { characterMotorSystem, physicsStepSystem } from './character-motor';
import { combatControlSystem } from './combat-control';
import { combatHitsSystem } from './combat-hits';
import { enemyAiSystem, enemyMovementSystem } from './enemy-ai';
import { exhaustionSystem } from './exhaustion';
import { headroomSystem } from './headroom';
import { inputSystem } from './input';
import { knockbackSystem } from './knockback';
import { campfireSystem } from './campfire';
import { lightSystem } from './light';
import { markSystem } from './mark';
import { phaseClockSystem } from './phase-clock';
import { interactionSystem } from './interaction';
import { observationSystem } from './observation';
import { playerMovementSystem } from './player-movement';
import { softBodiesSystem } from './soft-bodies';
import type { SystemDef } from './types';
import { xpAwardsSystem } from './xp-awards';

export const SYSTEMS: readonly SystemDef[] = [
  inputSystem,
  headroomSystem,
  combatControlSystem,
  playerMovementSystem,
  characterMotorSystem,
  physicsStepSystem,
  combatHitsSystem,
  phaseClockSystem,
  interactionSystem,
  xpAwardsSystem,
  lightSystem,
  campfireSystem,
  markSystem,
  downedSystem,
  enemyAiSystem,
  enemyMovementSystem,
  softBodiesSystem,
  knockbackSystem,
  observationSystem,
  exhaustionSystem,
];

/**
 * The systems that move a player, and nothing else. Client-side prediction runs exactly these
 * for the local player, so predicted movement uses the same code as the authority. Combat control
 * is one of them: attacking, blocking and dodging change how the player moves and spend stamina.
 * So is the push apart (`soft-bodies`), told where the others are.
 * Hits (`combat-hits`) are not: they depend on other entities, which only the authority knows.
 */
export const MOVEMENT_SYSTEMS: readonly SystemDef[] = [
  inputSystem,
  headroomSystem,
  combatControlSystem,
  playerMovementSystem,
  softBodiesSystem,
  characterMotorSystem,
  physicsStepSystem,
];
