import type { Appearance } from '@fch/protocol';
import {
  CircleGeometry,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
} from 'three';
import { PlayerView } from '../characters/player-view';
import { DEBUG_HANDLES } from '../debug';
import { loadPlayerRigs, releasePlayerRigs } from '../characters/rig-loader';
import { activeGame, closeGame } from '../net/active-game';
import { TransportError } from '../net/transport';
import { dispatchIntent, gameStore } from '../state/game-store';
import { sceneRenderPath, type SceneRenderPath } from '../engine/antialiased-path';
import type { ClientScene, SceneId, SceneServices } from './types';

/** Turntable speed, radians per second. */
const SPIN = 0.45;

/** Where the builder goes back to: the lobby it was opened from, or the main menu. */
export function builderReturn(params: Readonly<Record<string, unknown>>): 'LOBBY' | 'MENU' {
  return params.returnTo === 'LOBBY' ? 'LOBBY' : 'MENU';
}

/**
 * The character builder: the local player's look on a slowly turning stand by the fire,
 * redrawn whenever the settings change. The builder UI edits `settings.appearance` directly.
 *
 * Opened from the lobby (`returnTo: 'LOBBY'`), it keeps the game connection: it follows the
 * lobby into the game if the host starts meanwhile, and on leaving sends the new look to the
 * server (`SET_APPEARANCE`, accepted only before the start).
 */
export function createBuilderScene({
  renderer,
  quality,
  assets,
  getSettings,
  leaveGame,
  goTo,
}: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.1, 60);
  const disposables: { dispose(): void }[] = [];
  const cleanup: (() => void)[] = [];
  let view: PlayerView | null = null;
  /** A fixed turntable angle (radians, as `root.rotation.y`) instead of the spin. */
  let heldYaw: number | null = null;
  let shown: Appearance | null = null;
  let fire: PointLight;
  let fromLobby = false;
  let starting = false;
  let keepConnection = false;
  let rigAcquired = false;
  let path: SceneRenderPath | null = null;
  let t = 0;

  function followLobbyIntoGame(): void {
    if (starting || gameStore.getState().lobby?.phase !== 'IN_GAME') return;
    starting = true;
    goTo('GAME', { mode: 'MULTIPLAYER', attach: true });
  }

  return {
    id: 'BUILDER',
    pointer: 'UI',
    async load(params = {}) {
      fromLobby = builderReturn(params) === 'LOBBY';
      if (fromLobby) {
        const session = activeGame();
        if (!session) throw new TransportError('DISCONNECTED');
        cleanup.push(session.onDisconnect((error) => leaveGame(error.playerMessage)));
      }

      scene.background = new Color('#090c10');
      scene.fog = new FogExp2('#0e1318', 0.08);
      // Moonlit key from the front so colours read true; the fire adds warmth from the side.
      scene.add(new HemisphereLight('#c9d8e6', '#1a140f', 1.1));
      const key = new DirectionalLight('#dfe8f2', 1.6);
      key.position.set(1.5, 3, 4);
      scene.add(key);
      fire = new PointLight('#ff7a2f', 6, 10, 2);
      fire.position.set(1.6, 0.5, 1.4);
      scene.add(fire);
      const rim = new PointLight('#9fb4d6', 4, 10, 2);
      rim.position.set(-1.8, 2.4, -1.6);
      scene.add(rim);
      const standGeo = new CircleGeometry(1.1, 40);
      const standMat = new MeshStandardMaterial({ color: '#141b21', roughness: 1 });
      const stand = new Mesh(standGeo, standMat);
      stand.rotation.x = -Math.PI / 2;
      scene.add(stand);
      disposables.push(standGeo, standMat);

      const rigs = await loadPlayerRigs(assets);
      rigAcquired = true;
      view = new PlayerView(rigs);
      scene.add(view.root);

      path = sceneRenderPath(renderer, quality, scene, camera);
      cleanup.push(() => {
        path?.dispose();
        path = null;
      });

      // Frame the character on the left, leaving room for the builder panel on the right.
      camera.position.set(0.9, 1.35, 4.6);
      camera.lookAt(0.9, 0.95, 0);
      cleanup.push(
        renderer.onResize((w, h) => {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        }),
      );
    },
    enter() {
      // Review screenshots (`body-frame-shots`) hold the turntable at fixed angles.
      if (DEBUG_HANDLES) {
        Object.assign(window, {
          __FCH_BUILDER__: { holdYaw: (yaw: number | null) => (heldYaw = yaw) },
        });
        cleanup.push(() => Reflect.deleteProperty(window, '__FCH_BUILDER__'));
      }
      if (!fromLobby) return;
      cleanup.push(gameStore.subscribe(followLobbyIntoGame));
      followLobbyIntoGame();
    },
    frame({ dt }) {
      t += dt;
      if (view) {
        const { appearance } = getSettings();
        if (appearance !== shown) {
          view.setAppearance(appearance);
          shown = appearance;
        }
        if (heldYaw === null) view.root.rotation.y += dt * SPIN;
        else view.root.rotation.y = heldYaw;
        view.update({ mode: 'IDLE', speed: 0, vy: 0 }, dt);
      }
      fire.intensity = 5.5 + Math.sin(t * 7.3) * 0.6 + Math.sin(t * 2.1) * 0.4;
      path?.render(dt);
    },
    exit(next: SceneId) {
      if (!fromLobby) return;
      keepConnection = next === 'LOBBY' || next === 'GAME';
      // The server decides: refused (harmlessly) if the game has started meanwhile.
      if (keepConnection)
        dispatchIntent({ type: 'SET_APPEARANCE', appearance: getSettings().appearance });
    },
    unload() {
      for (const off of cleanup.splice(0)) off();
      if (fromLobby && !keepConnection) closeGame();
      view?.dispose();
      view = null;
      if (rigAcquired) releasePlayerRigs(assets);
      for (const d of disposables) d.dispose();
      scene.clear();
    },
  };
}
