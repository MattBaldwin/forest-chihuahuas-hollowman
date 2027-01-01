/**
 * Buildings to explore (#485): one task in each, a stalker that wakes when it starts, places to
 * hide, and a chest that opens when the task is done. The sim decides everything: where the
 * stalker goes, whether a player is seen, caught or hidden, and what the chest gives. Clients
 * draw and play the events below and send the two hiding intents.
 *
 * Building ids are indexes into the game's placed buildings (`SimOptions.buildings`), as
 * container ids are indexes into the world's containers.
 *
 * Extending: add fields and values; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

/**
 * How a building stands (#485).
 * - `QUIET`: nobody inside.
 * - `ASLEEP`: someone inside; its task not started.
 * - `HUNTED`: the task is under way; the stalker is awake.
 * - `DONE`: the task is done; the chest is open to each player once this day.
 */
export const BUILDING_STATES = ['QUIET', 'ASLEEP', 'HUNTED', 'DONE'] as const;
export type BuildingState = (typeof BUILDING_STATES)[number];

/**
 * What the stalker is doing (#485), for sound and the screen.
 * - `AWAY`: not in the building (not yet woken, or gone for a while).
 * - `ARRIVING`: heard outside, coming to the door.
 * - `ROAM`: walking the rooms.
 * - `SEARCH`: looking round a room, maybe stopping at a hiding place.
 * - `LEAN`: stopped at a hiding place and noticed someone peeking: it leans in.
 * - `CHASE`: after someone it saw.
 * - `LEAVE`: walking out.
 */
export const STALKER_STATES = [
  'AWAY',
  'ARRIVING',
  'ROAM',
  'SEARCH',
  'LEAN',
  'CHASE',
  'LEAVE',
] as const;
export type StalkerState = (typeof STALKER_STATES)[number];

/** How close a stalker warning is (#485): heard from afar, or close by. */
export const STALKER_WARNING_LEVELS = ['HEARD', 'NEAR'] as const;
export type StalkerWarningLevel = (typeof STALKER_WARNING_LEVELS)[number];

/** Progress of a building's task (#485), for the screen: items set, and the hold done so far. */
export interface BuildingTaskProgress {
  /** Items set in the socket, of `placeCount` (0 of 0 for a task with nothing to place). */
  placed: number;
  placeCount: number;
  /** Seconds of the hold done, of `holdSeconds`; kept across pauses. 0 of 0: no hold. */
  held: number;
  holdSeconds: number;
  done: boolean;
}

declare module './messages' {
  interface SimEventPayloads {
    /**
     * Building `buildingId` changed state, or its task moved on. Public. `full` resends every
     * building (join, reconnect): the client replaces what it had.
     */
    BUILDING_CHANGED: {
      buildingId: number;
      state: BuildingState;
      stalker: StalkerState;
      task: BuildingTaskProgress;
      full?: boolean;
    };
    /**
     * The stalker of `buildingId` is heard (`HEARD`: it woke or came in) or is close (`NEAR`).
     * Private: `audience` is the warned player. The sim catches nobody it has not warned at
     * least the building's warning time before.
     */
    STALKER_WARNING: {
      buildingId: number;
      entityId: EntityId;
      level: StalkerWarningLevel;
      x: number;
      z: number;
    };
    /**
     * The stalker stands at hiding place `spotId` of `buildingId` for `seconds` (breathing, a hand
     * on the curtain). Public. It does not know who is inside; whoever keeps still is safe.
     */
    STALKER_LINGER: {
      buildingId: number;
      entityId: EntityId;
      spotId: number;
      x: number;
      z: number;
      seconds: number;
    };
    /**
     * The stalker at hiding place `spotId` of `buildingId` turns to it: someone hiding there is
     * peeking (#485: a breath and a creak at the curtain). Public. Whoever stops peeking within
     * `seconds` is not caught; the look cost them a scare, not the pack.
     */
    STALKER_LEAN: {
      buildingId: number;
      entityId: EntityId;
      spotId: number;
      x: number;
      z: number;
      seconds: number;
    };
    /**
     * A stretch of `buildingId`'s hold is done (`stage` of `stages`): a clunk and a light coming on.
     * Public. `x, z`: the control.
     */
    BUILDING_TASK_STAGE: {
      buildingId: number;
      stage: number;
      stages: number;
      x: number;
      z: number;
    };
    /** A step of the stalker at `x, z`, heard through walls (the sound comes from there). Public. */
    STALKER_STEP: {
      buildingId: number;
      entityId: EntityId;
      x: number;
      z: number;
      running: boolean;
    };
    /**
     * `entityId` went into (`spotId` set) or came out of (`spotId` null) a hiding place of
     * `buildingId`, or began or stopped peeking. Public: others see the wardrobe door shut.
     */
    HIDE_CHANGED: {
      entityId: EntityId;
      buildingId: number;
      spotId: number | null;
      peeking: boolean;
    };
    /**
     * The stalker `stalkerId` caught `entityId` (#485). The same path as dying follows
     * (`PLAYER_RESPAWNED` with reason `CAUGHT`); this event is for the moment itself.
     */
    PLAYER_CAUGHT: { entityId: EntityId; stalkerId: EntityId; buildingId: number };
    /**
     * `entityId` went into (`inside`) or came out of `buildingId`. Public. While a player is
     * inside, their crew waits at `crewWait` (world metres) by the door: chihuahuas would give
     * them away, and nothing fights inside.
     */
    BUILDING_ENTERED: {
      entityId: EntityId;
      buildingId: number;
      inside: boolean;
      crewWait: { x: number; z: number };
    };
    /**
     * `entityId` opened `buildingId`'s chest: `items` spilled beside it. Private: `audience` is
     * the player. One roll a player a building a day.
     */
    BUILDING_CHEST_OPENED: {
      entityId: EntityId;
      buildingId: number;
      items: { itemId: string; count: number }[];
    };
  }
}

declare module './intent' {
  interface IntentPayloads {
    /** A hidden player looks out through the gap (`peek: true`), or stops (#485). */
    HIDE_PEEK: { peek: boolean };
    /** A hidden player comes out (#485). Moving the stick does too. */
    HIDE_LEAVE: Record<never, never>;
  }
}
