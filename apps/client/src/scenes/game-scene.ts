import { SERVER_TICK_HZ, TICK_SECONDS } from '@fch/protocol';
import { AmbientLight, Color, DirectionalLight, Fog, PointLight, Scene } from 'three';
import type { GLTF } from '../assets/three-loaders';
import { ThirdPersonCamera } from '../camera/third-person-camera';
import { TickClock } from '../engine/tick-clock';
import { PlayerInput } from '../input/player-input';
import { INITIAL_VIEW_STATE, viewStore } from '../state/view-store';
import { createCameraTestWorld, type CameraTestWorld } from './camera-test-world';
import type { ClientScene, SceneServices } from './types';

const LANTERN = 'models/lantern';
/** Stand-in walk speed for the test scene (m/s); matches the sim's default walk. */
const TEST_WALK_SPEED = 3.6;

/**
 * In-game scene. For now a camera test scene: a stand-in body walks on test
 * terrain from local input. It is visual only: once the transport and client
 * prediction land, the body follows the sim and the same input commands go to it.
 */
export function createGameScene({
  renderer,
  assets,
  quality,
  getSettings,
}: SceneServices): ClientScene {
  const scene = new Scene();
  const view = new ThirdPersonCamera(undefined, quality.drawDistance);
  const clock = new TickClock(SERVER_TICK_HZ);
  let world: CameraTestWorld;
  let input: PlayerInput | null = null;
  let stopResize = () => {};
  const prev = { x: 0, z: 0 };
  const curr = { x: 0, z: 0 };

  return {
    id: 'GAME',
    pointer: 'WORLD',
    async load() {
      scene.background = new Color('#07090b');
      scene.fog = new Fog('#0b0f12', 10, quality.drawDistance);
      scene.add(new AmbientLight('#8fa3b8', 0.35));
      const moon = new DirectionalLight('#9fb4d6', 1.2);
      moon.position.set(-4, 8, 3);
      scene.add(moon);

      world = createCameraTestWorld();
      scene.add(world.root);
      view.setCollidables(world.collidables);

      const lantern = await assets.acquire<GLTF>(LANTERN);
      lantern.scene.scale.setScalar(0.12);
      lantern.scene.position.set(1.5, world.heightAt(1.5, -1.5), -1.5);
      scene.add(lantern.scene);
      const lanternLight = new PointLight('#ffb15c', 4, 8, 2);
      lanternLight.position.set(1.5, world.heightAt(1.5, -1.5) + 2.2, -0.9);
      scene.add(lanternLight);
      stopResize = renderer.onResize((w, h) => view.setAspect(w / h));
    },
    enter() {
      input = new PlayerInput(renderer.domElement, getSettings, (s) =>
        viewStore.setState({ pointerLocked: s.locked, aiming: s.aiming }),
      );
    },
    frame({ dt }) {
      if (!input) return;
      for (let i = clock.advance(dt); i > 0; i--) {
        const cmd = input.sample(clock.tick);
        prev.x = curr.x;
        prev.z = curr.z;
        const len = Math.hypot(cmd.moveX, cmd.moveY);
        if (len > 0) {
          const s = (TEST_WALK_SPEED * TICK_SECONDS) / Math.max(1, len);
          const fx = -Math.sin(cmd.yaw);
          const fz = -Math.cos(cmd.yaw);
          curr.x += (fx * cmd.moveY + -fz * cmd.moveX) * s;
          curr.z += (fz * cmd.moveY + fx * cmd.moveX) * s;
        }
      }
      const x = prev.x + (curr.x - prev.x) * clock.alpha;
      const z = prev.z + (curr.z - prev.z) * clock.alpha;
      const y = world.heightAt(x, z);
      const { look, aiming, shoulder } = input.state;
      world.player.position.set(x, y + 0.9, z);
      world.player.rotation.y = look.yaw;
      view.update(
        { focus: { x, y, z }, yaw: look.yaw, pitch: look.pitch, aiming, side: shoulder },
        dt,
      );
      renderer.render(scene, view.camera);
    },
    exit() {
      input?.dispose();
      input = null;
      viewStore.setState(INITIAL_VIEW_STATE);
    },
    unload() {
      stopResize();
      assets.release(LANTERN);
      world.dispose();
      scene.clear();
    },
  };
}
