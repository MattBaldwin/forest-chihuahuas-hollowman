/**
 * The sim's systems. To add one, create a file in this folder exporting a
 * `defineSystem(...)` and append it to this array (order is decided by each
 * system's `stage` and `order`, not by its position here).
 */
import { characterMotorSystem, physicsStepSystem } from './character-motor';
import { inputSystem } from './input';
import { playerMovementSystem } from './player-movement';
import type { SystemDef } from './types';

export const SYSTEMS: readonly SystemDef[] = [
  inputSystem,
  playerMovementSystem,
  characterMotorSystem,
  physicsStepSystem,
];
