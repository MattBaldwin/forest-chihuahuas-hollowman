import type { ItemStackState } from './inventory';

/**
 * Equipment as clients see it. The sim owns it; clients receive it in `EQUIPMENT_CHANGED`
 * events (private to the wearer) and change it only with `EQUIP` / `UNEQUIP` intents
 * (bible Non-Negotiable #3). Other players see only `PlayerState.equipment`, the item ids of
 * the visible slots.
 *
 * Extending: add fields and enum values; never rename or remove one in parallel mode.
 */

/**
 * The physical equipment slots of a player (bible → Players). These are the `slot` values of
 * the `EQUIP` and `UNEQUIP` intents. Each maps to an item `equipSlot` kind; the two trinket
 * slots share the kind `TRINKET`.
 */
export const PLAYER_EQUIPMENT_SLOTS = [
  'HEAD',
  'BODY',
  'HANDS',
  'FEET',
  'MAIN_HAND',
  'OFF_HAND',
  'TRINKET_1',
  'TRINKET_2',
] as const;
export type PlayerEquipmentSlot = (typeof PLAYER_EQUIPMENT_SLOTS)[number];

/** Slots other players can see on the character (trinkets are carried out of sight). */
export const VISIBLE_EQUIPMENT_SLOTS = [
  'HEAD',
  'BODY',
  'HANDS',
  'FEET',
  'MAIN_HAND',
  'OFF_HAND',
] as const satisfies readonly PlayerEquipmentSlot[];
export type VisibleEquipmentSlot = (typeof VISIBLE_EQUIPMENT_SLOTS)[number];

export function isPlayerEquipmentSlot(value: unknown): value is PlayerEquipmentSlot {
  return typeof value === 'string' && (PLAYER_EQUIPMENT_SLOTS as readonly string[]).includes(value);
}

/**
 * Every slot, `null` when empty. An equipped stack always has `count` 1. A two-handed item sits
 * in `MAIN_HAND` and leaves `OFF_HAND` `null` (blocked; the item's content says `twoHanded`).
 */
export type EquipmentState = Record<PlayerEquipmentSlot, ItemStackState | null>;

/**
 * The wearer's stats after equipment (and, later, other modifiers such as chihuahua passives).
 * Keys are item stat names from content (`DAMAGE`, `ARMOR`, `LIGHT_RADIUS`, ...).
 */
export type CharacterStatsState = Record<string, number>;

/**
 * What other players see: the item id in each visible, non-empty slot. Empty slots are left
 * out, and the field is left out entirely when nothing visible is equipped (snapshot budget).
 */
export type VisibleEquipment = Partial<Record<VisibleEquipmentSlot, string>>;

/** Why equipment changed (in `EQUIPMENT_CHANGED`). */
export const EQUIPMENT_CHANGE_REASONS = [
  'EQUIPPED',
  'UNEQUIPPED',
  /** Only the stats changed, because another modifier source did (e.g. the party changed). */
  'STATS',
  /** Not a change: the full equipment, sent to its owner on join, reconnect or reload. */
  'SYNC',
  /** The wearer bled out: their gear stayed behind in their pack (#42). */
  'LEFT_BEHIND',
] as const;
export type EquipmentChangeReason = (typeof EQUIPMENT_CHANGE_REASONS)[number];

/** `INTENT_RESULT.reason` values for refused `EQUIP` / `UNEQUIP` intents. */
export const EQUIPMENT_REFUSALS = [
  /** The payload is malformed. */
  'INVALID_INTENT',
  /** `slot` is not one of `PLAYER_EQUIPMENT_SLOTS`. */
  'INVALID_SLOT',
  /** The player's inventory has no stack with that instance id. */
  'NO_SUCH_ITEM',
  /** The stack's item definition no longer exists in content. */
  'UNKNOWN_ITEM',
  /** The item has no equip slot. */
  'NOT_EQUIPPABLE',
  /** The item's `usableBy` excludes players (e.g. chihuahua gear). */
  'WRONG_USER',
  /** The item cannot go in that slot. */
  'WRONG_SLOT',
  /** `UNEQUIP` of an empty slot. */
  'SLOT_EMPTY',
  /** The items that would come off do not fit in the inventory; nothing changed. */
  'INVENTORY_FULL',
  /** The player is not in the game (or disconnected). */
  'NOT_IN_GAME',
] as const;
export type EquipmentRefusal = (typeof EQUIPMENT_REFUSALS)[number];
