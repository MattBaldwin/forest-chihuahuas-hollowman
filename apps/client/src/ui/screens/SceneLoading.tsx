import { useEffect, type CSSProperties } from 'react';
import type { SceneId } from '../../scenes/types';
import styles from './SceneLoading.module.css';

/** How long a scene change may take before it says so (#353): quicker ones show nothing. */
export const SCENE_LOADING_DELAY_MS = 300;

/** How long the loading screen takes to melt in over the tapped screen, and out over the next. */
export const SCENE_FADE_MS = 200;

/** What the line says while `to` loads. */
export function sceneLoadingLine(to: SceneId | null): string {
  return to === 'GAME' ? 'Into the forest…' : 'Loading…';
}

/**
 * While a scene loads (#353). `shown`: its own screen, the line over an ember glow, once the
 * change has taken `SCENE_LOADING_DELAY_MS`. Before that, nothing to see: it only keeps taps and
 * keys off the screen that started the change, which stays up under it so a quick change doesn't
 * flash. `leaving`: the next scene is up and drawing under it while it melts away.
 */
export function SceneLoading({
  to,
  shown,
  leaving = false,
  onCovered,
  onGone,
}: {
  to: SceneId | null;
  shown: boolean;
  leaving?: boolean;
  /** It has melted in: the screen under it is hidden. */
  onCovered?: () => void;
  /** It has melted out: take it away. */
  onGone?: () => void;
}) {
  useEffect(() => {
    // The button that started the change keeps focus while its screen stays up; a second Enter
    // would start it again.
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  }, []);
  useEffect(() => {
    if (!leaving) return;
    // In case the fade never runs (animations off in the browser): gone a little after it would
    // have ended. Timed from the next frame, as the fade is: a timer started now would fire after
    // a busy main thread, maybe before the fade had played.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => onGone?.(), SCENE_FADE_MS + 100);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [leaving, onGone]);
  return (
    <div
      className={[styles.root, shown && styles.shown, leaving && styles.leaving]
        .filter(Boolean)
        .join(' ')}
      style={{ '--scene-fade': `${SCENE_FADE_MS}ms` } as CSSProperties}
      data-testid="scene-loading"
      data-shown={shown ? 'true' : 'false'}
      data-leaving={leaving ? 'true' : undefined}
      onAnimationEnd={(event) => {
        // Its own melt, not the line's, the glow's or the grain's animations.
        if (event.target !== event.currentTarget || event.pseudoElement) return;
        if (leaving) onGone?.();
        else if (shown) onCovered?.();
      }}
      role="status"
      aria-busy={!leaving}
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
