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
  DamageType,
  EntityKind,
  EquipmentState,
  InputCommand,
  InventoryState,
  MovementMode,
  StatusEffect,
} from '@fch/protocol';
import type { CombatMotion, MoveModifiers } from './combat/combat';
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

/**
 * Something players may be watching (#45): the observation system fills `observedBy` each tick
 * with the players (entity ids) who observe it. `range` caps how far it is seen, metres;
 * `height` is where its centre is above its origin, metres.
 */
const observable = () => ({
  range: [] as number[],
  height: [] as number[],
  /** Half its width, and its head above its centre, metres (#48: lines of sight to them). */
  radius: [] as number[],
  top: [] as number[],
  observedBy: [] as Set<number>[],
});

/** Timed status effects (#48), by name: the tick each one ends on. See status/status.ts. */
const statuses = () => ({
  until: [] as (Map<StatusEffect, number> | undefined)[],
});

/** Movement bookkeeping for player-controlled movers. */
const mover = () => ({
  /** Where they looked as they last walked, until they look elsewhere (`MoverState.viewHeld`). */
  viewHeld: [] as (number | undefined)[],
  mode: [] as MovementMode[],
  prevButtons: [] as number[],
  /** How far down in a crouch (#333), ticks: 0 standing. Undefined: as far as the roof makes it. */
  low: [] as (number | undefined)[],
  /** No room above to stand up straight: the crouch holds itself. */
  cramped: [] as boolean[],
});

/**
 * Stamina: sprinting, attacks, blocks and dodges spend it; it regenerates after `staminaRegenDelay`
 * seconds without spending. `max` follows the wearer's STAMINA_MAX stat (#39).
 */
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

/** Hit points (#39). Reaching 0 defeats the entity (combat action `DEFEATED`). */
const health = () => ({
  current: [] as number[],
  max: [] as number[],
  /**
   * Health a blow never takes it below (#64: a wild chihuahua flinches and yields, never falls).
   * Absent or 0: blows can defeat it.
   */
  floor: [] as (number | undefined)[],
});

/**
 * What protects an entity from damage (#39): flat `armor` against physical hits (players: their
 * ARMOR stat, refreshed every tick) and, per damage type, the fraction ignored (negative: weak).
 */
/** A blow whose swing is at least `minArc` radians wide does `multiplier` times its damage (#49). */
export interface AreaWeakness {
  minArc: number;
  multiplier: number;
}

const damageResistance = () => ({
  armor: [] as number[],
  resist: [] as Record<DamageType, number>[],
  /** Weak to area attacks (#49): wide sweeps do more; undefined for most. */
  area: [] as (AreaWeakness | undefined)[],
});

/** A fighter (#39): its combat state machine, side, and this tick's effect on its movement. */
const combat = () => ({
  state: [] as CombatMotion[],
  /** Entities on different sides are hostile. Players and their chihuahuas share one. */
  faction: [] as string[],
  /** Targets the current attack has already resolved against (each is struck once a swing). */
  struck: [] as number[][],
  /** A blow's push still being carried out: metres along x and z, and ticks spent (#310). */
  push: [] as ({ x: number; z: number; ticks: number } | null)[],
  /** Written by the combat-control system before movement; movement reads it. */
  moves: [] as MoveModifiers[],
});

/** A vertical capsule standing on the entity's position: what strikes can touch (#39). */
const hitbox = () => ({
  radius: [] as number[],
  height: [] as number[],
});

/**
 * For fighters without equipment (enemies): their stats and moveset. Fighters with `Equipment`
 * use their aggregated stats and main-hand item instead.
 */
const combatProfile = () => ({
  stats: [] as CharacterStats[],
  moveset: [] as string[],
  attackSpeed: [] as number[],
  /** How hard it is to shove aside (#331; 1: a grown person). */
  weight: [] as number[],
  /** Takes no room: players pass through it, and it through them (a flier, #47). */
  passable: [] as boolean[],
  /** Its tier for kill XP (#43); undefined gives no XP (training targets). */
  xpTier: [] as (number | undefined)[],
  /** The `loot-table` it drops when defeated (#37), if any. */
  lootTable: [] as (string | undefined)[],
});

/** Buttons and movement for a fighter that is not a player (written by AI, #44). */
const combatControl = () => ({
  buttons: [] as number[],
  moveX: [] as number[],
  moveY: [] as number[],
  yaw: [] as number[],
});

/** A player's XP, level and the points of interest they have found (#43). See progression/. */
const progression = () => ({
  xp: [] as number[],
  level: [] as number[],
  discovered: [] as Set<string>[],
});

/** An item lying in the world (entity kind `ITEM`), e.g. after a drop. */
const worldItem = () => ({
  itemId: [] as string[],
  count: [] as number[],
  /** The tick it rots away on (loot, #37); undefined for items that stay (player drops). */
  despawnTick: [] as (number | undefined)[],
});

/**
 * A light the entity carries or is (#32): a flashlight, torch, lantern, the campfire. Numbers are
 * copied from its `light` content definition when attached (see light/), so later rules (gear,
 * camp upgrades) can change one light without touching the content. `fuel` and `fuelMax` are
 * Infinity for a light that never runs out. The beam points where the entity looks (`Look`, or
 * its `Transform` yaw level with the ground).
 */
const lightSource = () => ({
  sourceId: [] as string[],
  on: [] as boolean[],
  radius: [] as number[],
  intensity: [] as number[],
  /** Full beam width, radians (2π: all around). */
  cone: [] as number[],
  /** Height of the source above the entity's origin, metres. */
  height: [] as number[],
  toggleable: [] as boolean[],
  fuel: [] as number[],
  fuelMax: [] as number[],
  drainPerSecond: [] as number[],
  /** Seconds of fuel left at which a lit light counts as running low (#380); 0 never. */
  lowSeconds: [] as number[],
  /** Whether the FLASHLIGHT button was held last tick (it toggles on the press). */
  buttonHeld: [] as boolean[],
  /** Tick it was last switched, and how many ticks must pass before it can switch again. */
  switchedAt: [] as number[],
  cooldownTicks: [] as number[],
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
    Health: health(),
    DamageResistance: damageResistance(),
    Combat: combat(),
    Hitbox: hitbox(),
    CombatProfile: combatProfile(),
    CombatControl: combatControl(),
    Progression: progression(),
    LightSource: lightSource(),
    Observable: observable(),
    Statuses: statuses(),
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
