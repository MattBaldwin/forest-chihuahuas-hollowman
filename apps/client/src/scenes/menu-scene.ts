import {
  Color,
  ConeGeometry,
  FogExp2,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
} from 'three';
import { createRng } from '@fch/shared';
import { sceneRenderPath, type SceneRenderPath } from '../engine/antialiased-path';
import type { ClientScene, SceneServices } from './types';

/** Main menu backdrop: a ring of dark pines around a low ember glow, camera slowly drifting. */
export function createMenuScene({ renderer, quality }: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, 0.1, 200);
  const disposables: { dispose(): void }[] = [];
  let stopResize = () => {};
  let path: SceneRenderPath | null = null;
  let ember: PointLight;
  let t = 0;

  return {
    id: 'MENU',
    pointer: 'UI',
    async load() {
      scene.background = new Color('#090c10');
      scene.fog = new FogExp2('#0e1318', 0.045);
      scene.add(new HemisphereLight('#c9d8e6', '#090c10', 0.25));
      ember = new PointLight('#ff7a2f', 6, 14, 2);
      ember.position.set(0, 0.6, 0);
      scene.add(ember);
      const groundGeo = new PlaneGeometry(200, 200);
      const groundMat = new MeshStandardMaterial({ color: '#0d1217', roughness: 1 });
      const ground = new Mesh(groundGeo, groundMat);
      ground.rotation.x = -Math.PI / 2;
      scene.add(ground);
      const coneGeo = new ConeGeometry(1, 1, 7);
      const coneMat = new MeshStandardMaterial({ color: '#121a20', roughness: 1 });
      const pines = new InstancedMesh(coneGeo, coneMat, 140);
      const rng = createRng('menu-pines');
      const m = new Matrix4();
      for (let i = 0; i < pines.count; i++) {
        const angle = rng.float(0, Math.PI * 2);
        const dist = rng.float(7, 60);
        const h = rng.float(5, 11);
        m.makeScale(rng.float(1.2, 2.2), h, rng.float(1.2, 2.2));
        m.setPosition(Math.cos(angle) * dist, h / 2, Math.sin(angle) * dist);
        pines.setMatrixAt(i, m);
      }
      scene.add(pines);
      disposables.push(groundGeo, groundMat, coneGeo, coneMat);
      path = sceneRenderPath(renderer, quality, scene, camera);
      stopResize = renderer.onResize((w, h) => {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      });
    },
    frame({ dt }) {
      t += dt;
      camera.position.set(Math.cos(t * 0.03) * 9, 2.2, Math.sin(t * 0.03) * 9);
      camera.lookAt(0, 1.2, 0);
      ember.intensity = 5.5 + Math.sin(t * 7.3) * 0.6 + Math.sin(t * 2.1) * 0.4;
      path?.render(dt);
    },
    unload() {
      stopResize();
      path?.dispose();
      path = null;
      for (const d of disposables) d.dispose();
      scene.clear();
    },
  };
}
