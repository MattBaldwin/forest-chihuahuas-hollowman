/**
 * ECS components (bitecs 0.4, structure-of-arrays). Each component is an object
 * of parallel arrays indexed by entity id. Numeric fields use plain number
 * arrays: they grow on demand and hold doubles, exactly like the rest of the sim.
 *
 * Stores are created per sim (`createComponents()`), never as module globals:
 * the server runs many rooms in one process and each sim numbers its entities
 * from 1, so global stores would let rooms overwrite each other.
 *
 * To add a component, add a factory entry to `createComponents()`.
 */
import type {
  Appearance,
  EntityKind,
  EquipmentState,
  InputCommand,
  InventoryState,
  MovementMode,
} from '@fch/protocol';
import type { CharacterStats } from './equipment/stats';

/** World-space position and facing (yaw, radians). */
const transform = () => ({
  x: [] as number[],
  y: [] as number[],
  z: [] as number[],
  yaw: [] as number[],
});

const velocity = () => ({
  x: [] as number[],
  y: [] as number[],
  z: [] as number[],
});

/** Which snapshot `kind` this entity reports as. */
const kind = () => ({
  value: [] as EntityKind[],
});

/** A connected (or reconnect-pending) human player. */
const player = () => ({
  playerId: [] as string[],
  displayName: [] as string[],
  connected: [] as boolean[],
  appearance: [] as Appearance[],
});

/**
 * The input command the player's entity acts on this tick, plus the last applied
 * sequence number (sent back to the client as the snapshot `ack`).
 */
const playerInput = () => ({
  current: [] as (InputCommand | undefined)[],
  lastSeq: [] as number[],
});

/** Where the entity is looking (players: from input; camera and aim use it). */
const look = () => ({
  yaw: [] as number[],
  pitch: [] as number[],
});

/** Movement bookkeeping for player-controlled movers. */
const mover = () => ({
  mode: [] as MovementMode[],
  prevButtons: [] as number[],
});

/** Stamina stub: sprint drains it (full rules arrive with combat). */
const stamina = () => ({
  current: [] as number[],
  max: [] as number[],
  sinceDrain: [] as number[],
  exhausted: [] as boolean[],
});

/** A kinematic character capsule driven by the character controller (see physics/). */
const characterBody = () => ({
  grounded: [] as boolean[],
});

/** Items an entity carries (players today; chihuahuas and containers later). See inventory/. */
const inventory = () => ({
  state: [] as InventoryState[],
});

/** What an entity wears and holds, and the stats that result. See equipment/. */
const equipment = () => ({
  state: [] as EquipmentState[],
  /** Recomputed on every change (`aggregateStats`); systems read stats from here. */
  stats: [] as CharacterStats[],
});

/** An item lying in the world (entity kind `ITEM`), e.g. after a drop. */
const worldItem = () => ({
  itemId: [] as string[],
  count: [] as number[],
});

export function createComponents() {
  return {
    Transform: transform(),
    Velocity: velocity(),
    Kind: kind(),
    Player: player(),
    PlayerInput: playerInput(),
    CharacterBody: characterBody(),
    Look: look(),
    Mover: mover(),
    Stamina: stamina(),
    Inventory: inventory(),
    Equipment: equipment(),
    WorldItem: worldItem(),
  };
}

export type Components = ReturnType<typeof createComponents>;

/** Write all fields of a 3-vector component at once. */
export function setVec3(
  c: { x: number[]; y: number[]; z: number[] },
  eid: number,
  x: number,
  y: number,
  z: number,
): void {
  c.x[eid] = x;
  c.y[eid] = y;
  c.z[eid] = z;
}
