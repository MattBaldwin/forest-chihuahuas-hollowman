import { useEffect } from 'react';
import type { SceneId } from '../../scenes/types';
import styles from './SceneLoading.module.css';

/** How long a scene change may take before it says so (#353): quicker ones show nothing. */
export const SCENE_LOADING_DELAY_MS = 300;

/** What the line says while `to` loads. */
export function sceneLoadingLine(to: SceneId | null): string {
  return to === 'GAME' ? 'Into the forest…' : 'Loading…';
}

/**
 * While a scene loads (#353). `shown`: the line over the menu's backdrop, once the change has
 * taken `SCENE_LOADING_DELAY_MS`. Before that, nothing to see: it only keeps taps and keys off the
 * screen that started the change, which stays up under it so a quick change doesn't flash.
 */
export function SceneLoading({ to, shown }: { to: SceneId | null; shown: boolean }) {
  useEffect(() => {
    // The button that started the change keeps focus while its screen stays up; a second Enter
    // would start it again.
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  }, []);
  return (
    <div
      className={shown ? `${styles.root} ${styles.shown}` : styles.root}
      data-testid="scene-loading"
      data-shown={shown ? 'true' : 'false'}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      {shown && (
        <p className={styles.line} data-testid="scene-loading-line">
          {sceneLoadingLine(to)}
        </p>
      )}
    </div>
  );
}
