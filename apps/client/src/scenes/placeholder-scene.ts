import { Color, PerspectiveCamera, Scene } from 'three';
import type { ClientScene, PointerOwner, SceneId, SceneServices } from './types';

/** An empty dark scene for screens whose 3D content arrives in later issues. */
export function createPlaceholderScene(id: SceneId, pointer: PointerOwner = 'UI') {
  return ({ renderer }: SceneServices): ClientScene => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    return {
      id,
      pointer,
      async load() {
        scene.background = new Color('#090c10');
      },
      frame() {
        renderer.render(scene, camera);
      },
      unload() {
        scene.clear();
      },
    };
  };
}
