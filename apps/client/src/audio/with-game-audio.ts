/**
 * Mounts the spatial audio (#75) around the game scene without touching it: the wrapper runs
 * the scene's own lifecycle, and after each frame lets the audio bridge follow the camera and
 * the game state. Audio failing to start never stops the game.
 */
import { DEFAULT_LOOK } from '../engine/look/look-settings';
import { activeCamera } from '../camera/active-camera';
import { gameContent } from '../content';
import { DEBUG_HANDLES } from '../debug';
import type { ClientScene } from '../scenes/types';
import { gameStore } from '../state/game-store';
import { activeTerrain } from '../water/active-terrain';
import { zones } from '../world';
import { audioEngine } from './audio-system';
import { GameAudio } from './game-audio';

export function withGameAudio(scene: ClientScene): ClientScene {
  let audio: GameAudio | null = null;
  const start = () => {
    const engine = audioEngine();
    if (!engine) return;
    try {
      audio = new GameAudio({
        engine,
        content: gameContent(),
        zones: zones(),
        camera: activeCamera,
        store: gameStore,
        fireRadius: DEFAULT_LOOK.fire.radius,
        terrain: activeTerrain,
      });
    } catch (error) {
      console.error('Audio could not start', error);
      audio = null;
    }
    if (DEBUG_HANDLES) Object.assign(window, { __FCH_AUDIO__: () => audio?.debug() ?? null });
  };
  const stop = () => {
    audio?.dispose();
    audio = null;
  };
  return {
    id: scene.id,
    pointer: scene.pointer,
    async load(params) {
      await scene.load(params);
      start();
    },
    enter: scene.enter ? (params) => scene.enter!(params) : undefined,
    frame(frame) {
      scene.frame(frame);
      audio?.update(frame.dt);
    },
    exit: scene.exit ? (next) => scene.exit!(next) : undefined,
    unload() {
      stop();
      scene.unload();
    },
  };
}
