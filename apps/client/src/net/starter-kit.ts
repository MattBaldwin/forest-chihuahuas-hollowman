import { ItemType, type ContentRegistry } from '@fch/content';
import { DEBUG_HANDLES } from '../debug';

/** One stack in a starter kit. */
export interface KitStack {
  itemId: string;
  count: number;
}

/** Units of a stackable item in the kit: enough to split and merge. */
const KIT_STACK = 5;

/**
 * A test kit: one of every item in content (a few of each stackable one), in content order.
 * Nothing grants items in play yet; this lets tests, captures and the preview exercise the
 * inventory screen (#36). It reads content, so new items appear in it without code changes.
 */
export function starterKit(content: ContentRegistry): KitStack[] {
  return content.all(ItemType).map((def) => ({
    itemId: def.id,
    count: Math.min(def.stackSize, KIT_STACK),
  }));
}

/**
 * Whether this launch asked for the kit: `?kit=1`, honoured only in dev and test builds
 * (`DEBUG_HANDLES`) and in builds made with `VITE_TEST_KIT=on` (the Pages preview).
 */
export function wantsStarterKit(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): boolean {
  return allowed && new URLSearchParams(search).get('kit') === '1';
}
