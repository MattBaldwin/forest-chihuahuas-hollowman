import { TEST_KIT } from './starter-kit';
import { PLAYABLE_BUILD } from './playable-build';

/**
 * A crew in the world (#465), for the supervisor's own films first: `?crew=on` turns it on, and
 * nothing else does. Test-kit and playable builds only. The midway and endgame starts then begin
 * with their scenario's crew, named in content; other starts begin with none.
 */
export function wantsCrewInWorld(search: string, allowed = TEST_KIT || PLAYABLE_BUILD): boolean {
  return allowed && new URLSearchParams(search).get('crew') === 'on';
}
