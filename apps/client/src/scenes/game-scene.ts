import { DEFAULT_APPEARANCE, INPUT_BUTTON, SERVER_TICK_HZ, type EntityId } from '@fch/protocol';
import { RingMap, worldColliders } from '@fch/worldgen';
import { Group, Scene, Vector3 } from 'three';
import type { GLTF } from '../assets/three-loaders';
import { ThirdPersonCamera } from '../camera/third-person-camera';
import { aimFromYawPitch, PlayerFlashlight } from '../characters/player-flashlight';
import { PlayerView } from '../characters/player-view';
import {
  type LoadedPlayerRigs,
  loadPlayerRigs,
  playerRigAssets,
  releasePlayerRigs,
} from '../characters/rig-loader';
import { DEBUG_HANDLES } from '../debug';
import { DynamicResolution } from '../engine/dynamic-resolution';
import { CampfireView } from '../engine/lighting/campfire-view';
import {
  castPointShadows,
  type PointSource,
  SceneLighting,
} from '../engine/lighting/scene-lighting';
import { Atmosphere } from '../engine/look/atmosphere';
import { framePhases } from '../engine/perf/frame-phases';
import { gameLoadMark } from '../engine/perf/load-marks';
import { sceneDirector, type SceneDirector } from '../engine/perf/scene-director';
import { TickClock } from '../engine/tick-clock';
import { PlayerInput } from '../input/player-input';
import { activeGame, closeGame, openGame } from '../net/active-game';
import { parseGameLaunch, playerProfile } from '../net/create-transport';
import type { GameSession } from '../net/game-session';
import { TransportError } from '../net/transport';
import type { MirrorChanges } from '../net/entity-mirror';
import { INITIAL_VIEW_STATE, viewStore } from '../state/view-store';
import { worldForSeed, zones } from '../world';
import { GroundCoverType, LandmarkType, PoiPartType, TreeSpeciesType } from '@fch/content';
import { gameContent } from '../content';
import { createSitesView, type SitesView } from './flora/sites-view';
import { createVegetationView, type VegetationView } from './flora/vegetation-view';
import { createTerrainView, type TerrainView } from './terrain-view';
import type { ClientScene, SceneServices } from './types';

const LANTERN = 'models/lantern';
/** Assets the in-game scene loads (preloaded at boot so single player works offline). */
export const GAME_SCENE_ASSETS: readonly string[] = [LANTERN, ...playerRigAssets()];

/**
 * In-game scene. Everything comes through a `GameSession`, whatever the transport: the sim in
 * a Web Worker (single player) or a Colyseus room (multiplayer, connected in the lobby). Characters render from snapshots,
 * interpolated a short delay behind the authority, except the local player, which is predicted
 * (moves on input immediately) and reconciled with each snapshot.
 */
export function createGameScene({
  renderer,
  assets,
  quality,
  getSettings,
  leaveGame,
}: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new ThirdPersonCamera(undefined, quality.drawDistance);
  const views = new Map<EntityId, PlayerView>();
  let world: TerrainView | null = null;
  let vegetation: VegetationView | null = null;
  let sites: SitesView | null = null;
  let session: GameSession | null = null;
  let input: PlayerInput | null = null;
  let stopResize = () => {};
  let rigs: LoadedPlayerRigs | null = null;
  let atmosphere: Atmosphere | null = null;
  // Campfire, flashlights and lanterns under the preset's light budget (#28).
  let lighting: SceneLighting | null = null;
  let campfire: CampfireView | null = null;
  let fire: PointSource | null = null;
  const flashlights = new Map<EntityId, PlayerFlashlight>();
  // The local flashlight's switch. Presentation only until the sim owns light sources and
  // battery (#32); remote players' flashlights show as on until then.
  let localFlashlightOn = true;
  let prevButtons = 0;
  let time = 0;
  const aim = new Vector3();
  const aimPoint = new Vector3();
  // The benchmark's camera and extra load (#156); null in normal play.
  let director: SceneDirector | null = null;
  // Native resolution, dropping only while frames miss the budget (`?dynres=0` pins it, for captures).
  const dynres =
    new URLSearchParams(location.search).get('dynres') === '0'
      ? null
      : new DynamicResolution(quality.minRenderScale);
  const clock = new TickClock(SERVER_TICK_HZ);
  let firstFrameDrawn = false;

  function syncViews({ added, removed }: MirrorChanges) {
    for (const id of removed) {
      views.get(id)?.dispose();
      views.delete(id);
      flashlights.get(id)?.dispose();
      flashlights.delete(id);
    }
    // Views wait for the rig; load() syncs every entity once it is ready.
    if (!rigs) return;
    for (const id of added) {
      const entity = session?.mirror.get(id);
      if (views.has(id) || entity?.kind !== 'PLAYER') continue;
      const view = new PlayerView(rigs);
      view.setAppearance(entity.player?.appearance ?? DEFAULT_APPEARANCE);
      view.root.traverse((o) => {
        o.castShadow = true;
        o.receiveShadow = true;
      });
      castPointShadows(view.root);
      atmosphere?.applyTo(view.root);
      scene.add(view.root);
      views.set(id, view);
      // Every player holds a flashlight; only the local one casts shadows.
      if (lighting)
        flashlights.set(id, new PlayerFlashlight(lighting, id === session?.welcome?.entityId));
    }
  }

  return {
    id: 'GAME',
    pointer: 'WORLD',
    async load(params = {}) {
      gameLoadMark('load-start');
      // Connect first: if it fails, nothing else has been allocated yet. A multiplayer game
      // arrives already connected from the lobby (`attach`); single player connects here.
      if (params.attach === true) {
        session = activeGame();
        if (!session) throw new TransportError('DISCONNECTED');
      } else {
        session = await openGame(parseGameLaunch(params), playerProfile(params));
      }
      gameLoadMark('connected');
      session.onChange(syncViews);
      session.onDisconnect((error) => leaveGame(error.playerMessage));
      // Predict the local player with the sim's own movement code (same collision world).
      const { Predictor, initSim } = await import('@fch/sim');
      await initSim();
      gameLoadMark('sim-ready');
      // The world comes from the seed in WELCOME: the same one the authority collides with.
      const seed = session.welcome?.seed;
      if (seed === undefined) throw new TransportError('DISCONNECTED');
      const worldData = worldForSeed(seed);
      gameLoadMark('worldgen');
      const staticWorld = worldColliders(worldData);
      session.enablePrediction((spawn) => new Predictor({ staticWorld }, spawn));
      if (DEBUG_HANDLES) Object.assign(window, { __FCH_SESSION__: session });

      const zoneDefs = zones();
      const terrain = createTerrainView(worldData, zoneDefs, renderer.three);
      world = terrain;
      terrain.root.traverse((o) => {
        o.receiveShadow = true;
        o.castShadow = o.name === 'deadfall';
      });
      scene.add(terrain.root);
      // Trees, rocks, undergrowth and sites: drawn from the same world data the sim collides with.
      const content = gameContent();
      vegetation = createVegetationView({
        trees: worldData.trees,
        cover: worldData.cover,
        species: content.all(TreeSpeciesType),
        groundCover: content.all(GroundCoverType),
        drawDistance: quality.drawDistance,
        renderer: renderer.three,
        shadows: quality.shadows,
      });
      scene.add(vegetation.root);
      sites = createSitesView({
        pois: worldData.pois,
        landmarks: worldData.landmarks,
        parts: content.all(PoiPartType),
        landmarkDefs: content.all(LandmarkType),
        material: vegetation.materials.stone,
      });
      scene.add(sites.root);
      camera.setCollidables([...terrain.collidables, ...sites.collidables]);

      // Fog, moonlight, sky and post, tuned by the zone the player stands in (#27).
      const rings = new RingMap(worldData.seed, worldData.zones);
      atmosphere = new Atmosphere({
        renderer: renderer.three,
        scene,
        camera: camera.camera,
        quality,
        zones: zoneDefs,
        ringRadius: (x, z) => rings.ringRadius(x, z),
      });
      // The camp's fire sits at the centre of the rings. Its light radius is the look's tier 1
      // value until the sim models fuel and light (#32), which will drive `radius`/`strength`.
      const fx = new Group();
      fx.name = 'lighting';
      scene.add(fx);
      lighting = new SceneLighting(fx, { quality, groundAt: (x, z) => terrain.heightAt(x, z) });
      const groundY = terrain.heightAt(0, 0);
      campfire = new CampfireView('camp-fire');
      campfire.root.position.set(0, groundY, 0);
      scene.add(campfire.root);
      fire = lighting.addFire({ x: 0, y: groundY + 1.0, z: 0 }, atmosphere.look.fire.radius);
      atmosphere.setFire({ x: 0, y: groundY, z: 0 }, fire.radius, 1);
      gameLoadMark('scenery');

      const [lantern, loadedRigs] = await Promise.all([
        assets.acquire<GLTF>(LANTERN),
        loadPlayerRigs(assets),
      ]);
      rigs = loadedRigs;
      gameLoadMark('assets');

      lantern.scene.scale.setScalar(0.12);
      lantern.scene.position.set(1.5, terrain.heightAt(1.5, -1.5), -1.5);
      scene.add(lantern.scene);
      // The lantern's light hangs from the post's arm (offset in the model's own units).
      lantern.scene.updateMatrixWorld(true);
      lighting.attach(lantern.scene, 'LANTERN', { offset: { x: 0, y: 2.2 / 0.12, z: 0.6 / 0.12 } });

      atmosphere.applyTo(scene);
      syncViews({ added: [...session.mirror.ids()], removed: [] });
      lighting.warmUp(renderer.three, scene, camera.camera);
      stopResize = renderer.onResize((w, h) => {
        camera.setAspect(w / h);
        atmosphere?.setSize(w, h);
      });
      director = sceneDirector.get();
      director?.load({
        scene,
        world: worldData,
        heightAt: (x, z) => terrain.heightAt(x, z),
        applyLook: (root) => atmosphere?.applyTo(root),
        players: () => [...views.values()].map((v) => v.root),
      });
      gameLoadMark('loaded');
    },
    enter() {
      input = new PlayerInput(renderer.domElement, getSettings, (s) =>
        viewStore.setState({ pointerLocked: s.locked, aiming: s.aiming }),
      );
    },
    frame({ dt }) {
      if (!input || !session) return;
      // Sample one input per client tick and send it with any unacknowledged ones.
      framePhases.begin('sim');
      const ticks = Math.min(clock.advance(dt), 5);
      for (let i = 0; i < ticks; i++) {
        const cmd = input.sample(session.mirror.tick + 1);
        const pressed = cmd.buttons & ~prevButtons;
        if (pressed & INPUT_BUTTON.FLASHLIGHT) localFlashlightOn = !localFlashlightOn;
        prevButtons = cmd.buttons;
        session.sendInput(cmd);
      }
      framePhases.end('sim');
      time += dt;

      const localId = session.welcome?.entityId;
      let focus: { x: number; z: number } | null = null;
      for (const [id, view] of views) {
        // The local player is drawn from prediction (immediate); everyone else is interpolated.
        framePhases.begin('sim');
        const predicted = id === localId ? session.prediction?.render(clock.alpha, dt) : undefined;
        framePhases.end('sim');
        let t = predicted?.transform;
        let motion = predicted;
        if (!t) {
          const state = session.mirror.get(id);
          t = session.transform(id);
          if (!t || !state) continue;
          const v = state.velocity;
          motion = {
            transform: t,
            mode: state.player?.movement ?? 'IDLE',
            speed: v ? Math.hypot(v.x, v.z) : 0,
            vy: v?.y ?? 0,
          };
        }
        view.root.position.set(t.x, t.y, t.z);
        view.root.rotation.y = t.yaw;
        if (motion) view.update({ mode: motion.mode, speed: motion.speed, vy: motion.vy }, dt);
        if (id === localId) {
          focus = t;
          const { look, aiming, shoulder } = input.state;
          camera.update({ focus: t, yaw: look.yaw, pitch: look.pitch, aiming, side: shoulder }, dt);
        }
        const flashlight = flashlights.get(id);
        if (flashlight) {
          if (id === localId) {
            // The local beam points at what the crosshair is on (20 m out along the view).
            flashlight.on = localFlashlightOn;
            camera.camera.getWorldDirection(aimPoint);
            aimPoint.multiplyScalar(20).add(camera.camera.position);
            aim.copy(aimPoint).sub(flashlight.lensPosition).normalize();
            if (!Number.isFinite(aim.x) || flashlight.lensPosition.lengthSq() === 0)
              aimFromYawPitch(t.yaw, input.state.look.pitch, aim);
          } else {
            aimFromYawPitch(t.yaw, session.mirror.get(id)?.player?.pitch ?? 0, aim);
          }
          flashlight.update(view.root, aim, t.yaw, dt);
        }
      }
      const directed = director?.frame(dt, camera.camera);
      if (directed) focus = directed;
      const eye = camera.camera.position;
      vegetation?.update({ x: eye.x, z: eye.z });
      if (dynres?.update(dt)) renderer.setDynamicScale(dynres.scale);
      if (lighting && atmosphere && fire && campfire) {
        fire.radius = atmosphere.look.fire.radius;
        lighting.update(atmosphere.look, time, camera.camera.position);
        campfire.update(time, fire.level, renderer.three.getPixelRatio());
        atmosphere.setFire(fire.position, fire.radius, fire.level);
      }
      if (atmosphere) {
        atmosphere.update(dt, focus ?? { x: 0, z: 0 }, camera.camera.position);
        atmosphere.render(dt);
      } else {
        renderer.render(scene, camera.camera);
      }
      // The first frame compiles the shaders, so after it the game is really running.
      if (!firstFrameDrawn) {
        firstFrameDrawn = true;
        gameLoadMark('first-frame');
      }
    },
    exit() {
      input?.dispose();
      input = null;
      viewStore.setState(INITIAL_VIEW_STATE);
    },
    unload() {
      stopResize();
      director?.unload();
      director = null;
      closeGame();
      session = null;
      for (const view of views.values()) view.dispose();
      views.clear();
      for (const f of flashlights.values()) f.dispose();
      flashlights.clear();
      campfire?.dispose();
      campfire = null;
      lighting?.dispose();
      lighting = null;
      fire = null;
      time = 0;
      prevButtons = 0;
      localFlashlightOn = true;
      assets.release(LANTERN);
      releasePlayerRigs(assets);
      rigs = null;
      world?.dispose();
      world = null;
      sites?.dispose();
      sites = null;
      vegetation?.dispose();
      vegetation = null;
      atmosphere?.dispose();
      atmosphere = null;
      renderer.setDynamicScale(1);
      scene.clear();
    },
  };
}
