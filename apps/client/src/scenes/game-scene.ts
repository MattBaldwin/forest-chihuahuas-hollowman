import { SERVER_TICK_HZ } from '@fch/protocol';
import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Fog,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
} from 'three';
import type { GLTF } from '../assets/three-loaders';
import { TickClock } from '../engine/tick-clock';
import type { ClientScene, SceneServices } from './types';

const LANTERN = 'models/lantern';

/** In-game scene. For now a test scene; gameplay rendering arrives with the transport (#16). */
export function createGameScene({ renderer, assets, quality }: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.1, quality.drawDistance);
  const clock = new TickClock(SERVER_TICK_HZ);
  const disposables: { dispose(): void }[] = [];
  let stopResize = () => {};
  let cube: Mesh;
  let prevYaw = 0;
  let yaw = 0;

  return {
    id: 'GAME',
    pointer: 'WORLD',
    async load() {
      scene.background = new Color('#07090b');
      scene.fog = new Fog('#0b0f12', 10, quality.drawDistance);
      camera.position.set(0, 2, 6);
      camera.lookAt(0, 0.5, 0);
      scene.add(new AmbientLight('#8fa3b8', 0.3));
      const moon = new DirectionalLight('#9fb4d6', 1.2);
      moon.position.set(-4, 8, 3);
      scene.add(moon);
      const groundGeo = new PlaneGeometry(40, 40);
      const groundMat = new MeshStandardMaterial({ color: '#1a1d17' });
      const ground = new Mesh(groundGeo, groundMat);
      ground.rotation.x = -Math.PI / 2;
      scene.add(ground);
      const boxGeo = new BoxGeometry(1, 1, 1);
      const boxMat = new MeshStandardMaterial({ color: '#6b4a2b' });
      cube = new Mesh(boxGeo, boxMat);
      cube.position.set(-1.5, 0.5, 0);
      scene.add(cube);
      disposables.push(groundGeo, groundMat, boxGeo, boxMat);

      const lantern = await assets.acquire<GLTF>(LANTERN);
      lantern.scene.scale.setScalar(0.12);
      lantern.scene.position.set(1.5, 0, 0);
      scene.add(lantern.scene);
      const lanternLight = new PointLight('#ffb15c', 4, 8, 2);
      lanternLight.position.set(1.5, 2.2, 0.6);
      scene.add(lanternLight);
      stopResize = renderer.onResize((w, h) => {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      });
    },
    frame({ dt }) {
      for (let i = clock.advance(dt); i > 0; i--) {
        prevYaw = yaw;
        yaw += 0.05;
      }
      cube.rotation.y = prevYaw + (yaw - prevYaw) * clock.alpha;
      renderer.render(scene, camera);
    },
    unload() {
      stopResize();
      assets.release(LANTERN);
      for (const d of disposables) d.dispose();
      scene.clear();
    },
  };
}
