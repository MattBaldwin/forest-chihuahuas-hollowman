import type { DownedState } from './downed';
import type { Appearance } from './appearance';
import type { CombatState } from './combat';
import type { Phase } from './constants';
import type { VisibleEquipment } from './equipment';
import type { WorldItemState } from './inventory';

/**
 * World snapshots: the authoritative state the sim publishes each tick.
 *
 * The shape is designed to be diffable: entities are keyed by a stable numeric
 * id, and each entity is a flat bag of optional component states. On the wire it
 * is quantized and delta-encoded per client, and player identity and looks go in
 * the `ROSTER` message (`wire/`, ADR 0027): a new field needs a wire encoding too.
 *
 * Extending: add optional component fields to `EntityState`. Never rename or
 * change the meaning of an existing field in parallel mode.
 */
export type EntityId = number;

export const ENTITY_KINDS = [
  'PLAYER',
  'CHIHUAHUA',
  'ENEMY',
  'ITEM',
  'STRUCTURE',
  'PROP',
  /** What a player left where they bled out (#42): details in `PACK_CHANGED`. */
  'PACK',
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export interface TransformState {
  x: number;
  y: number;
  z: number;
  /** Facing around the vertical axis, radians. */
  yaw: number;
}

export interface VelocityState {
  x: number;
  y: number;
  z: number;
}

export interface PlayerState {
  /** Stable per-session player id (survives reconnects). */
  playerId: string;
  displayName: string;
  pitch: number;
  grounded: boolean;
  /** Movement mode for animation: see `MOVEMENT_MODES`. */
  movement: MovementMode;
  connected: boolean;
  /** How the player looks (every client renders it the same way). */
  appearance: Appearance;
  /** Current stamina (0..max), for the HUD. */
  stamina?: number;
  /**
   * Item ids in the visible equipment slots, for drawing them on the character. Omitted when
   * nothing visible is equipped. Full equipment and stats are private (`EQUIPMENT_CHANGED`).
   */
  equipment?: VisibleEquipment;
  /**
   * The light the player carries (#32), for drawing it: omitted when they carry none. Changes
   * only when it is switched or runs out, so it travels in the roster, not every snapshot.
   */
  light?: LightState;
  /**
   * Set while the player is down (#42): when they bleed out. Changes only when they go down, are
   * hit while down or get up, so it travels in the roster.
   */
  downed?: DownedState;
}

/**
 * A light as clients draw it (#32): what kind it is, whether it is lit, and its shape. Charge
 * goes to the holder alone, in `LIGHT_CHANGED` events.
 */
export interface LightState {
  /** The `light` content id (`light.flashlight`, ...). */
  sourceId: string;
  on: boolean;
  /** Distance at which it fades to nothing, metres. */
  radius: number;
  /** Light level at the source (1 = fully lit). */
  intensity: number;
  /** Full beam width in radians; 2π lights all around. */
  cone: number;
  /**
   * Lit, and running low (#380): its fuel left lasts no more than its kind's `low.secondsLeft`.
   * Absent otherwise. Drawn as a dimming, flickering beam; the light's power is unchanged.
   */
  low?: true;
}

export const MOVEMENT_MODES = ['IDLE', 'WALK', 'SPRINT', 'CROUCH', 'AIRBORNE'] as const;
export type MovementMode = (typeof MOVEMENT_MODES)[number];

export interface EntityState {
  kind: EntityKind;
  transform?: TransformState;
  velocity?: VelocityState;
  player?: PlayerState;
  /** Set on `ITEM` entities: what is lying there. */
  item?: WorldItemState;
  /** Set on entities that can fight and be hurt (players, later enemies and chihuahuas). */
  combat?: CombatState;
}

export interface WorldSnapshot {
  tick: number;
  /** Sim time in milliseconds since the sim started. */
  timeMs: number;
  phase: Phase;
  entities: Record<EntityId, EntityState>;
}
