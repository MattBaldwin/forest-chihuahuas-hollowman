import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { onGameLoadMark, type GameLoadPhase } from '../../engine/perf/load-marks';
import type { SceneId } from '../../scenes/types';
import { LOADING_LIFE, flameBeat, lightBeat, starBeat } from './scene-loading/life';
import { LOADING_PATCHES } from './scene-loading/patches';
import { useLoadingPicture, type Orientation } from './scene-loading/picture';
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
 * Out over the game (#388 round 3): never both pictures at once. A dissolve, however eased, had a
 * half-and-half middle that read as a double exposure (the tower behind the game's post, the lit
 * window floating in the day sky). So the words and marks go first; the window, lamps and candles
 * go out (`SCENE_LIGHTS_OUT_MS`); mist rises from the clearing and covers the picture; under the
 * mist, once it is whole, the picture goes (`SCENE_MIST_COVER_MS`); and the mist thins and lifts
 * over the game (the rest of `SCENE_MIST_MS`). 1.25 s from the hold, brightness eased throughout.
 */
export const SCENE_WORDS_OUT_MS = 200;
export const SCENE_LIGHTS_OUT_MS = 300;
export const SCENE_MIST_MS = 1250;
export const SCENE_MIST_COVER_MS = 650;
/** Then the screen itself, empty by then, in about a frame. */
export const SCENE_FADE_OUT_MS = 34;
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
  const melting = useFramesRunning(leaving, root);
  useEffect(() => {
    if (!melting) return;
    // In case the fade never runs (animations off in the browser): gone a little after it would
    // have ended.
    const timer = setTimeout(() => onGone?.(), hold + SCENE_MIST_MS + SCENE_FADE_OUT_MS + 100);
    return () => clearTimeout(timer);
  }, [melting, onGone, hold]);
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
          '--lights-out': `${SCENE_LIGHTS_OUT_MS}ms`,
          '--mist': `${SCENE_MIST_MS}ms`,
          '--mist-cover': `${SCENE_MIST_COVER_MS}ms`,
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
              >
                {/* With the picture alone: before it, the plain night only. */}
                {picture.ready && <Life orientation={picture.orientation} />}
              </div>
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
          {/* The mist the game comes through: below the screen until the melt. */}
          <div className={styles.curtain} aria-hidden="true">
            <div className={styles.rise} data-testid="scene-loading-curtain" />
          </div>
        </>
      )}
    </div>
  );
}

/** A candle's flame, as a share of its glow's width. */
const FLAME_SHARE = 0.3;

/**
 * The picture's slow life (#388): a thin mist drifting over its low ground, and its lights' glows
 * flickering a little, out of step. All of it moves by opacity and transform alone, each piece on
 * its own layer, so the compositor runs it without the main thread, through the load's long
 * tasks; nothing is repainted. Drawn in the picture's own frame (as `cover` places it), so each
 * glow sits on its light whatever the screen's shape. Still with reduced motion.
 */
function Life({ orientation }: { orientation: Orientation }) {
  const life = LOADING_LIFE[orientation];
  const patches = LOADING_PATCHES[orientation];
  const box = ([left, top, width, height]: readonly number[]) => ({
    left: `${left! * 100}%`,
    top: `${top! * 100}%`,
    width: `${width! * 100}%`,
    height: `${height! * 100}%`,
  });
  return (
    <div
      className={styles.frame}
      data-orientation={orientation}
      style={{ '--aspect': life.aspect, '--mist-k': life.mistStrength } as CSSProperties}
    >
      {/*
       * Clouds drifting one way, slowly, on their own layer (#388 round 3), seen only where the
       * sky is: never over a crown or the tower.
       */}
      <div
        className={styles.sky}
        style={{ maskImage: `url(${patches.sky})`, WebkitMaskImage: `url(${patches.sky})` }}
      >
        <div
          className={styles.cloudBand}
          style={{ top: `${life.clouds.top * 100}%`, height: `${life.clouds.height * 100}%` }}
        >
          <div className={styles.clouds} data-testid="scene-loading-clouds" />
          <div className={`${styles.clouds} ${styles.cloudsFar}`} />
        </div>
      </div>
      {life.stars.map((star, i) => {
        const beat = starBeat(i);
        return (
          <div
            key={`star-${i}`}
            className={styles.star}
            data-testid="scene-loading-star"
            style={
              {
                left: `${star.x * 100}%`,
                top: `${star.y * 100}%`,
                '--twinkle': `${beat.period}s`,
                '--twinkle-delay': `${beat.delay}s`,
              } as CSSProperties
            }
          />
        );
      })}
      <div
        className={styles.mistBand}
        style={
          {
            top: `${life.mist.top * 100}%`,
            height: `${life.mist.height * 100}%`,
          } as CSSProperties
        }
      >
        <div className={styles.mist} data-testid="scene-loading-mist" />
        <div className={`${styles.mist} ${styles.mistFar}`} />
      </div>
      {life.pathMist && (
        <div
          className={`${styles.mistBand} ${styles.pathBand}`}
          style={{
            top: `${life.pathMist.top * 100}%`,
            height: `${life.pathMist.height * 100}%`,
          }}
        >
          <div
            className={`${styles.mist} ${styles.mistPath}`}
            data-testid="scene-loading-path-mist"
          />
        </div>
      )}
      {/*
       * The tower's window: the figure in it steps aside once, after a while, and back (#388
       * round 3: "one rare event"). The empty window and the figure, cut from the picture, are
       * the window as it is, so nothing changes until the figure moves.
       */}
      <div
        className={styles.window}
        style={box(life.window.glass)}
        data-testid="scene-loading-window"
      >
        <div className={styles.windowEmpty} style={{ backgroundImage: `url(${patches.empty})` }} />
        <div
          className={styles.figure}
          data-testid="scene-loading-figure"
          style={{ backgroundImage: `url(${patches.figure})` }}
        />
      </div>
      {/* The window gone out, as the game comes. */}
      <div
        className={styles.unlit}
        style={{ ...box(life.window.unlit), backgroundImage: `url(${patches.unlit})` }}
      />
      {life.lights.map((light, i) => {
        const beat = lightBeat(i);
        // The light and its pool share one beat, so the ground flickers with its lamp.
        const timing = {
          '--glow': light.glow,
          '--beat-a': `${beat.a}s`,
          '--beat-b': `${beat.b}s`,
          '--beat-delay': `${beat.delay}s`,
        };
        return [
          light.pool && (
            <div
              key={`pool-${i}`}
              className={styles.pool}
              data-testid="scene-loading-pool"
              style={
                {
                  left: `${light.pool.x * 100}%`,
                  top: `${light.pool.y * 100}%`,
                  width: `${light.pool.rx * 200}%`,
                  '--pool-aspect': light.pool.rx / light.pool.ry,
                  ...timing,
                  '--glow': light.pool.glow,
                } as CSSProperties
              }
            >
              <div className={styles.flicker}>
                <div className={styles.poolGlow} />
              </div>
            </div>
          ),
          <div
            key={i}
            className={styles.light}
            data-hot={light.hot ? 'true' : undefined}
            data-candle={light.candle ? 'true' : undefined}
            data-testid="scene-loading-light"
            style={
              {
                left: `${light.x * 100}%`,
                top: `${light.y * 100}%`,
                width: `${light.r * 200}%`,
                ...timing,
              } as CSSProperties
            }
          >
            <div className={styles.flicker}>
              <div className={styles.glow} />
            </div>
          </div>,
          // Beside its glow, not in it: the glow's own strength would dim the flame.
          light.candle && (
            <div
              key={`flame-${i}`}
              className={styles.flame}
              data-testid="scene-loading-flame"
              style={
                {
                  left: `${light.x * 100}%`,
                  top: `${light.y * 100}%`,
                  width: `${light.r * 200 * FLAME_SHARE * flameBeat(i).size}%`,
                  '--flame': `${flameBeat(i).period}s`,
                  '--flame-delay': `${flameBeat(i).delay}s`,
                } as CSSProperties
              }
            >
              <div className={styles.flameBody} />
            </div>
          ),
        ];
      })}
      {/* Each lamp gone out, as the game comes: its bright head brought down to the night. */}
      {life.lights
        .filter((light) => !light.hot && !light.candle && light !== life.lights[0])
        .map((light, i) => (
          <div
            key={`out-${i}`}
            className={styles.snuff}
            style={
              {
                left: `${light.x * 100}%`,
                top: `${light.y * 100}%`,
                width: `${light.r * 70}%`,
              } as CSSProperties
            }
          />
        ))}
    </div>
  );
}

/**
 * Whether frames run freely again since `on` turned true. The game's first frame is one long task
 * on a slow phone, and nothing is painted while it runs: a fade started with it would run out
 * unseen, and the player would see the loading screen cut, not melt. So the melt starts on the
 * first frame after a long one (the game's first frame is done), or once two frames come within
 * 50 ms of each other (there was none), or after 1.5 s whatever happens.
 */
function useFramesRunning(on: boolean, root: RefObject<HTMLElement | null>): boolean {
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!on) {
      setRunning(false);
      return;
    }
    const start = performance.now();
    // From now: the game's first frame may come before this hook's first frame.
    let last = start;
    let frame = requestAnimationFrame(function tick(now) {
      if (now - last < 50 || now - last > 100 || now - start > 1500) {
        // On the element now, in this frame: through React it would come a frame later, and the
        // first frames after the game's first are far apart on a slow phone.
        root.current?.classList.add(styles.melting!);
        root.current?.setAttribute('data-melting', 'true');
        setRunning(true);
        return;
      }
      last = now;
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [on, root]);
  return running;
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
