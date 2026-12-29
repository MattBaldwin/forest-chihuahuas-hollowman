import type { WorldStamp } from '@fch/worldgen';
import { DEBUG_HANDLES } from '../../debug';
import { PLAYABLE_BUILD, PLAYABLE_LOOK } from '../../net/playable-build';
import { pageSearch } from '../../page-search';

/**
 * The stylized look trial (#315): `?look=trial`, honoured only where the other test switches are
 * (dev and end-to-end builds, and `VITE_TEST_KIT=on` review builds). Everything it draws is behind
 * this one check; without it the game is unchanged.
 */
let chosen = false;
/** Turns the trial on or off from the menu, where the page's address can't (#315). */
export function chooseLookTrial(on: boolean): void {
  chosen = on;
}

/**
 * `&fade=off`: what the camera comes up to no longer melts away. For timing the fade on a phone,
 * with `&stats=1`: load the page with and without it.
 */
export const plainNear = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('fade') === 'off';

/**
 * `&grass=opaque`: plants that are solid shapes, not pictures of leaves, get a material that can
 * throw no pixel away. A phone's graphics chip may then skip those that end up hidden, which it
 * cannot where a shader might discard. For timing on a phone; the picture is the same.
 */
export const opaqueGrass = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('grass') === 'opaque';

/**
 * `&order=near`: what is close is drawn first, so that what it hides is never painted. For timing.
 */
export const nearFirst = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('order') === 'near';

/** `&trees=far`: a simpler model for trees more than 40 m away. For timing. */
export const farTrees = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('trees') === 'far';

/**
 * `&cover=unshaded`: ground cover with no shadows falling on it, its shadow code compiled out
 * (#412, for the slow phone: a picture pair and the speed test decide whether it stays).
 */
export const unshadedCover = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('cover') === 'unshaded';
/**
 * The camera goes over to the other shoulder for a trunk that comes too near (#412). On by default
 * in the playable build (#421); `&shoulder=off` keeps it on the player's own side, to compare.
 */
export const overShoulder = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('shoulder') !== 'off';

export function lookTrial(
  search: string,
  allowed: boolean = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on' || PLAYABLE_BUILD,
): boolean {
  // Playable build 1 (#393): the new look from the normal menu button.
  if (
    allowed &&
    PLAYABLE_BUILD &&
    PLAYABLE_LOOK &&
    new URLSearchParams(search).get('look') !== 'plain'
  )
    return true;
  return allowed && (chosen || new URLSearchParams(search).get('look') === 'trial');
}

/**
 * `&dusk=1`: the trial's light passes through a real dusk and dawn (#344), until it is approved. On
 * by default in the playable build; `&dusk=off` goes back to the old change, to compare.
 */
export const goldenDusk = (search = pageSearch()): boolean => {
  const asked = new URLSearchParams(search).get('dusk');
  return PLAYABLE_BUILD ? asked !== 'off' : asked === '1';
};

/**
 * The trial's place as data (`stamp.json`, written by `tests/look-trial-stamp.test.ts`), for the
 * workers to lay into single player's world: then its ground and everything solid on it are part
 * of the world the simulation runs in. Nothing without the trial, and an ordinary build drops it.
 */
export async function trialStamp(search: string): Promise<WorldStamp | undefined> {
  if (
    (import.meta.env.DEV ||
      import.meta.env.VITE_DEBUG_HANDLES === 'true' ||
      import.meta.env.VITE_TEST_KIT === 'on' ||
      PLAYABLE_BUILD) &&
    lookTrial(search)
  )
    return (await import('./stamp.json')).default as unknown as WorldStamp;
  return undefined;
}
