import { ItemType, loadGameContent, type ContentRegistry } from '@fch/content';
import type { GearLookup } from './equipment/equipment';
import type { StatItemLookup } from './equipment/stats';
import type { ItemLookup } from './inventory/inventory';

let cached: ContentRegistry | undefined;

/** The game's content, loaded and validated once per process (sims share it; it is read-only). */
export function defaultContent(): ContentRegistry {
  cached ??= loadGameContent();
  return cached;
}

/** Item rules from a content registry. */
export function itemLookup(content: ContentRegistry): ItemLookup {
  return (itemId) => content.get(ItemType, itemId);
}

/** Equipment rules (slot, wearer, two-handed) from a content registry. */
export function gearLookup(content: ContentRegistry): GearLookup {
  return (itemId) => content.get(ItemType, itemId);
}

/** Stat contributions (stats, modifiers) from a content registry. */
export function statItemLookup(content: ContentRegistry): StatItemLookup {
  return (itemId) => content.get(ItemType, itemId);
}
