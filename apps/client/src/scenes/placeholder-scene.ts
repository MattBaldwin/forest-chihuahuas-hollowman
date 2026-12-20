import { Color, PerspectiveCamera, Scene } from 'three';
import { sceneRenderPath, type SceneRenderPath } from '../engine/antialiased-path';
import type { ClientScene, PointerOwner, SceneId, SceneServices } from './types';

/** An empty dark scene for screens whose 3D content arrives in later issues. */
export function createPlaceholderScene(id: SceneId, pointer: PointerOwner = 'UI') {
  return ({ renderer, quality }: SceneServices): ClientScene => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    let path: SceneRenderPath | null = null;
    return {
      id,
      pointer,
      async load() {
        scene.background = new Color('#090c10');
        path = sceneRenderPath(renderer, quality, scene, camera);
      },
      frame({ dt }) {
        path?.renderIfChanged(dt);
      },
      unload() {
        path?.dispose();
        path = null;
        scene.clear();
      },
    };
  };
}
