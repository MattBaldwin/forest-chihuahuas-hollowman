import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import {
  gameLoadMark,
  hasGameLoadMark,
  onGameLoadMark,
  type GameLoadPhase,
} from '../../engine/perf/load-marks';
import type { SceneId } from '../../scenes/types';
import { MeltTiming } from './scene-loading/melt-timing';
import { useLoadingPicture } from './scene-loading/picture';
import styles from './SceneLoading.module.css';

/** How long a scene change may take before it says so (#353): quicker ones show nothing. */
export const SCENE_LOADING_DELAY_MS = 300;

/**
 * Melting in, 310 ms in all: the text and buttons of the tapped screen go first, then the night
 * and the words come, so the two screens' words never cross.
 */
export const SCENE_HELD_FADE_MS = 90;
export const SCENE_FADE_IN_MS = 100;
/** The words come up sooner than the night, so there is plainly something to read as it darkens. */
export const SCENE_WORDS_IN_MS = 80;
/**
 * Then the picture comes in under the words, only once the night under it is opaque: no frame
 * mixes the tapped screen's backdrop with the picture, and the words are there throughout. The
 * night alone is a short, clean dip, not a held dark (#388). Over 240 ms at an even rate: at 120 ms
 * eased out, a film at 30 frames a second saw it come in nearly in one step.
 */
export const SCENE_PICTURE_IN_MS = 240;
/**
 * Melting out over the game: the picture goes to the night under the words, then the night to the
 * game, the words going once it is half gone. So no frame mixes the picture with the game (two
 * forests at once, #388), and the dark between them is never bare: a dip of night alone read as a
 * blank frame (#388, the loading spec's painted frames).
 */
export const SCENE_WORDS_OUT_MS = 80;
/** Eased at both ends: over 80 ms a film at 30 frames a second saw it fall in two steps (#388). */
export const SCENE_PICTURE_OUT_MS = 140;
/**
 * The night to the game, eased at both ends (#388): 110 ms read as a cut, and at 200 ms the game
 * still came up to six times the night's brightness in a blink.
 */
export const SCENE_FADE_OUT_MS = 450;
/**
 * Going into a game, the last step's mark lights as the game comes up: all three lit are held this
 * long before the screen starts to go, so the marks are seen complete, not cut short.
 */
export const SCENE_MARKS_HOLD_MS = 120;

/**
 * The game's load steps the progress marks stand for, one mark each, lit when the step is done:
 * real steps only, never invented progress, and each seen lit before the next (#388). Not
 * `assets`: the browser paints nothing between it and `loaded` (100–380 ms later), so its mark
 * only ever lit together with the last one, and waiting for a paint there costs that much.
 */
export const SCENE_LOADING_STEPS: readonly GameLoadPhase[] = ['worldgen', 'scenery', 'loaded'];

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
  const [covered, cover] = useCovered(shown);
  const pictureIn = usePictureIn(covered, shown && picture.ready ? picture.url : null);
  const hold = to === 'GAME' ? SCENE_MARKS_HOLD_MS : 0;
  const done = useLoadSteps();
  const night = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const melting = useMelt(
    leaving,
    to === 'GAME',
    hold + SCENE_PICTURE_OUT_MS + SCENE_FADE_OUT_MS,
    root,
    onGone,
  );
  return (
    <div
      ref={root}
      className={[
        styles.root,
        shown && styles.shown,
        leaving && styles.leaving,
        melting && styles.melting,
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--held-fade': `${SCENE_HELD_FADE_MS}ms`,
          '--fade-in': `${SCENE_FADE_IN_MS}ms`,
          '--words-in': `${SCENE_WORDS_IN_MS}ms`,
          '--picture-in': `${SCENE_PICTURE_IN_MS}ms`,
          '--words-out': `${SCENE_WORDS_OUT_MS}ms`,
          '--picture-out': `${SCENE_PICTURE_OUT_MS}ms`,
          '--fade-out': `${SCENE_FADE_OUT_MS}ms`,
          '--hold': `${hold}ms`,
        } as CSSProperties
      }
      data-testid="scene-loading"
      data-shown={shown ? 'true' : 'false'}
      data-leaving={leaving ? 'true' : undefined}
      data-melting={melting ? 'true' : undefined}
      onAnimationEnd={(event) => {
        // Its own melt out, or the night's melt in (the tapped screen is covered); not the
        // picture's, the line's or the marks'.
        if (event.pseudoElement) return;
        if (leaving && event.target === event.currentTarget) onGone?.();
        else if (shown && !leaving && event.target === night.current) {
          cover();
          onCovered?.();
        }
      }}
      role="status"
      aria-busy={!leaving}
      aria-live="polite"
    >
      {shown && (
        <>
          <div
            ref={night}
            className={styles.night}
            data-testid="scene-loading-night"
            aria-hidden="true"
          />
          <div className={styles.scene}>
            <div className={styles.pictureIn} aria-hidden="true">
              <div
                className={styles.picture}
                data-testid="scene-loading-picture"
                data-orientation={picture.orientation}
                data-ready={picture.ready ? 'true' : 'false'}
                data-in={pictureIn ? 'true' : undefined}
                style={picture.ready ? { backgroundImage: `url(${picture.url})` } : undefined}
                aria-hidden="true"
              />
            </div>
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
                      // The step under way: its mark pulses slowly, so a long step isn't frozen.
                      data-current={
                        step === SCENE_LOADING_STEPS.find((s) => !done.has(s)) ? 'true' : undefined
                      }
                    />
                  ))}
                </ol>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The melt out, once the next scene is up (`on`), timed by `MeltTiming` (#353): into a game, from
 * the frame after the GPU has done the game's first frame, and run on time shown, so a slow GPU
 * neither holds it up by its frame rate nor lets it run out unseen. The melt's CSS animations are
 * driven by hand (paused, set to the time shown each frame); with animations off in the browser
 * there are none, and the screen still goes once the time is shown. True while it melts; the
 * player's taps reach the game from its first frame (`input-open`).
 */
function useMelt(
  on: boolean,
  intoGame: boolean,
  totalMs: number,
  root: RefObject<HTMLElement | null>,
  onGone: (() => void) | undefined,
): boolean {
  const [melting, setMelting] = useState(false);
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (!on) {
      setMelting(false);
      return;
    }
    const timing = new MeltTiming({ waitForGpu: intoGame, totalMs });
    // The marks are cleared when a load starts: one here is this game's.
    if (intoGame && hasGameLoadMark('gpu-caught-up')) timing.gpuCaughtUp();
    const stop = onGameLoadMark((phase) => {
      if (phase === 'gpu-caught-up') timing.gpuCaughtUp();
    });
    let frame = requestAnimationFrame(function tick(now) {
      const step = timing.frame(now);
      const el = root.current;
      if (step.started) {
        // On the element now, in this frame: through React it would come a frame later.
        el?.classList.add(styles.melting!);
        el?.setAttribute('data-melting', 'true');
        setMelting(true);
        if (intoGame) gameLoadMark('input-open');
      }
      if (step.phase !== 'waiting' && el) showMeltAt(el, step.shownMs);
      if (step.phase === 'gone') {
        gone.current?.();
        return;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, [on, intoGame, totalMs, root]);
  return melting;
}

/** The melt's animations (`melt-out`, under any CSS-module name), held at `ms` of time shown. */
function showMeltAt(el: HTMLElement, ms: number): void {
  for (const a of el.getAnimations?.({ subtree: true }) ?? []) {
    if (!(a as CSSAnimation).animationName?.includes('melt-out')) continue;
    if (a.playState !== 'paused') a.pause();
    a.currentTime = ms;
  }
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

/**
 * When the picture may start to come in: once the night under it is opaque (`covered`), and the
 * picture is decoded (`decode()` on the same picture) and a frame has been painted with it on the
 * screen, all but invisible. So its decode and its upload to the GPU are done before the fade
 * starts, the fade is seen whole, and it never mixes with the tapped screen (#388).
 */
function usePictureIn(covered: boolean, url: string | null): boolean {
  const [painted, setPainted] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const image = new Image();
    image.src = url;
    image
      .decode()
      .catch(() => {})
      .then(() => {
        // The first callback runs before the frame that paints it; the second after that frame.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (!cancelled) setPainted(url);
          }),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [url]);
  return covered && painted !== null && painted === url;
}

/**
 * True once the night is opaque over the tapped screen: when its melt in ends, or a little after
 * it would have (the browser may run no animations).
 */
function useCovered(shown: boolean): [boolean, () => void] {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setCovered(true), SCENE_HELD_FADE_MS + SCENE_FADE_IN_MS + 100);
    return () => clearTimeout(timer);
  }, [shown]);
  return [covered, () => setCovered(true)];
}
