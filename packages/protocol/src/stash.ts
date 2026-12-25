/**
 * The shared camp stash (#38): one container at camp that every player in the room can put
 * items into and take them out of. The sim owns it; clients see it in the public
 * `STASH_CHANGED` event and change it only through intents. Personal inventories stay personal.
 *
 * Extending: add fields and enum values; never rename or remove one in parallel mode.
 */
import type { InventoryState } from './inventory';
import type { EntityId } from './snapshot';

/** Why the stash changed (in `STASH_CHANGED`). */
export const STASH_CHANGE_REASONS = [
  /** A player put items in. */
  'DEPOSITED',
  /** A player took items out. */
  'WITHDRAWN',
  /** A player rearranged it. */
  'MOVED',
  /** A sim system took items (a thief, later). */
  'REMOVED',
  /** The game put items in without a player (a test start or a loaded save, #306). */
  'ADDED',
  /** Not a change: the whole stash, sent on join, reconnect or reload. */
  'SYNC',
] as const;
export type StashChangeReason = (typeof STASH_CHANGE_REASONS)[number];

/** Where the stash stands (its centre on the ground, metres). */
export interface StashPosition {
  x: number;
  y: number;
  z: number;
}

declare module './intent' {
  interface IntentPayloads {
    /**
     * Put `count` units of the player's stack `itemInstanceId` into the stash: into slot `toSlot`
     * (empty, or the same item with room), or wherever they fit. All or nothing. The player must
     * be within reach of the stash.
     */
    STASH_DEPOSIT: { itemInstanceId: number; count: number; toSlot?: number };
    /** Take `count` units of the stash's stack `itemInstanceId` into the player's inventory. */
    STASH_WITHDRAW: { itemInstanceId: number; count: number; toSlot?: number };
    /** Move a stash stack to another stash slot (merge with the same item, or swap). */
    STASH_MOVE: { itemInstanceId: number; toSlot: number };
  }
}

declare module './messages' {
  interface SimEventPayloads {
    /**
     * The stash `entityId` now holds `inventory`. Public: everyone sees the shared stash. `by` is
     * the player whose action changed it, when one did.
     */
    STASH_CHANGED: {
      entityId: EntityId;
      reason: StashChangeReason;
      by?: EntityId;
      position: StashPosition;
      /** How big it is for reach: players use it from within the interaction reach of its edge. */
      radius: number;
      inventory: InventoryState;
    };
    /** `entityId` opened stash `stashId` (to show it next to their pack). Private to them. */
    STASH_OPENED: { entityId: EntityId; stashId: EntityId };
  }
}
