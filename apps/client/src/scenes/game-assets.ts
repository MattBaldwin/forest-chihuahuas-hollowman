import { playerRigAssets } from '../characters/rig-loader';

export const LANTERN = 'models/lantern';

/**
 * Assets the in-game scene loads (preloaded at boot so single player works offline). In a module
 * of its own so the boot code can list them without importing the game scene, which loads on
 * demand (#161).
 */
export const GAME_SCENE_ASSETS: readonly string[] = [LANTERN, ...playerRigAssets()];
