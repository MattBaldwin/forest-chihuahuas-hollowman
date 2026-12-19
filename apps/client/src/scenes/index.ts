import { createGameScene } from './game-scene';
import { createMenuScene } from './menu-scene';
import { createPlaceholderScene } from './placeholder-scene';
import type { SceneFactory, SceneId } from './types';

export const SCENE_FACTORIES: Readonly<Record<SceneId, SceneFactory>> = {
  MENU: createMenuScene,
  LOBBY: createPlaceholderScene('LOBBY'),
  BUILDER: createPlaceholderScene('BUILDER'),
  GAME: createGameScene,
  ENDING: createPlaceholderScene('ENDING'),
};
