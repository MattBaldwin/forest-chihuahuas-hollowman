import { DEBUG_HANDLES } from '../../debug';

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
export const plainNear = (search = globalThis.location?.search ?? ''): boolean =>
  new URLSearchParams(search).get('fade') === 'off';

export function lookTrial(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): boolean {
  return allowed && (chosen || new URLSearchParams(search).get('look') === 'trial');
}
