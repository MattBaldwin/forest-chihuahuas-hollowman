import type { DownedState } from './downed';
import type { AttackKind, CombatAction, DamageType, HitLocation } from './combat';
import type { CharacterStatsState, EquipmentChangeReason, EquipmentState } from './equipment';
import type { ErrorCode } from './errors';
import type { InputCommand } from './input';
import type { Intent } from './intent';
import type { InventoryChangeReason, InventoryState } from './inventory';
import type { LobbyMessage } from './lobby';
import type { Appearance } from './appearance';
import type { VisibleEquipment } from './equipment';
import type { EntityId, EntityState, LightState, WorldSnapshot } from './snapshot';
import type { GameMode, Phase } from './constants';
import type { ProgressionState, XpSource } from './progression';

/* ------------------------------------------------------------------ *
 * Client → server
 * ------------------------------------------------------------------ */

/** A batch of the most recent unacknowledged inputs (resent until acked, for loss tolerance). */
export interface InputMessage {
  type: 'INPUT';
  commands: InputCommand[];
  /** The newest snapshot tick the client decoded, if not yet acknowledged (ADR 0027). */
  ackTick?: number;
}

/**
 * The newest snapshot tick the client decoded (ADR 0027), sent on its own only when no `INPUT`
 * carried it soon after (no inputs flow while the tab is hidden, for example).
 */
export interface AckMessage {
  type: 'ACK';
  tick: number;
}

/**
 * The client's prediction of its own player disagreed with a snapshot by more than the wire's
 * rounding: send its exact motion once (`MOTION`, ADR 0027). Rare: after a misprediction.
 */
export interface ResyncMessage {
  type: 'RESYNC';
}

export interface IntentMessage {
  type: 'INTENT';
  /** Client-chosen id echoed in the matching `INTENT_RESULT`. */
  requestId: number;
  intent: Intent;
}

export type ClientMessage = InputMessage | IntentMessage | AckMessage | ResyncMessage;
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
  /**
   * The server's worldgen version and content hash (#149), as in `JoinGameOptions`. A multiplayer
   * client that builds a different world from `seed` ends the game with `VERSION_MISMATCH`.
   * Single player's worker is part of the same build and leaves them out.
   */
  worldgenVersion?: number;
  worldContentHash?: string;
  /**
   * Whether this game has the downed rules (#42; off in every shipped preset until their screens
   * pass review). Prediction needs it: a downed player crawls, a defeated one without the rules
   * cannot move. Absent means off.
   */
  downedRules?: boolean;
}

/**
 * Authoritative state, as transports deliver it to the client (decoded from the binary
 * `SnapshotBytesMessage` and the roster; ADR 0027). With `baseTick === null` this is a full
 * snapshot; otherwise `entities` holds only entities added or changed since `baseTick`, and
 * `removed` lists ids that no longer exist. `ack` is the last input `seq` the server applied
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
  /**
   * Entities whose state here is not new at `tick`: interest management held them back, and
   * they show the newest state the client had. Not a new sample for interpolation.
   */
  stale?: EntityId[];
  /**
   * The client's own player's motion at `tick`, unrounded, when the authority sent it (`MOTION`:
   * on join, reconnect and `RESYNC`). Prediction starts from it instead of the rounded entity.
   */
  motion?: PlayerMotion;
}

/** A player's motion as the sim holds it, at full precision (the predictor's starting point). */
export interface PlayerMotion {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  stamina: number;
  /**
   * The bookkeeping prediction cannot follow from the player's own inputs (#39): its combat
   * action and timer (a stagger, a defeat) and stamina exhaustion. Present in `MOTION`; the
   * predictor adopts it, so being hit or parried does not leave it predicting a free player.
   */
  combat?: MotionCombat;
  /** Stamina ran dry (sprint, a block): no sprinting, blocking, attacking or dodging. */
  exhausted?: boolean;
  /** Seconds since stamina was last spent (regen waits for this). */
  sinceDrain?: number;
}

/** A player's combat state machine as `MOTION` carries it. */
export interface MotionCombat {
  action: CombatAction;
  /** Ticks since the action began. */
  elapsed: number;
  /** Length of a `STAGGER` or `DODGE`, ticks (0 otherwise). */
  duration: number;
}

/**
 * The receiving client's own player's exact motion at `tick`, sent just before that tick's
 * snapshot (ADR 0027). Snapshots round positions to 2 mm, and the character motor is chaotic at
 * contacts, so a prediction replayed from a rounded state drifts; this resets it exactly.
 * Colyseus carries it as a bytes message of type `MOTION` (`encodeMotion` / `decodeMotion`);
 * the sim worker posts the object.
 */
export interface MotionMessage {
  type: 'MOTION';
  tick: number;
  motion: PlayerMotion;
}

/** `PlayerMotion` of a player entity, or null for any other entity. */
export function playerMotion(e: EntityState | undefined): PlayerMotion | null {
  if (!e?.transform || !e.velocity || !e.player) return null;
  return {
    x: e.transform.x,
    y: e.transform.y,
    z: e.transform.z,
    yaw: e.transform.yaw,
    pitch: e.player.pitch,
    vx: e.velocity.x,
    vy: e.velocity.y,
    vz: e.velocity.z,
    grounded: e.player.grounded,
    stamina: e.player.stamina ?? 0,
  };
}

/**
 * A snapshot on the wire: the binary format of ADR 0027 (`SnapshotStream` encodes it,
 * `SnapshotDecoder` decodes it). Colyseus carries `bytes` as a bytes message of type `SNAPSHOT`;
 * the sim worker posts it as a transferable buffer.
 */
export interface SnapshotBytesMessage {
  type: 'SNAPSHOT';
  bytes: Uint8Array;
}

/** Who a player entity is and how it looks. Keyed by entity id. */
export interface RosterEntry {
  entityId: EntityId;
  playerId: string;
  displayName: string;
  appearance: Appearance;
  /** Item ids in the visible equipment slots; omitted when nothing visible is equipped. */
  equipment?: VisibleEquipment;
  /** The light the player carries (#32); omitted when they carry none. */
  light?: LightState;
  /** Set while the player is down (#42). */
  downed?: DownedState;
}

/**
 * Player identity and looks, kept out of the per-tick snapshot (ADR 0027). `full` replaces the
 * client's roster (join, reconnect); otherwise `entries` are added or replaced and `removed`
 * entries dropped. Always sent before the snapshot that needs it.
 */
export interface RosterMessage {
  type: 'ROSTER';
  full: boolean;
  entries: RosterEntry[];
  removed: EntityId[];
}

/** Why a blow that landed did nothing (`ENTITY_DAMAGED.immune`, #44). */
export const DAMAGE_IMMUNITIES = ['UNLIT'] as const;
export type DamageImmunity = (typeof DAMAGE_IMMUNITIES)[number];

/**
 * Domain events emitted by the sim (for effects, audio, UI). Extend by adding entries
 * to `SimEventPayloads`; the key is the event `type`.
 */
/** The session's pace, carried by the day/night clock's events (#29). */
export interface PhaseTiming {
  /** Days the session plans before the final assault (the day counter keeps going after). */
  days: number;
}

export interface SimEventPayloads {
  PLAYER_JOINED: { playerId: string; entityId: EntityId };
  PLAYER_LEFT: { playerId: string; entityId: EntityId };
  /** The player's connection dropped; their entity stays, idle, until they return or time out. */
  PLAYER_DISCONNECTED: { playerId: string; entityId: EntityId };
  PLAYER_RECONNECTED: { playerId: string; entityId: EntityId };
  /**
   * An entity lost health. Combat (#39) always sets `damageType`, `hitLocation`, `blocked` and
   * `health`; they are optional only because they were added after the event.
   */
  ENTITY_DAMAGED: {
    entityId: EntityId;
    sourceId: EntityId | null;
    amount: number;
    damageType?: DamageType;
    /** Where the hit landed, for blood and hit reactions. */
    hitLocation?: HitLocation;
    /** The defender blocked: `amount` is what got through. */
    blocked?: boolean;
    /** The defender's health after the hit. */
    health?: number;
    /**
     * The blow landed but could do nothing, and why (#44): `UNLIT`, a creature that can be hurt
     * only in light (`VULNERABLE_ONLY_IN`) was struck in the dark. The client shows the player
     * why their hit did nothing.
     */
    immune?: DamageImmunity;
  };
  /**
   * A melee attack began (for animation and sound). Durations are in ms, after the attacker's
   * attack speed; `windupMs` until the hit can land, then `activeMs`, then `recoveryMs`.
   */
  ATTACK_STARTED: {
    entityId: EntityId;
    attack: AttackKind;
    windupMs: number;
    activeMs: number;
    recoveryMs: number;
    /** Which move (`<moveset id>:<kind>`), so the client picks the motion for it (#44, #310). */
    move?: string;
    /** The attacker's facing as the attack starts, radians (sim convention: 0 faces -Z). */
    yaw?: number;
    /**
     * How fast the attacker may still turn during the wind-up, radians per second; it turns no
     * more from the strike until the attack ends. Absent: no limit (players aim as they like).
     */
    turnRate?: number;
    /** Which swing of the light chain `move` is, from 0 (#310); absent for 0. */
    step?: number;
    /** How far the strike reaches past the attacker, metres (#310), so it is drawn to touch what it hits. */
    reach?: number;
  };
  /**
   * `entityId`, a creature that just noticed `targetId`, called the others of its kind around it
   * (`alerted`), who now come for the same target (#46: the Hollowed hunt in packs). For the
   * client's cry and the pack's turn; the sim has already set them running.
   */
  ENEMY_ALERTED: { entityId: EntityId; targetId: EntityId; alerted: EntityId[] };
  /**
   * `entityId`, a creature that fights only when provoked (#64: a wild chihuahua), growls at
   * `targetId`: back off within `seconds` or it attacks. For the growl and a clear on-screen cue.
   */
  CREATURE_WARNED: { entityId: EntityId; targetId: EntityId; seconds: number };
  /** `entityId` now fights `targetId` (it was hit, or a warning went unheeded) (#64). */
  CREATURE_PROVOKED: { entityId: EntityId; targetId: EntityId };
  /**
   * A wild chihuahua (`entityId`, of type `chihuahuaId`) barked at the point given, carrying
   * `radius` metres (#64). Every client in range plays it from that direction and shows the same
   * cue on screen, for players without sound.
   */
  CHIHUAHUA_BARKED: {
    entityId: EntityId;
    chihuahuaId: string;
    x: number;
    y: number;
    z: number;
    radius: number;
  };
  /** `entityId` parried `sourceId`'s attack: no damage, and the attacker is staggered. */
  ATTACK_PARRIED: { entityId: EntityId; sourceId: EntityId };
  /** `entityId` dodged through `sourceId`'s attack (invulnerability frames). */
  ATTACK_EVADED: { entityId: EntityId; sourceId: EntityId };
  /** `entityId` started a dodge (for animation and sound). */
  DODGE_STARTED: { entityId: EntityId };
  /** `entityId` cannot act for `durationMs` (parried, guard broken, or a heavy blow). */
  ENTITY_STAGGERED: { entityId: EntityId; sourceId: EntityId | null; durationMs: number };
  /** `entityId`'s health reached zero. What follows (downed, death) is #42's. */
  ENTITY_DEFEATED: { entityId: EntityId; sourceId: EntityId | null };
  /**
   * The day/night clock moved to a new phase (#29). `startedAtMs` and `endsAtMs` are sim time
   * (`WorldSnapshot.timeMs`), so a client works out the time left from any later snapshot.
   */
  PHASE_CHANGED: {
    from: Phase;
    to: Phase;
    day: number;
    startedAtMs: number;
    endsAtMs: number;
  } & PhaseTiming;
  /**
   * The whole day/night clock, for a client that just arrived (join, reconnect, reload) or after
   * the session's pace was set at game start. Not emitted each tick: adapters send it.
   */
  PHASE_SYNC: { phase: Phase; day: number; startedAtMs: number; endsAtMs: number } & PhaseTiming;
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
  /**
   * A player's XP changed (#43); carries the whole progression, so the bar never drifts.
   * `gained` is this award's XP (0 for `SYNC`), `multiplier` the bonus it got (1 if none: >1 for
   * a kill at night outside the light), and `levelsGained` how many levels it crossed. Private:
   * `audience` is the player.
   */
  XP_CHANGED: {
    entityId: EntityId;
    source: XpSource;
    gained: number;
    multiplier: number;
    levelsGained: number;
    progression: ProgressionState;
  };
  /** A player reached a new level (#43): public, for everyone's level-up flourish. */
  PLAYER_LEVELED_UP: { entityId: EntityId; playerId: string; level: number };
  /**
   * An entity's light changed (#32): switched, ran out or was refilled. Carries its charge
   * and drain so a HUD counts down between events (`charge - drainPerSecond × elapsed` while on).
   * `chargeMax` is 0 for a light that never runs out. Private: `audience` is the holder.
   */
  LIGHT_CHANGED: {
    entityId: EntityId;
    sourceId: string;
    reason: LightChangeReason;
    on: boolean;
    charge: number;
    chargeMax: number;
    drainPerSecond: number;
    /** Lit and running low (#380; see `LightState.low`). */
    low?: true;
  };
}

/**
 * Why a light changed (`LIGHT_CHANGED`). `SYNC` is a full resend, not a change. `LOW`: it has
 * just started running low (#380).
 */
export const LIGHT_CHANGE_REASONS = ['TOGGLED', 'EMPTY', 'REFILLED', 'SYNC', 'LOW'] as const;
export type LightChangeReason = (typeof LIGHT_CHANGE_REASONS)[number];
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

/** Messages on the wire from the authority. Snapshots go as bytes (see `SnapshotBytesMessage`). */
export type ServerMessage =
  | WelcomeMessage
  | SnapshotBytesMessage
  | RosterMessage
  | MotionMessage
  | EventsMessage
  | IntentResultMessage
  | ErrorMessage
  | LobbyMessage;
export type ServerMessageType = ServerMessage['type'];

/** A full (non-delta) snapshot message from a world snapshot, unquantized (tests, reference). */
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
