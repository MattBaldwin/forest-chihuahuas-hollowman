/**
 * Inventory state as clients see it. The sim owns the real inventory; clients receive it in
 * `INVENTORY_CHANGED` events and send intents (`MOVE_ITEM`, `SPLIT_STACK`, `DROP_ITEM`,
 * `USE_ITEM`) to change it. They never change it themselves (bible Non-Negotiable #3).
 *
 * Extending: add fields and enum values; never rename or remove one in parallel mode.
 */

/** A stack of one item in one inventory slot. */
export interface ItemStackState {
  /** Unique within the sim for the stack's lifetime; intents address stacks by it. */
  instanceId: number;
  /** Content ID of the item definition, e.g. `item.wood`. */
  itemId: string;
  /** Units in the stack, 1..stackSize. */
  count: number;
}

export interface InventoryState {
  /** Number of slots. */
  capacity: number;
  /** `capacity` entries; `null` is an empty slot. */
  slots: (ItemStackState | null)[];
}

/** Why an inventory changed (in `INVENTORY_CHANGED`). */
export const INVENTORY_CHANGE_REASONS = [
  'ADDED',
  'REMOVED',
  'MOVED',
  'SPLIT',
  'DROPPED',
  'USED',
  /** A unit went from the inventory into an equipment slot (anything displaced came back). */
  'EQUIPPED',
  /** An equipped item came back into the inventory. */
  'UNEQUIPPED',
  /** Not a change: the full inventory, sent to its owner on join, reconnect or reload. */
  'SYNC',
  /** Items went from the inventory into the camp stash (#38). */
  'DEPOSITED',
  /** Items came from the camp stash into the inventory (#38). */
  'WITHDRAWN',
  /** The owner bled out: everything stayed behind in their pack (#42). */
  'LEFT_BEHIND',
  /** A craft used inputs from the inventory, or put what it made there (#307). */
  'CRAFTED',
] as const;
export type InventoryChangeReason = (typeof INVENTORY_CHANGE_REASONS)[number];

/** `INTENT_RESULT.reason` values for refused inventory intents. */
export const INVENTORY_REFUSALS = [
  /** The payload is malformed (missing or non-integer fields). */
  'INVALID_INTENT',
  /** The player has no stack with that instance id. */
  'NO_SUCH_ITEM',
  /** `count` is out of range for the stack. */
  'INVALID_COUNT',
  /** The target slot does not exist. */
  'INVALID_SLOT',
  /** No room for the result. */
  'INVENTORY_FULL',
  /** The item has no use. */
  'NOT_USABLE',
  /** The item's `usableBy` excludes this user. */
  'WRONG_USER',
  /** Using it now would do nothing (e.g. stamina already full); the item is kept. */
  'NO_EFFECT',
  /** The stack's item definition no longer exists in content. */
  'UNKNOWN_ITEM',
  /** The player is not in the game (or disconnected). */
  'NOT_IN_GAME',
  /** The player is too far from the camp stash to use it (#38). */
  'OUT_OF_REACH',
  /** No room in the camp stash for that (#38). */
  'STASH_FULL',
] as const;
export type InventoryRefusal = (typeof INVENTORY_REFUSALS)[number];

/** Snapshot state of an item lying in the world (entity kind `ITEM`). */
export interface WorldItemState {
  itemId: string;
  count: number;
  /** The tick it rots away on (common loot, #37); absent when it never does. */
  rotsAtTick?: number;
}
