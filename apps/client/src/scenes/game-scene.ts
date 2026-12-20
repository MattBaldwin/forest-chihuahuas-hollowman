import { SERVER_TICK_HZ, type EntityId } from '@fch/protocol';
import { worldColliders } from '@fch/worldgen';
import { AmbientLight, Color, DirectionalLight, Fog, PointLight, Scene } from 'three';
import type { GLTF } from '../assets/three-loaders';
import { ThirdPersonCamera } from '../camera/third-person-camera';
import { CharacterView } from '../characters/character-view';
import { type LoadedRig, loadRig, releaseRig, rigAssets } from '../characters/rig-loader';
import { PLACEHOLDER_RIG } from '../characters/rigs';
import { DEBUG_HANDLES } from '../debug';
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
export const GAME_SCENE_ASSETS: readonly string[] = [LANTERN, ...rigAssets(PLACEHOLDER_RIG)];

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
  const views = new Map<EntityId, CharacterView>();
  let world: TerrainView | null = null;
  let vegetation: VegetationView | null = null;
  let sites: SitesView | null = null;
  let session: GameSession | null = null;
  let input: PlayerInput | null = null;
  let stopResize = () => {};
  let rig: LoadedRig | null = null;
  const clock = new TickClock(SERVER_TICK_HZ);

  function syncViews({ added, removed }: MirrorChanges) {
    for (const id of removed) {
      views.get(id)?.dispose();
      views.delete(id);
    }
    // Views wait for the rig; load() syncs every entity once it is ready.
    if (!rig) return;
    for (const id of added) {
      const entity = session?.mirror.get(id);
      if (views.has(id) || entity?.kind !== 'PLAYER') continue;
      const view = new CharacterView(PLACEHOLDER_RIG, rig.source, rig.clips);
      if (entity.player) view.setAppearance(entity.player.appearance);
      scene.add(view.root);
      views.set(id, view);
    }
  }

  return {
    id: 'GAME',
    pointer: 'WORLD',
    async load(params = {}) {
      // Connect first: if it fails, nothing else has been allocated yet. A multiplayer game
      // arrives already connected from the lobby (`attach`); single player connects here.
      if (params.attach === true) {
        session = activeGame();
        if (!session) throw new TransportError('DISCONNECTED');
      } else {
        session = await openGame(parseGameLaunch(params), playerProfile(params));
      }
      session.onChange(syncViews);
      session.onDisconnect((error) => leaveGame(error.playerMessage));
      // Predict the local player with the sim's own movement code (same collision world).
      const { Predictor, initSim } = await import('@fch/sim');
      await initSim();
      // The world comes from the seed in WELCOME: the same one the authority collides with.
      const seed = session.welcome?.seed;
      if (seed === undefined) throw new TransportError('DISCONNECTED');
      const worldData = worldForSeed(seed);
      const staticWorld = worldColliders(worldData);
      session.enablePrediction((spawn) => new Predictor({ staticWorld }, spawn));
      if (DEBUG_HANDLES) Object.assign(window, { __FCH_SESSION__: session });

      scene.background = new Color('#07090b');
      scene.fog = new Fog('#0b0f12', 10, quality.drawDistance);
      scene.add(new AmbientLight('#8fa3b8', 0.35));
      const moon = new DirectionalLight('#9fb4d6', 1.2);
      moon.position.set(-4, 8, 3);
      scene.add(moon);

      const terrain = createTerrainView(worldData, zones());
      world = terrain;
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

      const [lantern, loadedRig] = await Promise.all([
        assets.acquire<GLTF>(LANTERN),
        loadRig(assets, PLACEHOLDER_RIG),
      ]);
      rig = loadedRig;

      lantern.scene.scale.setScalar(0.12);
      lantern.scene.position.set(1.5, terrain.heightAt(1.5, -1.5), -1.5);
      scene.add(lantern.scene);
      const lanternLight = new PointLight('#ffb15c', 4, 8, 2);
      lanternLight.position.set(1.5, terrain.heightAt(1.5, -1.5) + 2.2, -0.9);
      scene.add(lanternLight);

      syncViews({ added: [...session.mirror.ids()], removed: [] });
      stopResize = renderer.onResize((w, h) => camera.setAspect(w / h));
    },
    enter() {
      input = new PlayerInput(renderer.domElement, getSettings, (s) =>
        viewStore.setState({ pointerLocked: s.locked, aiming: s.aiming }),
      );
    },
    frame({ dt }) {
      if (!input || !session) return;
      // Sample one input per client tick and send it with any unacknowledged ones.
      const ticks = Math.min(clock.advance(dt), 5);
      for (let i = 0; i < ticks; i++) session.sendInput(input.sample(session.mirror.tick + 1));

      const localId = session.welcome?.entityId;
      for (const [id, view] of views) {
        // The local player is drawn from prediction (immediate); everyone else is interpolated.
        const predicted = id === localId ? session.prediction?.render(clock.alpha, dt) : undefined;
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
          const { look, aiming, shoulder } = input.state;
          camera.update({ focus: t, yaw: look.yaw, pitch: look.pitch, aiming, side: shoulder }, dt);
        }
      }
      const eye = camera.camera.position;
      vegetation?.update({ x: eye.x, z: eye.z });
      renderer.render(scene, camera.camera);
    },
    exit() {
      input?.dispose();
      input = null;
      viewStore.setState(INITIAL_VIEW_STATE);
    },
    unload() {
      stopResize();
      closeGame();
      session = null;
      for (const view of views.values()) view.dispose();
      views.clear();
      assets.release(LANTERN);
      releaseRig(assets, PLACEHOLDER_RIG);
      rig = null;
      world?.dispose();
      world = null;
      sites?.dispose();
      sites = null;
      vegetation?.dispose();
      vegetation = null;
      scene.clear();
    },
  };
}
