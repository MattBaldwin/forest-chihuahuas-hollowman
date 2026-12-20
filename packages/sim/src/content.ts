import { ItemType, loadGameContent, type ContentRegistry } from '@fch/content';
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
