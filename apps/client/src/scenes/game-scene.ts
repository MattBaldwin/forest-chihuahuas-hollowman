import { BODY_FRAMES, DEFAULT_APPEARANCE, SERVER_TICK_HZ } from '@fch/protocol';
import { RingMap, worldColliders } from '@fch/worldgen';
import { PointLight, Scene } from 'three';
import type { GLTF } from '../assets/three-loaders';
import { PhysicsCameraCollider } from '../camera/camera-collider';
import { type CameraInput, ThirdPersonCamera } from '../camera/third-person-camera';
import { PlayerView } from '../characters/player-view';
import { type LoadedPlayerRigs, loadPlayerRigs, releasePlayerRigs } from '../characters/rig-loader';
import { DEBUG_HANDLES } from '../debug';
import { DynamicResolution } from '../engine/dynamic-resolution';
import { Atmosphere } from '../engine/look/atmosphere';
import { framePhases } from '../engine/perf/frame-phases';
import { gameLoadMark } from '../engine/perf/load-marks';
import { sceneDirector, type SceneDirector } from '../engine/perf/scene-director';
import { isSoftwareRenderer, programCount, warmShaders } from '../engine/shader-warmup';
import { TickClock } from '../engine/tick-clock';
import { PlayerInput } from '../input/player-input';
import { activeGame, closeGame, openGame } from '../net/active-game';
import { parseGameLaunch, playerProfile } from '../net/create-transport';
import type { GameSession } from '../net/game-session';
import { TransportError } from '../net/transport';
import type { MirrorChanges } from '../net/entity-mirror';
import { INITIAL_VIEW_STATE, viewStore } from '../state/view-store';
import { zones } from '../world';
import { loadClientWorld, loadTexturePixels, type LoadedWorld } from '../world-worker/client-world';
import { rapierModule } from '../physics/rapier-wasm';
import { SINGLE_PLAYER_SEED } from '../net/single-player-seed';
import { provideTexturePixels, releaseTexturePixels, restoreTextures } from './flora/textures';
import { GroundCoverType, LandmarkType, PoiPartType, TreeSpeciesType } from '@fch/content';
import { gameContent } from '../content';
import { createSitesView, type SitesView } from './flora/sites-view';
import { createVegetationViewInSteps, type VegetationView } from './flora/vegetation-view';
import { EntityDrawer } from './entity-drawer';
import { GAME_SCENE_ASSETS, LANTERN } from './game-assets';
import { createTerrainView, type TerrainView } from './terrain-view';
import type { ClientScene, SceneServices } from './types';

export { GAME_SCENE_ASSETS };

const ORIGIN = { x: 0, z: 0 } as const;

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
  const views = new EntityDrawer<PlayerView>();
  // Camera collision queries the local predictor's Rapier world (the authority's colliders).
  const cameraCollider = new PhysicsCameraCollider();
  camera.setCollider(cameraCollider);
  const cameraInput: CameraInput = {
    focus: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    aiming: false,
    side: 1,
  };
  let world: TerrainView | null = null;
  let vegetation: VegetationView | null = null;
  let sites: SitesView | null = null;
  let session: GameSession | null = null;
  let input: PlayerInput | null = null;
  let stopResize = () => {};
  let stopRestore = () => {};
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
    for (const id of removed) views.remove(id)?.dispose();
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
      views.add(id, view);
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
      session.enablePrediction((spawn) => {
        const predictor = new Predictor({ staticWorld }, spawn);
        const physics = predictor.physics;
        cameraCollider.attach(physics);
        return {
          predict: (cmd) => predictor.predict(cmd),
          reconcile: (server, ack, pending, exact) =>
            predictor.reconcile(server, ack, pending, exact),
          get state() {
            return predictor.state;
          },
          get synced() {
            return predictor.synced;
          },
          dispose: () => {
            cameraCollider.detach(physics);
            predictor.dispose();
          },
        };
      });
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
      // Every procedural texture exists now: drop pixels none of them took (they would pin the
      // worker's whole buffer), and rebuild the freed pixels if the GL context is lost (#161).
      releaseTexturePixels();
      const canvas = renderer.domElement;
      const onRestored = () => void restoreTextures(() => loadTexturePixels());
      canvas.addEventListener('webglcontextrestored', onRestored);
      stopRestore = () => canvas.removeEventListener('webglcontextrestored', onRestored);
      await yieldToMain();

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

      // Size the camera and the post targets before the warm-up (`onResize` applies the current
      // size at once), so the warm-up frame draws at the size every later frame uses and the
      // first frame does not reallocate the targets (#161).
      stopResize = renderer.onResize((w, h) => {
        camera.setAspect(w / h);
        atmosphere?.setSize(w, h);
      });

      // Put the scene where the first frame will find it: the camera behind the local player,
      // the near trees and ground cover filled in around it, the zone air for that spot. The
      // warm-up frame then draws (and uploads) what the first frame draws, instead of the first
      // frame doing it all in one long task (#161).
      const start = views.draw(session, clock.alpha, 0);
      if (start) {
        cameraInput.focus = start;
        camera.update(cameraInput, 0);
      }
      vegetation.update(camera.camera.position);
      atmosphere.update(0, start ?? ORIGIN, camera.camera.position);
      await yieldToMain();

      // Compile every shader the game can need now, behind the loading screen, instead of on
      // first sight mid-play: a character of each body frame (players who join later), and one
      // frame through shadows and the post stack. Skipped on a software rasterizer (see
      // `isSoftwareRenderer`); end-to-end tests force it with `__FCH_FORCE_WARMUP__`.
      const look = atmosphere;
      const forced =
        DEBUG_HANDLES && (window as { __FCH_FORCE_WARMUP__?: boolean }).__FCH_FORCE_WARMUP__;
      const warmUp = forced || !isSoftwareRenderer(renderer.three);
      const standIns = (warmUp ? BODY_FRAMES : []).map((bodyFrame) => {
        const view = new PlayerView(loadedRigs);
        view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame });
        view.root.traverse((o) => {
          o.castShadow = true;
          o.receiveShadow = true;
        });
        look.applyTo(view.root);
        return view;
      });
      let warm: Awaited<ReturnType<typeof warmShaders>> | null = null;
      try {
        if (warmUp) {
          warm = await warmShaders(renderer.three, scene, camera.camera, {
            extras: standIns.map((v) => v.root),
            renderFrame: () => look.render(0),
            target: look.post.sceneTarget,
            pause: yieldToMain,
          });
        }
      } finally {
        for (const v of standIns) v.dispose();
      }
      if (DEBUG_HANDLES) {
        Object.assign(window, {
          __FCH_SHADERS__: { warmUp: warm, programs: () => programCount(renderer.three) },
        });
      }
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

      // The local player is drawn from prediction (immediate); everyone else is interpolated.
      const local = views.draw(session, clock.alpha, dt);
      let focus: { x: number; z: number } | null = local;
      if (local) {
        const { look, aiming, shoulder } = input.state;
        cameraInput.focus = local;
        cameraInput.yaw = look.yaw;
        cameraInput.pitch = look.pitch;
        cameraInput.aiming = aiming;
        cameraInput.side = shoulder;
        camera.update(cameraInput, dt);
      }
      const directed = director?.frame(dt, camera.camera);
      if (directed) focus = directed;
      const eye = camera.camera.position;
      vegetation?.update(eye);
      if (dynres?.update(dt)) renderer.setDynamicScale(dynres.scale);
      if (atmosphere) {
        atmosphere.update(dt, focus ?? ORIGIN, camera.camera.position);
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
      stopRestore();
      stopRestore = () => {};
      releaseTexturePixels();
      director?.unload();
      director = null;
      closeGame();
      session = null;
      views.clear((view) => view.dispose());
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
