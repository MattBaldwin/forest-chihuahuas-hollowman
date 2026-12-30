import { TEST_KIT } from './starter-kit';
import { PLAYABLE_BUILD } from './playable-build';

/**
 * A crew in the world (#465), for the supervisor's own films first: `?crew=on` turns it on, and
 * nothing else does. Test-kit and playable builds only. The midway and endgame starts then begin
 * with a crew already (the start's `crew`, #459); other starts begin with none.
 */
export function wantsCrewInWorld(search: string, allowed = TEST_KIT || PLAYABLE_BUILD): boolean {
  return allowed && new URLSearchParams(search).get('crew') === 'on';
}

/**
 * Who each start brings (agent's choice): every role once by the endgame. Midway: a guardian and a
 * striker. Endgame: a guardian, a striker, a scout and a warden, rarer ones.
 */
export const CREW_AT_START: Readonly<Record<string, readonly string[]>> = {
  'start-scenario.midway': ['chihuahua.standard', 'chihuahua.mohawk'],
  'start-scenario.endgame': [
    'chihuahua.gravewatch',
    'chihuahua.thunder',
    'chihuahua.hush',
    'chihuahua.lantern',
  ],
};
