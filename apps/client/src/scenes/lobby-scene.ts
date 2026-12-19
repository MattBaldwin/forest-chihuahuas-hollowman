import { normalizeDisplayName } from '@fch/protocol';
import { Color, PerspectiveCamera, Scene } from 'three';
import { activeGame, closeGame, openGame } from '../net/active-game';
import { parseGameLaunch } from '../net/create-transport';
import { navigate } from '../router';
import { gameStore } from '../state/game-store';
import type { ClientScene, SceneServices } from './types';

/**
 * The multiplayer lobby. Loading it hosts, joins or resumes a game (failures go back to the
 * menu with the reason). The lobby UI reads `gameStore.lobby`; when the host starts, every
 * client moves to the GAME scene, which adopts this connection instead of opening a new one.
 * A player joining a game already in progress passes straight through.
 */
export function createLobbyScene({ renderer, leaveGame, goTo }: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const cleanup: (() => void)[] = [];
  let handedOff = false;

  function startIfStarted(): void {
    if (handedOff || gameStore.getState().lobby?.phase !== 'IN_GAME') return;
    handedOff = true;
    goTo('GAME', { mode: 'MULTIPLAYER', attach: true });
  }

  return {
    id: 'LOBBY',
    pointer: 'UI',
    async load(params = {}) {
      const launch = parseGameLaunch({ ...params, mode: 'MULTIPLAYER' });
      const session = await openGame(launch, normalizeDisplayName(params.displayName));
      cleanup.push(session.onDisconnect((error) => leaveGame(error.playerMessage)));
      scene.background = new Color('#090c10');
    },
    enter() {
      // The lobby's address is the share link, so a reload or a copied URL leads back here.
      const code = activeGame()?.welcome?.code;
      if (code) navigate({ name: 'JOIN', code }, true);
      cleanup.push(gameStore.subscribe(startIfStarted));
      startIfStarted();
    },
    frame() {
      renderer.render(scene, camera);
    },
    unload() {
      for (const off of cleanup.splice(0)) off();
      // Leaving for anything but the game ends the connection.
      if (!handedOff) closeGame();
      scene.clear();
    },
  };
}
