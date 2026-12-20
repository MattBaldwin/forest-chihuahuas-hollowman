/**
 * The app's one audio engine (#75), created at boot and unlocked by the player's first tap,
 * click or key press anywhere (the age gate or the menu), so the game scene's audio can start
 * the moment it loads, including on iPhone.
 */
import type { AssetManager } from '../assets/asset-manager';
import { resolveAssetUrl } from '../assets/asset-url';
import { AudioEngine } from './engine';
import { installAudioUnlock, type AudioUnlock } from './unlock';

let engine: AudioEngine | null = null;
let unlock: AudioUnlock | null = null;

/** Create the engine and arm the unlock. Call once at boot. */
export function startAudio(assets: AssetManager): AudioEngine {
  if (engine) return engine;
  const created = new AudioEngine({
    resolveUrl: (ref) => {
      try {
        return resolveAssetUrl(assets.entry(ref).url);
      } catch {
        return null;
      }
    },
  });
  engine = created;
  const root = document.documentElement;
  root.dataset.audio = 'locked';
  unlock = installAudioUnlock(
    document,
    () => {
      const ctx = created.ensureContext();
      if (ctx && root.dataset.audio === 'locked') {
        // The context's state on <html data-audio>: lets any build (the WebKit check of the Pages
        // preview included) see that the first gesture unlocked audio.
        const show = () => (root.dataset.audio = ctx.state);
        ctx.addEventListener('statechange', show);
        show();
      }
      return ctx;
    },
    document,
  );
  return created;
}

/** The engine, or null before `startAudio`. */
export function audioEngine(): AudioEngine | null {
  return engine;
}

/** Resolves once audio is running (the first gesture). */
export function audioUnlocked(): Promise<void> | null {
  return unlock?.unlocked ?? null;
}
