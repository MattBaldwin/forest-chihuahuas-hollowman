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
 * `?spawn=stash` in front of the camp stash (#38); `?spawn=clear` on the most open ground near the
 * camp (#310: recordings of a fight with nothing in the way); `?spawn=low` before a leaning trunk to crawl
 * under (#333), `?spawn=hide` behind a trunk to hide behind, an enemy past it; `?spawn=container.supply-crate` before the
 * nearest container of that kind (#37); `?spawn=chihuahua.standard` with a wild chihuahua of that
 * type a few steps ahead, facing the player (#64: review captures of the stand-in);
 * `?spawn=enemy.practice-hollowed` with that enemy there instead (#353: a first fight with no
 * other player's body in the game). Honoured
 * only where `?kit=1` is; null otherwise.
 */
export function wantsTestSpawn(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): string | null {
  const spawn = allowed ? new URLSearchParams(search).get('spawn') : null;
  return spawn &&
    /^((resource-node|container|chihuahua|enemy|poi)\.[a-z0-9-]+|deadfall|stash|campfire|aside|clear|low|hide|wood)$/.test(
      spawn,
    )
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

/**
 * The fuel a test launch asked the camp fire to start with, in seconds of burning: `?fire=20`
 * (#397 blind review: the fire low, out with its embers, and cold, shot without waiting the
 * fire's whole burn-down). `?fire=0` starts it out. Honoured only where `?kit` is; null
 * otherwise, and for anything that is not a number of seconds.
 */
export function wantsTestFireFuel(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): number | null {
  const fire = allowed ? new URLSearchParams(search).get('fire') : null;
  if (fire === null || !/^\d+(\.\d+)?$/.test(fire)) return null;
  return Number(fire);
}

/**
 * The loot seed a test launch pinned: `?loot=<seed>` (letters, digits and dashes), so an
 * end-to-end test rolls the same finds every run (#341). Single player otherwise rolls a fresh
 * seed per game. Honoured only where `?kit` is; null otherwise.
 */
export function wantsTestLootSeed(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): string | null {
  const seed = allowed ? new URLSearchParams(search).get('loot') : null;
  return seed && /^[A-Za-z0-9-]{1,64}$/.test(seed) ? seed : null;
}

/** Whether this build has the test kit: dev and test builds, and `VITE_TEST_KIT=on` builds. */
export const TEST_KIT: boolean = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on';

/** A `start-scenario` id, as a launch may name one (`?start=midway` or the full id). */
export function scenarioId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.startsWith('start-scenario.') ? value : `start-scenario.${value}`;
  return /^start-scenario\.[a-z0-9-]+$/.test(id) ? id : null;
}

/**
 * The test start a launch asked for (#306): the `scenario` scene param, set by the menu's Test
 * starts, else `?start=<name>` (captures and end-to-end tests). Honoured only in builds with
 * the test kit; a production build never starts one. An id that names no scenario starts a new
 * game (the sim worker looks it up in content).
 */
export function wantsTestStart(
  params: Readonly<Record<string, unknown>>,
  search: string,
  allowed = TEST_KIT,
): string | null {
  if (!allowed) return null;
  return scenarioId(params.scenario) ?? scenarioId(new URLSearchParams(search).get('start'));
}

/**
 * Whether a launch turns creature spawning on (#46): the `creatures` scene param, set by Test
 * starts → Creatures (it works without a query string, as an iOS artifact preview needs), else
 * `?creatures=on`. Test-kit builds only: the shipped presets keep spawning off until the
 * creatures have their models, and a production build never turns it on.
 */
export function wantsCreatures(
  params: Readonly<Record<string, unknown>>,
  search: string,
  allowed = TEST_KIT,
): boolean {
  if (!allowed) return false;
  return params.creatures === true || new URLSearchParams(search).get('creatures') === 'on';
}

/**
 * Whether a launch simulates the camp fire (#52): fuel that burns down, a light that shrinks with
 * it, and the safe zone creatures keep out of. `?campfire=on`, test-kit builds only: every shipped
 * preset keeps it off until feeding and relighting have a button and the fire's look follows it.
 */
export function wantsCampfire(search: string, allowed = TEST_KIT): boolean {
  return allowed && new URLSearchParams(search).get('campfire') === 'on';
}

/**
 * Whether a launch keeps Mark and brings it to camp at night (#51). `?nightwaves=on`, test-kit
 * builds only: every shipped preset keeps it off until the HUD shows Mark. The wave also needs
 * creatures on (`?creatures=on`); without them the dusk summary says no wave can come. The playable
 * build (#393) has them unless `?nightwaves=off` (playable 15: to play a night without the wave).
 */
export function wantsNightWaves(search: string, allowed = TEST_KIT, playable = false): boolean {
  const asked = new URLSearchParams(search).get('nightwaves');
  if (playable) return asked !== 'off';
  return allowed && asked === 'on';
}

/**
 * Whether the night's wave brings packs of Rattlers between its attacks (#486): `?packs=on`, in
 * test-kit and playable builds. Off otherwise until the Rattler has its model and sounds.
 */
export function wantsPacks(search: string, allowed = TEST_KIT, playable = false): boolean {
  return (allowed || playable) && new URLSearchParams(search).get('packs') === 'on';
}

/**
 * Whether a launch stages scares (#491): on by default in the playable build (`?scares=off` turns
 * them off, play build 16); `?scares=on` in test-kit builds; never in a shipped one.
 */
export function wantsScares(search: string, allowed = TEST_KIT, playable = false): boolean {
  const asked = new URLSearchParams(search).get('scares');
  if (playable) return asked !== 'off';
  return allowed && asked === 'on';
}

/**
 * Whether a launch turns wild chihuahua encounters on (#64): the `chihuahuas` scene param, set by
 * Test starts → Chihuahuas, else `?chihuahuas=on`. Test-kit builds only, like creatures:
 * the shipped presets keep encounters off until chihuahuas have their models and screens.
 */
export function wantsChihuahuas(
  params: Readonly<Record<string, unknown>>,
  search: string,
  allowed = TEST_KIT,
): boolean {
  if (!allowed) return false;
  return params.chihuahuas === true || new URLSearchParams(search).get('chihuahuas') === 'on';
}
