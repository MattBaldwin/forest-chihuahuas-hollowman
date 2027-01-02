import { TEST_KIT } from './starter-kit';
import { PLAYABLE_BUILD } from './playable-build';

/**
 * A crew in the world (#465). In the playable build it is on unless `?crew=off` (playable 10: each
 * start begins with its scenario's crew, named in content: one dog from scratch (#481), two midway,
 * four in the endgame). In a test-kit build `?crew=on` turns it on, and nothing else does.
 */
export function wantsCrewInWorld(
  search: string,
  testKit = TEST_KIT,
  playable = PLAYABLE_BUILD,
): boolean {
  const asked = new URLSearchParams(search).get('crew');
  if (playable) return asked !== 'off';
  return testKit && asked === 'on';
}
