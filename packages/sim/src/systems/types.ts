import type { MarkRuntime } from '../mark/mark';
import type { CampfireRuntime } from '../camp/campfire';
import type { Rng } from '@fch/shared';
import type { GameMode, InputCommand } from '@fch/protocol';
import type { World } from 'bitecs';
import type { Body } from '../combat/bodies';
import type { CombatConfig } from '../combat/config';
import type { WeaponLookup } from '../combat/weapons';
import type { Components } from '../components';
import type { EquipmentConfig } from '../equipment/config';
import type { EventBus } from '../events';
import type { InteractionConfig } from '../interaction/config';
import type { InteractionRuntime } from '../interaction/interaction';
import type { InventoryConfig } from '../inventory/config';
import type { MovementConfig } from '../movement';
import type { PhaseClock } from '../phase/clock';
import type { PhysicsWorld } from '../physics/physics-world';
import type { DownedRules } from '../downed/downed';
import type { AiRuntime } from '../ai/runtime';
import type { Observation } from '../observation/observation';
import type { ProgressionActions } from '../progression/actions';

/** Tunable rule numbers, fixed for the lifetime of a sim. */
export interface SimConfig {
  readonly movement: MovementConfig;
  readonly inventory: InventoryConfig;
  readonly equipment: EquipmentConfig;
  readonly combat: CombatConfig;
  readonly interaction: InteractionConfig;
}

/** The bitecs world, carrying this sim's component stores. */
export type SimWorld = World<{ c: Components }>;

/**
 * Systems run in a declared order every fixed tick. Each belongs to a stage;
 * within a stage, systems run by ascending `order`, then by name. The stage
 * list is part of the shared contract: add stages, never reorder them.
 */
export const SYSTEM_STAGES = [
  'INPUT',
  'PRE_PHYSICS',
  'PHYSICS',
  'POST_PHYSICS',
  'GAMEPLAY',
  'LATE',
] as const;
export type SystemStage = (typeof SYSTEM_STAGES)[number];

export interface SimContext {
  readonly world: SimWorld;
  /** Shorthand for `world.c`. */
  readonly c: Components;
  readonly mode: GameMode;
  /** Tick being simulated (starts at 1 for the first tick). */
  readonly tick: number;
  /** Fixed timestep, seconds. */
  readonly dt: number;
  readonly events: EventBus;
  readonly config: SimConfig;
  /** Rapier world with static colliders and character bodies. */
  readonly physics: PhysicsWorld;
  /** Pending input commands per player entity, sorted by seq. Owned by the input system. */
  readonly inputQueues: Map<number, InputCommand[]>;
  /** Weapons (movesets and their authored attack speed) from content (#39). */
  readonly weapons: WeaponLookup;
  /** The day/night clock (#29). Only the `phase-clock` system advances it; others read it. */
  readonly clock: PhaseClock;
  /** Interaction channels and their providers (#34); absent in prediction. */
  readonly interactions?: InteractionRuntime;
  /** Player XP and levels (#43): systems that award XP call it. */
  readonly progression: ProgressionActions;
  /** Downed, revive, death and respawn (#42); absent in prediction. */
  readonly downed?: DownedRules;
  /** Enemy AI (#44); absent in prediction. */
  readonly ai?: AiRuntime;
  /**
   * Prediction only (#331): the bodies near the player as of the tick being predicted. The
   * authority has the entities themselves.
   */
  readonly othersAround?: () => readonly Body[];
  /** Whether water too deep to wade stands here (#310); none without a generated world. */
  readonly deepWaterAt: (x: number, z: number) => boolean;
  /** The camp fire (#52), when this game simulates it. */
  readonly campfire?: CampfireRuntime;
  /** Mark (#51), when this game keeps it. */
  readonly mark?: MarkRuntime;
  /** Who is looking at what (#45); absent in prediction. */
  readonly observation?: Observation;
}

export interface SystemDef {
  readonly name: string;
  readonly stage: SystemStage;
  /** Order within the stage (lower first). */
  readonly order: number;
  /**
   * Called once when the sim is created. Return the per-tick function.
   * `rng` is this system's own seeded stream (forked from the sim seed by name),
   * so adding randomness to one system never shifts another's sequence.
   */
  setup(init: { rng: Rng; world: SimWorld; physics: PhysicsWorld }): (ctx: SimContext) => void;
}

export function defineSystem(def: SystemDef): SystemDef {
  return def;
}

export function sortSystems(systems: readonly SystemDef[]): SystemDef[] {
  const names = new Set<string>();
  for (const s of systems) {
    if (names.has(s.name)) throw new Error(`Duplicate system name "${s.name}"`);
    names.add(s.name);
  }
  return [...systems].sort(
    (a, b) =>
      SYSTEM_STAGES.indexOf(a.stage) - SYSTEM_STAGES.indexOf(b.stage) ||
      a.order - b.order ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}
