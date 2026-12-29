/** How a hand holds an item's model (#310), in the model's own space (metres). */
export interface ItemHold {
  /** The item's `asset` ref in content, as in its model. */
  readonly asset: string;
  /** The middle of the grip. */
  readonly at: readonly [number, number, number];
  /** The way it points out of the fist, past the thumb. */
  readonly along: readonly [number, number, number];
  /**
   * Its own colour times this (linear red, green, blue) in the look trial's light: photographed
   * things are greyer than what is painted there. Left out: a little darker, no other hue.
   */
  readonly painted?: readonly [number, number, number];
}

/*
 * Found by file (`holds/*.ts`, one default export each), like the models. Kept apart from them:
 * an icon is rendered from its model's file, and how a hand holds it changes no icon.
 */
const modules = import.meta.glob<ItemHold>('./holds/*.ts', { eager: true, import: 'default' });

/** Holds by asset ref. An item without one shows nothing in the hand. */
export const ITEM_HOLDS: ReadonlyMap<string, ItemHold> = new Map(
  Object.values(modules).map((h) => [h.asset, h]),
);
