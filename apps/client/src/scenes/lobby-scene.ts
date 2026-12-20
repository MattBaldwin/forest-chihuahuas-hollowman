import { Color, PerspectiveCamera, Scene } from 'three';
import { activeGame, closeGame, openGame } from '../net/active-game';
import { parseGameLaunch, playerProfile } from '../net/create-transport';
import { TransportError } from '../net/transport';
import { navigate } from '../router';
import { gameStore } from '../state/game-store';
import { sceneRenderPath, type SceneRenderPath } from '../engine/antialiased-path';
import type { ClientScene, SceneServices } from './types';

/**
 * The multiplayer lobby. Loading it hosts, joins or resumes a game (failures go back to the
 * menu with the reason), or adopts the open connection (`attach`, coming back from the
 * character builder). The lobby UI reads `gameStore.lobby`; when the host starts, every client
 * moves to the GAME scene, which adopts this connection instead of opening a new one. A player
 * joining a game already in progress passes straight through.
 */
export function createLobbyScene({
  renderer,
  quality,
  leaveGame,
  goTo,
}: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const cleanup: (() => void)[] = [];
  /** The scenes that adopt the connection; leaving for any other scene closes it. */
  let keepConnection = false;
  let starting = false;
  let path: SceneRenderPath | null = null;

  function startIfStarted(): void {
    if (starting || gameStore.getState().lobby?.phase !== 'IN_GAME') return;
    starting = true;
    goTo('GAME', { mode: 'MULTIPLAYER', attach: true });
  }

  return {
    id: 'LOBBY',
    pointer: 'UI',
    async load(params = {}) {
      let session = params.attach === true ? activeGame() : null;
      if (params.attach === true && !session) throw new TransportError('DISCONNECTED');
      if (!session) {
        const launch = parseGameLaunch({ ...params, mode: 'MULTIPLAYER' });
        session = await openGame(launch, playerProfile(params));
      }
      cleanup.push(session.onDisconnect((error) => leaveGame(error.playerMessage)));
      scene.background = new Color('#090c10');
      path = sceneRenderPath(renderer, quality, scene, camera);
    },
    enter() {
      // The lobby's address is the share link, so a reload or a copied URL leads back here.
      const code = activeGame()?.welcome?.code;
      if (code) navigate({ name: 'JOIN', code }, true);
      cleanup.push(gameStore.subscribe(startIfStarted));
      startIfStarted();
    },
    frame({ dt }) {
      path?.renderIfChanged(dt);
    },
    exit(next) {
      keepConnection = next === 'GAME' || next === 'BUILDER';
    },
    unload() {
      for (const off of cleanup.splice(0)) off();
      // Leaving for anything but the game or the character builder ends the connection.
      if (!keepConnection) closeGame();
      path?.dispose();
      path = null;
      scene.clear();
    },
  };
}
