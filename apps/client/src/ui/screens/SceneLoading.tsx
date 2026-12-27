import { useEffect, useState, type CSSProperties } from 'react';
import { onGameLoadMark, type GameLoadPhase } from '../../engine/perf/load-marks';
import type { SceneId } from '../../scenes/types';
import { useLoadingPicture } from './scene-loading/picture';
import styles from './SceneLoading.module.css';

/** How long a scene change may take before it says so (#353): quicker ones show nothing. */
export const SCENE_LOADING_DELAY_MS = 300;

/**
 * Melting in, 250 ms in all: the text and buttons of the tapped screen go first, then the picture
 * and the words come, so the two screens' words never cross.
 */
export const SCENE_HELD_FADE_MS = 90;
export const SCENE_FADE_IN_MS = 160;
/** Melting out over the game, 250 ms in all: the words go first, then the picture. */
export const SCENE_WORDS_OUT_MS = 100;
export const SCENE_FADE_OUT_MS = 150;
/**
 * Going into a game, the last step's mark lights as the game comes up: all four lit are held this
 * long before the words fade, so the marks are seen complete, not cut short.
 */
export const SCENE_MARKS_HOLD_MS = 120;

/**
 * The game's load steps the progress marks stand for, one mark each, lit when the step is done:
 * real steps only, never invented progress.
 */
export const SCENE_LOADING_STEPS: readonly GameLoadPhase[] = [
  'worldgen',
  'scenery',
  'assets',
  'loaded',
];

/** What the line says while `to` loads. */
export function sceneLoadingLine(to: SceneId | null): string {
  return to === 'GAME' ? 'Into the forest…' : 'Loading…';
}

/**
 * While a scene loads (#353). `shown`: its own screen, a still of the forest at night with the line
 * in its dark lower third (and, for a game, a mark for each load step), once the change has taken
 * `SCENE_LOADING_DELAY_MS`. Before that, nothing to see: it only keeps taps and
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
  const picture = useLoadingPicture();
  const hold = to === 'GAME' ? SCENE_MARKS_HOLD_MS : 0;
  const done = useLoadSteps();
  useEffect(() => {
    if (!leaving) return;
    // In case the fade never runs (animations off in the browser): gone a little after it would
    // have ended. Timed from the next frame, as the fade is: a timer started now would fire after
    // a busy main thread, maybe before the fade had played.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => onGone?.(), hold + SCENE_WORDS_OUT_MS + SCENE_FADE_OUT_MS + 100);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [leaving, onGone, hold]);
  return (
    <div
      className={[styles.root, shown && styles.shown, leaving && styles.leaving]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--held-fade': `${SCENE_HELD_FADE_MS}ms`,
          '--fade-in': `${SCENE_FADE_IN_MS}ms`,
          '--words-out': `${SCENE_WORDS_OUT_MS}ms`,
          '--fade-out': `${SCENE_FADE_OUT_MS}ms`,
          '--hold': `${hold}ms`,
        } as CSSProperties
      }
      data-testid="scene-loading"
      data-shown={shown ? 'true' : 'false'}
      data-leaving={leaving ? 'true' : undefined}
      onAnimationEnd={(event) => {
        // Its own melt, not the line's or the marks'.
        if (event.target !== event.currentTarget || event.pseudoElement) return;
        if (leaving) onGone?.();
        else if (shown) onCovered?.();
      }}
      role="status"
      aria-busy={!leaving}
      aria-live="polite"
    >
      {shown && (
        <>
          <div
            className={styles.picture}
            data-testid="scene-loading-picture"
            data-orientation={picture.orientation}
            data-ready={picture.ready ? 'true' : 'false'}
            style={picture.ready ? { backgroundImage: `url(${picture.url})` } : undefined}
            aria-hidden="true"
          />
          <div className={styles.words}>
            <p className={styles.line} data-testid="scene-loading-line">
              {sceneLoadingLine(to)}
            </p>
            {to === 'GAME' && (
              <ol className={styles.steps} data-testid="scene-loading-steps" aria-hidden="true">
                {SCENE_LOADING_STEPS.map((step) => (
                  <li
                    key={step}
                    className={styles.step}
                    data-step={step}
                    data-done={done.has(step) ? 'true' : 'false'}
                  />
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The game's load steps done since this loading screen came up. It comes up with the tap, before
 * the load starts, so a step from an earlier game is never counted.
 */
function useLoadSteps(): ReadonlySet<GameLoadPhase> {
  const [done, setDone] = useState<ReadonlySet<GameLoadPhase>>(() => new Set());
  useEffect(
    () =>
      onGameLoadMark((phase) =>
        setDone((was) => (phase === 'load-start' ? new Set() : new Set(was).add(phase))),
      ),
    [],
  );
  return done;
}
