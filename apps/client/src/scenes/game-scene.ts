import {
  MAX_PLAYERS,
  type MovementMode,
  SERVER_TICK_HZ,
  type TransformState,
  TICK_MS,
} from '@fch/protocol';
import type { Sim } from '@fch/sim';
import {
  AmbientLight,
  Color,
  DirectionalLight,
  Fog,
  type Object3D,
  PointLight,
  Scene,
} from 'three';
import type { GLTF } from '../assets/three-loaders';
import { ThirdPersonCamera } from '../camera/third-person-camera';
import { CharacterView, resolveRigClips } from '../characters/character-view';
import { InterpolationBuffer, lerpTransform } from '../characters/interpolation';
import { PLACEHOLDER_RIG } from '../characters/rigs';
import { TickClock } from '../engine/tick-clock';
import { PlayerInput } from '../input/player-input';
import { INITIAL_VIEW_STATE, viewStore } from '../state/view-store';
import { botInput } from './test-bots';
import { createTestWorld, testStaticWorld, type TestWorld } from './test-world';
import type { ClientScene, SceneServices } from './types';

const LANTERN = 'models/lantern';
const LOCAL_ID = 'local';

interface RenderedPlayer {
  view: CharacterView;
  buffer: InterpolationBuffer<TransformState>;
  speed: number;
  vy: number;
  mode: MovementMode;
}

/**
 * In-game scene. Until the transport lands this is a local test scene: the sim
 * runs in-process with the local player plus scripted bots (MAX_PLAYERS in
 * total), and characters render from sim snapshots, interpolated between ticks.
 */
export function createGameScene({
  renderer,
  assets,
  quality,
  getSettings,
}: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new ThirdPersonCamera(undefined, quality.drawDistance);
  const players = new Map<string, RenderedPlayer>();
  let world: TestWorld;
  let sim: Sim;
  let input: PlayerInput | null = null;
  let stopResize = () => {};
  let rigSource: Object3D;
  let rigClips: ReturnType<typeof resolveRigClips>;
  const clock = new TickClock(SERVER_TICK_HZ);

  function spawnView(id: string) {
    const view = new CharacterView(PLACEHOLDER_RIG, rigSource, rigClips);
    scene.add(view.root);
    players.set(id, {
      view,
      buffer: new InterpolationBuffer(lerpTransform),
      speed: 0,
      vy: 0,
      mode: 'IDLE',
    });
  }

  /** Feed the latest sim state into the interpolation buffers. */
  function capture() {
    const snap = sim.snapshot();
    for (const e of Object.values(snap.entities)) {
      if (!e.player || !e.transform) continue;
      const p = players.get(e.player.playerId);
      if (!p) continue;
      p.buffer.push(snap.timeMs, e.transform);
      p.speed = e.velocity ? Math.hypot(e.velocity.x, e.velocity.z) : 0;
      p.vy = e.velocity?.y ?? 0;
      p.mode = e.player.movement;
    }
  }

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

      world = createTestWorld();
      scene.add(world.root);
      camera.setCollidables(world.collidables);

      // Loaded on demand so the sim and its physics WASM stay out of the menu's bundle.
      const { createSim, initSim } = await import('@fch/sim');
      await initSim();
      sim = createSim({
        seed: 'test-scene',
        mode: 'SINGLE_PLAYER',
        staticWorld: testStaticWorld(),
      });

      const [lantern, rig] = await Promise.all([
        assets.acquire<GLTF>(LANTERN),
        assets.acquire<GLTF>(PLACEHOLDER_RIG.asset),
      ]);
      rigSource = rig.scene;
      rigClips = resolveRigClips(PLACEHOLDER_RIG, rig.scene, rig.animations);

      lantern.scene.scale.setScalar(0.12);
      lantern.scene.position.set(1.5, world.heightAt(1.5, -1.5), -1.5);
      scene.add(lantern.scene);
      const lanternLight = new PointLight('#ffb15c', 4, 8, 2);
      lanternLight.position.set(1.5, world.heightAt(1.5, -1.5) + 2.2, -0.9);
      scene.add(lanternLight);

      for (let i = 0; i < MAX_PLAYERS; i++) {
        const id = i === 0 ? LOCAL_ID : `bot-${i}`;
        sim.addPlayer(id, { displayName: id });
        spawnView(id);
      }
      capture();
      stopResize = renderer.onResize((w, h) => camera.setAspect(w / h));
    },
    enter() {
      input = new PlayerInput(renderer.domElement, getSettings, (s) =>
        viewStore.setState({ pointerLocked: s.locked, aiming: s.aiming }),
      );
    },
    frame({ dt }) {
      if (!input) return;
      // One input per player per tick, then one sim tick (capped after a stall).
      const ticks = Math.min(clock.advance(dt), 5);
      for (let i = 0; i < ticks; i++) {
        const tick = sim.tick + 1;
        sim.applyInput(LOCAL_ID, input.sample(tick));
        for (let b = 1; b < MAX_PLAYERS; b++) sim.applyInput(`bot-${b}`, botInput(b, tick, tick));
        sim.tickOnce();
        capture();
      }

      // Render one tick behind the newest state, between the two that bracket it.
      const renderTime = sim.timeMs - TICK_MS + clock.alpha * TICK_MS;
      for (const [id, p] of players) {
        const t = p.buffer.sample(renderTime);
        if (!t) continue;
        p.view.root.position.set(t.x, t.y, t.z);
        p.view.root.rotation.y = t.yaw;
        p.view.update({ mode: p.mode, speed: p.speed, vy: p.vy }, dt);
        if (id === LOCAL_ID) {
          const { look, aiming, shoulder } = input.state;
          camera.update({ focus: t, yaw: look.yaw, pitch: look.pitch, aiming, side: shoulder }, dt);
        }
      }
      renderer.render(scene, camera.camera);
    },
    exit() {
      input?.dispose();
      input = null;
      viewStore.setState(INITIAL_VIEW_STATE);
    },
    unload() {
      stopResize();
      for (const p of players.values()) p.view.dispose();
      players.clear();
      sim.dispose();
      assets.release(LANTERN);
      assets.release(PLACEHOLDER_RIG.asset);
      world.dispose();
      scene.clear();
    },
  };
}
