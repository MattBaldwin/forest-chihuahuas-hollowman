import { DEFAULT_APPEARANCE, SERVER_TICK_HZ, type EntityId } from '@fch/protocol';
import { RingMap, worldColliders } from '@fch/worldgen';
import { PointLight, Scene } from 'three';
import type { GLTF } from '../assets/three-loaders';
import { ThirdPersonCamera } from '../camera/third-person-camera';
import { PlayerView } from '../characters/player-view';
import { type LoadedPlayerRigs, loadPlayerRigs, releasePlayerRigs } from '../characters/rig-loader';
import { DEBUG_HANDLES } from '../debug';
import { DynamicResolution } from '../engine/dynamic-resolution';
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
import { zones } from '../world';
import { loadClientWorld, type LoadedWorld } from '../world-worker/client-world';
import { rapierModule } from '../physics/rapier-wasm';
import { SINGLE_PLAYER_SEED } from '../net/single-player-seed';
import { provideTexturePixels } from './flora/textures';
import { GroundCoverType, LandmarkType, PoiPartType, TreeSpeciesType } from '@fch/content';
import { gameContent } from '../content';
import { createSitesView, type SitesView } from './flora/sites-view';
import { createVegetationViewInSteps, type VegetationView } from './flora/vegetation-view';
import { GAME_SCENE_ASSETS, LANTERN } from './game-assets';
import { createTerrainView, type TerrainView } from './terrain-view';
import type { ClientScene, SceneServices } from './types';

export { GAME_SCENE_ASSETS };

/**
 * Let the browser run a frame and handle input between the load's main-thread steps, so no
 * step joins the next into one long task (#161).
 */
const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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
      atmosphere?.applyTo(view.root);
      scene.add(view.root);
      views.set(id, view);
    }
  }

  return {
    id: 'GAME',
    pointer: 'WORLD',
    async load(params = {}) {
      gameLoadMark('load-start');
      const launch = params.attach === true ? null : parseGameLaunch(params);
      // Single player's seed is known before it connects: the world worker starts building the
      // world now, while the sim worker generates the same world for the authority (#161).
      const early: { seed: string; world: Promise<LoadedWorld> } | null =
        launch?.mode === 'SINGLE_PLAYER'
          ? { seed: SINGLE_PLAYER_SEED, world: loadClientWorld(SINGLE_PLAYER_SEED) }
          : null;
      early?.world.catch(() => undefined); // awaited below; a failed connect drops it
      // Connect first: if it fails, nothing else has been allocated yet. A multiplayer game
      // arrives already connected from the lobby (`attach`); single player connects here.
      if (!launch) {
        session = activeGame();
        if (!session) throw new TransportError('DISCONNECTED');
      } else {
        session = await openGame(launch, playerProfile(params));
      }
      gameLoadMark('connected');
      session.onChange(syncViews);
      session.onDisconnect((error) => leaveGame(error.playerMessage));
      // Predict the local player with the sim's own movement code (same collision world).
      const { Predictor, initSim } = await import('@fch/sim');
      await initSim({ wasm: rapierModule() });
      gameLoadMark('sim-ready');
      // The world comes from the seed in WELCOME: the same one the authority collides with. The
      // world worker builds it (and the terrain's buffers and the texture pixels) off the main
      // thread and transfers it here.
      const seed = session.welcome?.seed;
      if (seed === undefined) throw new TransportError('DISCONNECTED');
      const {
        world: worldData,
        terrain: terrainMesh,
        textures,
      } = await (early?.seed === seed ? early.world : loadClientWorld(seed));
      provideTexturePixels(textures);
      gameLoadMark('worldgen');
      const staticWorld = worldColliders(worldData);
      session.enablePrediction((spawn) => new Predictor({ staticWorld }, spawn));
      if (DEBUG_HANDLES) Object.assign(window, { __FCH_SESSION__: session });

      const zoneDefs = zones();
      await yieldToMain();
      const terrain = createTerrainView(worldData, zoneDefs, renderer.three, terrainMesh);
      world = terrain;
      terrain.root.traverse((o) => {
        o.receiveShadow = true;
        o.castShadow = o.name === 'deadfall';
      });
      scene.add(terrain.root);
      await yieldToMain();
      // Trees, rocks, undergrowth and sites: drawn from the same world data the sim collides with.
      const content = gameContent();
      vegetation = await createVegetationViewInSteps(
        {
          trees: worldData.trees,
          cover: worldData.cover,
          species: content.all(TreeSpeciesType),
          groundCover: content.all(GroundCoverType),
          drawDistance: quality.drawDistance,
          renderer: renderer.three,
          shadows: quality.shadows,
        },
        yieldToMain,
      );
      scene.add(vegetation.root);
      await yieldToMain();
      sites = createSitesView({
        pois: worldData.pois,
        landmarks: worldData.landmarks,
        parts: content.all(PoiPartType),
        landmarkDefs: content.all(LandmarkType),
        material: vegetation.materials.stone,
      });
      scene.add(sites.root);
      await yieldToMain();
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
      // The camp's fire sits at the centre of the rings. Until the campfire exists (#28) it gives
      // no amber, but the moon's shadows still firm up with distance from it.
      atmosphere.setFire({ x: 0, y: terrain.heightAt(0, 0), z: 0 }, atmosphere.look.fire.radius, 0);
      gameLoadMark('scenery');
      await yieldToMain();

      const [lantern, loadedRigs] = await Promise.all([
        assets.acquire<GLTF>(LANTERN),
        loadPlayerRigs(assets),
      ]);
      rigs = loadedRigs;
      gameLoadMark('assets');

      lantern.scene.scale.setScalar(0.12);
      lantern.scene.position.set(1.5, terrain.heightAt(1.5, -1.5), -1.5);
      scene.add(lantern.scene);
      const lanternLight = new PointLight('#ffb15c', 4, 8, 2);
      lanternLight.position.set(1.5, terrain.heightAt(1.5, -1.5) + 2.2, -0.9);
      scene.add(lanternLight);

      atmosphere.applyTo(scene);
      syncViews({ added: [...session.mirror.ids()], removed: [] });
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
      for (let i = 0; i < ticks; i++) session.sendInput(input.sample(session.mirror.tick + 1));
      framePhases.end('sim');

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
      }
      const directed = director?.frame(dt, camera.camera);
      if (directed) focus = directed;
      const eye = camera.camera.position;
      vegetation?.update({ x: eye.x, z: eye.z });
      if (dynres?.update(dt)) renderer.setDynamicScale(dynres.scale);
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
