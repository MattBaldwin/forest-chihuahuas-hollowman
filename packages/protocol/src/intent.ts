import type { Appearance } from './appearance';
import type { LobbySettings } from './lobby';

/**
 * Intents are discrete player requests ("craft this", "equip that"). The server
 * (or the single-player worker) decides whether they succeed; clients never
 * apply the outcome themselves (bible Non-Negotiable #3).
 *
 * Extending: add an entry to `IntentPayloads` (in this file, or via declaration
 * merging from another module). The key is the `type` tag, the value is the
 * payload. Never rename or remove an existing entry in parallel mode.
 */
export interface IntentPayloads {
  /** Use / talk to / pick up the target entity. */
  INTERACT: { targetEntity: number };
  CRAFT: { recipeId: string; count: number };
  /**
   * Equipment: equip one unit of an inventory stack into `slot` (a `PLAYER_EQUIPMENT_SLOTS`
   * value). Whatever the slot held (both hands for a two-handed item) goes back to the inventory.
   */
  EQUIP: { itemInstanceId: number; slot: string };
  /** Equipment: move the item in `slot` back to the inventory. */
  UNEQUIP: { slot: string };
  DROP_ITEM: { itemInstanceId: number; count: number };
  /** Text chat (bible: text chat and pings only). */
  CHAT: { text: string };
  /**
   * Place a world marker at a point (#87). `pingType` is a `ping-type` content id; without it the
   * content's default type. The server checks the type and that the point is in range.
   */
  PING: { x: number; y: number; z: number; pingType?: string };
  /** Lobby: mark this player ready or not. */
  SET_READY: { ready: boolean };
  /** Lobby, host only: change some of the game settings. */
  UPDATE_LOBBY_SETTINGS: { settings: Partial<LobbySettings> };
  /** Lobby, host only: start the game (needs at least one ready player). */
  START_GAME: Record<never, never>;
  /** Lobby: change this player's look (from the character builder). Sanitized by the server. */
  SET_APPEARANCE: { appearance: Appearance };
  /**
   * Inventory: move a stack to slot `toSlot`. Onto an empty slot it moves; onto the same item
   * it merges as many units as fit; onto a different item the two swap.
   */
  MOVE_ITEM: { itemInstanceId: number; toSlot: number };
  /** Inventory: split `count` units off a stack into an empty slot (`toSlot`, or the first). */
  SPLIT_STACK: { itemInstanceId: number; count: number; toSlot?: number };
  /** Inventory: use one unit of a stack (eat, drink, load a battery). */
  USE_ITEM: { itemInstanceId: number };
  /**
   * Light (#32): switch the player's own light (their flashlight) on or off. Without `on` it
   * toggles. Fails with `NO_LIGHT`, `NOT_TOGGLEABLE`, `NO_CHARGE` (switching on an empty one) or
   * `TOO_SOON` (switched again within the sim's short switch cooldown).
   */
  TOGGLE_FLASHLIGHT: { on?: boolean };
}

export type IntentType = keyof IntentPayloads;

/** Discriminated union of every intent: `{ type: 'CRAFT', recipeId, count }`, ... */
export type Intent = { [K in IntentType]: { type: K } & IntentPayloads[K] }[IntentType];

export type IntentOf<K extends IntentType> = Extract<Intent, { type: K }>;

export function isIntentType<K extends IntentType>(intent: Intent, type: K): intent is IntentOf<K> {
  return intent.type === type;
}
