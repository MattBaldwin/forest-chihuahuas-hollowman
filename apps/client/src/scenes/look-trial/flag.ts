import type { WorldStamp } from '@fch/worldgen';
import { DEBUG_HANDLES } from '../../debug';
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
 * `&shoulder=over`: the camera keeps its distance, swings round the player for a trunk and looks
 * over tents, and a tree that would hide them goes before it does. Without it the camera comes in
 * for whatever stands in the way (`BlockCollider`), and a tree only goes at the lens (`LastResort`).
 */
export const overShoulder = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('shoulder') === 'over';

/**
 * `&finds=on`: the tall finds of the generated world (#450) stand by this place's trail, drawn as
 * they will be there. Its own world stays as it is until a generated one takes its place (#441).
 */
export const showFinds = (search = pageSearch()): boolean =>
  new URLSearchParams(search).get('finds') === 'on';

export function lookTrial(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): boolean {
  return allowed && (chosen || new URLSearchParams(search).get('look') === 'trial');
}

/**
 * The trial's place as data (`stamp.json`, written by `tests/look-trial-stamp.test.ts`), for the
 * workers to lay into single player's world: then its ground and everything solid on it are part
 * of the world the simulation runs in. Nothing without the trial, and an ordinary build drops it.
 */
export async function trialStamp(search: string): Promise<WorldStamp | undefined> {
  if (
    (import.meta.env.DEV ||
      import.meta.env.VITE_DEBUG_HANDLES === 'true' ||
      import.meta.env.VITE_TEST_KIT === 'on') &&
    lookTrial(search)
  )
    return (await import('./stamp.json')).default as unknown as WorldStamp;
  return undefined;
}
