/**
 * When the loading screen melts away, and how far along the melt is (#353).
 *
 * Into a game it waits until the GPU has done the game's first frame (`gpuCaughtUp`, from the
 * `gpu-caught-up` mark: a fence, which gives up after `CAUGHT_UP_CAP_MS` or on a lost context),
 * then starts on the frame after. Nothing about it depends on how quick the frames are: a phone
 * at 52 ms a frame starts as soon as a fast one. `waitCapMs` is the last resort, for a game whose
 * first frame never comes.
 *
 * The melt then runs on time shown, not on the clock: each frame adds the time since the last one,
 * at most `frameCapMs`. A frame the browser spends blocked (seconds, on a slow GPU) shows nothing
 * new, so it adds no more than that: the melt is seen instead of running out unseen.
 */
export interface MeltOptions {
  /** Into a game: wait for the GPU. Other scenes melt from the next frame. */
  waitForGpu: boolean;
  /** The melt's length in time shown (its hold, the picture's and the night's fades). */
  totalMs: number;
  /** The longest wait for the GPU, from the moment the next scene is up. */
  waitCapMs?: number;
  /** The most one frame counts as shown. */
  frameCapMs?: number;
}

/** Twice the fence's own cap (`CAUGHT_UP_CAP_MS`): only for a first frame that never comes. */
export const MELT_WAIT_CAP_MS = 3000;
/**
 * A frame up to this long counts in full, as on the clock: a slow GPU's steady frames (a quarter
 * of a second each on a software renderer) melt it in no more time than before. A longer one is
 * a frame spent blocked, and counts as this much.
 */
export const MELT_FRAME_CAP_MS = 250;

export type MeltPhase = 'waiting' | 'melting' | 'gone';

export interface MeltFrame {
  phase: MeltPhase;
  /** Time shown since the melt started. */
  shownMs: number;
  /** This is the frame the melt starts on. */
  started: boolean;
}

export class MeltTiming {
  private readonly waitForGpu: boolean;
  private readonly totalMs: number;
  private readonly waitCapMs: number;
  private readonly frameCapMs: number;
  private phase: MeltPhase = 'waiting';
  private caught = false;
  private caughtAtFrame: number | null = null;
  private frames = 0;
  private firstAt: number | null = null;
  private last = 0;
  private shown = 0;

  constructor(options: MeltOptions) {
    this.waitForGpu = options.waitForGpu;
    this.totalMs = options.totalMs;
    this.waitCapMs = options.waitCapMs ?? MELT_WAIT_CAP_MS;
    this.frameCapMs = options.frameCapMs ?? MELT_FRAME_CAP_MS;
  }

  /** The GPU has done the first frame, or its wait has ended without an answer. */
  gpuCaughtUp(): void {
    this.caught = true;
  }

  /** One animation frame, at `now` (its rAF time). */
  frame(now: number): MeltFrame {
    this.frames++;
    this.firstAt ??= now;
    if (this.phase === 'waiting') {
      if (this.caught && this.caughtAtFrame === null) this.caughtAtFrame = this.frames;
      const ready =
        !this.waitForGpu || (this.caughtAtFrame !== null && this.frames > this.caughtAtFrame);
      if (ready || now - this.firstAt >= this.waitCapMs) {
        this.phase = 'melting';
        this.last = now;
        this.shown = 0;
        return { phase: 'melting', shownMs: 0, started: true };
      }
      return { phase: 'waiting', shownMs: 0, started: false };
    }
    if (this.phase === 'melting') {
      this.shown += Math.min(Math.max(0, now - this.last), this.frameCapMs);
      this.last = now;
      if (this.shown >= this.totalMs) this.phase = 'gone';
    }
    return { phase: this.phase, shownMs: Math.min(this.shown, this.totalMs), started: false };
  }
}
