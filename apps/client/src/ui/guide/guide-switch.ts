import { pageSearch } from '../../page-search';

/**
 * The first minutes' guide is off on `main` (a switch, like the playable build's others, #393):
 * the playable build turns it on here. `?guide=1` turns it on for a test, `?guide=0` off.
 */
export const FIRST_MINUTES_GUIDE = true;

export function guideOn(search: string = pageSearch()): boolean {
  const asked = new URLSearchParams(search).get('guide');
  if (asked === '1') return true;
  if (asked === '0') return false;
  return FIRST_MINUTES_GUIDE;
}
