/**
 * Whether the GPU has done what it was given (#353): the game's first frame, and the warm-up's
 * work queued before it. WebGL calls return before the GPU runs them, so a frame "drawn" by the
 * script may still be far from done on the GPU: on a slow GPU the loading screen
 * would melt over a picture that isn't there yet, its fade running out unseen.
 *
 * A fence (`fenceSync`) is put in the command stream after the first frame and asked each frame
 * whether it has passed, without waiting (`getSyncParameter`, never `clientWaitSync` with a time).
 * It ends:
 * - `'signalled'`: the GPU has done everything up to the fence;
 * - `'no-fence'`: no fence could be made (no WebGL 2), so there is nothing to wait for;
 * - `'lost'`: the context was lost, and a lost context answers nothing;
 * - `'gave-up'`: `CAUGHT_UP_CAP_MS` passed without an answer: the screen goes all the same.
 */
export type CaughtUp = 'signalled' | 'no-fence' | 'lost' | 'gave-up';

/** The longest the loading screen waits for the GPU after the game's first frame. */
export const CAUGHT_UP_CAP_MS = 1500;

/** The WebGL 2 calls the fence needs (a stand-in in unit tests). */
export type FenceGl = Pick<
  WebGL2RenderingContext,
  'fenceSync' | 'getSyncParameter' | 'deleteSync' | 'flush' | 'isContextLost'
>;

const SYNC_GPU_COMMANDS_COMPLETE = 0x9117;
const SYNC_STATUS = 0x9114;
const SIGNALED = 0x9119;

export class GpuCaughtUp {
  private sync: WebGLSync | null = null;
  private since = 0;
  private result: CaughtUp | null = null;

  private readonly gl: FenceGl | null;
  private readonly now: () => number;
  private readonly capMs: number;

  constructor(
    gl: FenceGl | null,
    now: () => number = () => performance.now(),
    capMs = CAUGHT_UP_CAP_MS,
  ) {
    this.gl = gl;
    this.now = now;
    this.capMs = capMs;
  }

  /** Puts the fence in, after the frame whose end it should tell. Again: a new fence. */
  start(): void {
    this.drop();
    this.result = null;
    this.since = this.now();
    const gl = this.gl;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.result = 'no-fence';
      return;
    }
    if (gl.isContextLost()) {
      this.result = 'lost';
      return;
    }
    this.sync = gl.fenceSync(SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!this.sync) {
      this.result = 'no-fence';
      return;
    }
    // Without a flush the fence may sit in the command buffer and never be reached.
    gl.flush();
  }

  /** Asks, without waiting: null while the GPU is still at it, else how it ended. */
  poll(): CaughtUp | null {
    if (this.result) return this.result;
    if (!this.sync) return null; // not started
    const gl = this.gl!;
    if (gl.isContextLost()) return this.end('lost');
    if (gl.getSyncParameter(this.sync, SYNC_STATUS) === SIGNALED) return this.end('signalled');
    if (this.now() - this.since >= this.capMs) return this.end('gave-up');
    return null;
  }

  private end(result: CaughtUp): CaughtUp {
    this.drop();
    this.result = result;
    return result;
  }

  private drop(): void {
    if (this.sync && this.gl && !this.gl.isContextLost()) this.gl.deleteSync(this.sync);
    this.sync = null;
  }
}
