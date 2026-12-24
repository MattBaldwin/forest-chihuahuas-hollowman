import { CampPropType } from '@fch/content';
import { playerRigAssets } from '../characters/rig-loader';
import { gameContent } from '../content';
import { CAMPFIRE_TEXTURE_ASSETS } from '../engine/lighting/campfire-maps';

/** The glTF models the camp's props are drawn with (#280), from content, each once. */
export function campPropModels(): string[] {
  const refs = gameContent()
    .all(CampPropType)
    .flatMap((p) => (p.visual.type === 'MODEL' ? [p.visual.model as string] : []));
  return [...new Set(refs)].sort();
}

/**
 * Assets the in-game scene loads (preloaded at boot so single player works offline). In a module
 * of its own so the boot code can list them without importing the game scene, which loads on
 * demand (#161).
 */
export const GAME_SCENE_ASSETS: readonly string[] = [
  ...campPropModels(),
  ...CAMPFIRE_TEXTURE_ASSETS,
  ...playerRigAssets(),
];
