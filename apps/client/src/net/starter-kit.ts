import { ItemType, type ContentRegistry } from '@fch/content';
import { PHASES, type Phase } from '@fch/protocol';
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

/**
 * Where a test launch asked to start: `?spawn=<resource-node id>` puts the local player in
 * front of the nearest node of that kind (#34: end-to-end tests and review captures of
 * gathering); `?spawn=deadfall` beside a sloped deadfall log (#247: review captures);
 * `?spawn=stash` in front of the camp stash (#38); `?spawn=container.supply-crate` before the
 * nearest container of that kind (#37). Honoured
 * only where `?kit=1` is; null otherwise.
 */
export function wantsTestSpawn(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): string | null {
  const spawn = allowed ? new URLSearchParams(search).get('spawn') : null;
  return spawn && /^((resource-node|container)\.[a-z0-9-]+|deadfall|stash)$/.test(spawn)
    ? spawn
    : null;
}

/**
 * The phase a test launch asked Day 1 to start at: `?phase=night` (any of `day`, `dusk`,
 * `night`, `dawn`, any case), for the end-to-end luminance guard and review captures that need
 * the night without waiting 7 minutes for it (#215). Honoured only where `?kit` is; null
 * otherwise, and for anything that is not a phase.
 */
export function wantsTestPhase(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): Phase | null {
  const phase = allowed ? new URLSearchParams(search).get('phase')?.toUpperCase() : undefined;
  return PHASES.find((p) => p === phase) ?? null;
}
