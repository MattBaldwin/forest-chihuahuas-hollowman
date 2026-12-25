import { playerRigAssets } from '../characters/rig-loader';
import { CAMPFIRE_TEXTURE_ASSETS } from '../engine/lighting/campfire-maps';
import { FOREST_TEXTURE_ASSETS } from './forest/forest-maps';

export const LANTERN = 'models/lantern';
/** The shared camp stash's crate (#38). */
export const CAMP_STASH = 'models/camp-stash';

/**
 * Assets the in-game scene loads (preloaded at boot so single player works offline). In a module
 * of its own so the boot code can list them without importing the game scene, which loads on
 * demand (#161).
 */
export const GAME_SCENE_ASSETS: readonly string[] = [
  LANTERN,
  CAMP_STASH,
  ...CAMPFIRE_TEXTURE_ASSETS,
  ...FOREST_TEXTURE_ASSETS,
  ...playerRigAssets(),
];
