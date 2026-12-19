import { createBuilderScene } from './builder-scene';
import { createGameScene } from './game-scene';
import { createLobbyScene } from './lobby-scene';
import { createMenuScene } from './menu-scene';
import { createPlaceholderScene } from './placeholder-scene';
import type { SceneFactory, SceneId } from './types';

export const SCENE_FACTORIES: Readonly<Record<SceneId, SceneFactory>> = {
  MENU: createMenuScene,
  LOBBY: createLobbyScene,
  BUILDER: createBuilderScene,
  GAME: createGameScene,
  ENDING: createPlaceholderScene('ENDING'),
};
