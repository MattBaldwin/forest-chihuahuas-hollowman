import { BODY_FRAMES, DEFAULT_APPEARANCE, SERVER_TICK_HZ } from '@fch/protocol';
import { RingMap, worldColliders } from '@fch/worldgen';
import { PointLight, Scene } from 'three';
import type { GLTF } from '../assets/three-loaders';
import { PhysicsCameraCollider } from '../camera/camera-collider';
import { type CameraInput, ThirdPersonCamera } from '../camera/third-person-camera';
import { PlayerView } from '../characters/player-view';
import {
  type LoadedPlayerRigs,
  loadPlayerRigs,
  playerRigAssets,
  releasePlayerRigs,
} from '../characters/rig-loader';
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
import { worldForSeed, zones } from '../world';
import { GroundCoverType, LandmarkType, PoiPartType, TreeSpeciesType } from '@fch/content';
import { gameContent } from '../content';
import { createSitesView, type SitesView } from './flora/sites-view';
import { createVegetationView, type VegetationView } from './flora/vegetation-view';
import { EntityDrawer } from './entity-drawer';
import { createTerrainView, type TerrainView } from './terrain-view';
import type { ClientScene, SceneServices } from './types';

const LANTERN = 'models/lantern';
const ORIGIN = { x: 0, z: 0 } as const;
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
