import { DEBUG_HANDLES } from '../../debug';

/**
 * The stylized look trial (#315): `?look=trial`, honoured only where the other test switches are
 * (dev and end-to-end builds, and `VITE_TEST_KIT=on` review builds). Everything it draws is behind
 * this one check; without it the game is unchanged.
 */
export function lookTrial(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): boolean {
  return allowed && new URLSearchParams(search).get('look') === 'trial';
}
