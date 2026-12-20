import { createMenuScene } from './menu-scene';
import { createPlaceholderScene } from './placeholder-scene';
import type { SceneFactory, SceneId } from './types';

/**
 * Only the menu scene is in the first bundle. The others, and what they bring (worldgen, the
 * forest, the look, the sim's client side), load when first entered (#161); `main.ts` preloads
 * them in the background once the menu is up, so single player still works offline.
 */
export const SCENE_FACTORIES: Readonly<Record<SceneId, SceneFactory>> = {
  MENU: createMenuScene,
  LOBBY: (services) => import('./lobby-scene').then((m) => m.createLobbyScene(services)),
  BUILDER: (services) => import('./builder-scene').then((m) => m.createBuilderScene(services)),
  GAME: (services) =>
    Promise.all([import('./game-scene'), import('../audio/with-game-audio')]).then(([m, a]) =>
      a.withGameAudio(m.createGameScene(services)),
    ),
  ENDING: createPlaceholderScene('ENDING'),
};
