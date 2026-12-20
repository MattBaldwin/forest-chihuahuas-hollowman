import type { CharacterStatsState, EquipmentChangeReason, EquipmentState } from './equipment';
import type { ErrorCode } from './errors';
import type { InputCommand } from './input';
import type { Intent } from './intent';
import type { InventoryChangeReason, InventoryState } from './inventory';
import type { LobbyMessage } from './lobby';
import type { EntityId, EntityState, WorldSnapshot } from './snapshot';
import type { GameMode, Phase } from './constants';

/* ------------------------------------------------------------------ *
 * Client → server
 * ------------------------------------------------------------------ */

/** A batch of the most recent unacknowledged inputs (resent until acked, for loss tolerance). */
export interface InputMessage {
  type: 'INPUT';
  commands: InputCommand[];
}

export interface IntentMessage {
  type: 'INTENT';
  /** Client-chosen id echoed in the matching `INTENT_RESULT`. */
  requestId: number;
  intent: Intent;
}

export type ClientMessage = InputMessage | IntentMessage;
export type ClientMessageType = ClientMessage['type'];

/* ------------------------------------------------------------------ *
 * Server → client
 * ------------------------------------------------------------------ */

/** First message after joining. */
export interface WelcomeMessage {
  type: 'WELCOME';
  protocolVersion: number;
  playerId: string;
  /** The entity this client controls. */
  entityId: EntityId;
  mode: GameMode;
  /** Game code (multiplayer) or null (single player). */
  code: string | null;
  seed: string;
  tick: number;
}

/**
 * Authoritative state. With `baseTick === null` this is a full snapshot; otherwise
 * `entities` holds only entities added or changed since `baseTick`, and `removed`
 * lists ids that no longer exist. `ack` is the last input `seq` the server applied
 * for this client (drives prediction/reconciliation).
 */
export interface SnapshotMessage {
  type: 'SNAPSHOT';
  tick: number;
  timeMs: number;
  phase: Phase;
  baseTick: number | null;
  ack: number;
  entities: Record<EntityId, EntityState>;
  removed: EntityId[];
}

/**
 * Domain events emitted by the sim (for effects, audio, UI). Extend by adding entries
 * to `SimEventPayloads`; the key is the event `type`.
 */
export interface SimEventPayloads {
  PLAYER_JOINED: { playerId: string; entityId: EntityId };
  PLAYER_LEFT: { playerId: string; entityId: EntityId };
  /** The player's connection dropped; their entity stays, idle, until they return or time out. */
  PLAYER_DISCONNECTED: { playerId: string; entityId: EntityId };
  PLAYER_RECONNECTED: { playerId: string; entityId: EntityId };
  ENTITY_DAMAGED: { entityId: EntityId; sourceId: EntityId | null; amount: number };
  PHASE_CHANGED: { from: Phase; to: Phase; day: number };
  /**
   * An entity's inventory changed; carries the whole new inventory (small, and self-healing).
   * Private: `audience` is the owning player, so only they receive it.
   */
  INVENTORY_CHANGED: {
    entityId: EntityId;
    reason: InventoryChangeReason;
    inventory: InventoryState;
  };
  /** One unit of an item was used (for effects and audio). */
  ITEM_USED: { entityId: EntityId; itemId: string; consumed: boolean };
  /** Items left an inventory and now lie in the world as entity `worldItemId`. */
  ITEM_DROPPED: { entityId: EntityId; itemId: string; count: number; worldItemId: EntityId };
  /**
   * An entity's equipment changed; carries all of it and the resulting stats. Private:
   * `audience` is the owning player. Items moved between inventory and equipment also produce
   * an `INVENTORY_CHANGED` in the same tick.
   */
  EQUIPMENT_CHANGED: {
    entityId: EntityId;
    reason: EquipmentChangeReason;
    equipment: EquipmentState;
    stats: CharacterStatsState;
  };
}
export type SimEventType = keyof SimEventPayloads;
export type SimEvent = {
  [K in SimEventType]: {
    type: K;
    tick: number;
    /**
     * When set, only the player with this id may receive the event (private state such as their
     * own inventory). Adapters deliver it to that player alone; see `eventsFor`.
     */
    audience?: string;
  } & SimEventPayloads[K];
}[SimEventType];

/** The events one player may receive: public events, plus those addressed to them. */
export function eventsFor(events: readonly SimEvent[], playerId: string): SimEvent[] {
  return events.filter((e) => e.audience === undefined || e.audience === playerId);
}

export interface EventsMessage {
  type: 'EVENTS';
  events: SimEvent[];
}

export interface IntentResultMessage {
  type: 'INTENT_RESULT';
  requestId: number;
  ok: boolean;
  /** Short machine-readable reason when `ok` is false, e.g. `MISSING_INGREDIENTS`. */
  reason?: string;
}

export interface ErrorMessage {
  type: 'ERROR';
  code: ErrorCode;
  message: string;
}

export type ServerMessage =
  | WelcomeMessage
  | SnapshotMessage
  | EventsMessage
  | IntentResultMessage
  | ErrorMessage
  | LobbyMessage;
export type ServerMessageType = ServerMessage['type'];

/** Build a full (non-delta) snapshot message from a world snapshot. */
export function fullSnapshotMessage(snapshot: WorldSnapshot, ack: number): SnapshotMessage {
  return {
    type: 'SNAPSHOT',
    tick: snapshot.tick,
    timeMs: snapshot.timeMs,
    phase: snapshot.phase,
    baseTick: null,
    ack,
    entities: snapshot.entities,
    removed: [],
  };
}
