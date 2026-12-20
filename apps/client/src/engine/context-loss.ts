import type { WebGLRenderer } from 'three';

/**
 * How long a load waits for a lost WebGL context to come back, counted only while the page is
 * visible (a phone restores the context when the player returns to the tab). After that the load
 * fails with the normal load-error message, and Play tries again (#177).
 */
export const CONTEXT_RESTORE_TIMEOUT_MS = 20_000;

/** The WebGL context was lost during a load and did not come back in time. */
export class GraphicsContextLostError extends Error {
  readonly playerMessage =
    'The graphics device stopped responding while the game loaded. Try again, or reload the page if it keeps happening.';
  constructor() {
    super('WebGL context lost during load and not restored');
    this.name = 'GraphicsContextLostError';
  }
}

/** What three.js asks for when it creates a context, for a context first seen already lost. */
const THREE_DEFAULT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  depth: true,
  desynchronized: false,
  failIfMajorPerformanceCaveat: false,
  powerPreference: 'default',
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  stencil: false,
};

const kept = new WeakSet<object>();

/**
 * Make `getContextAttributes()` answer while the context is lost. WebGL returns `null` then, and
 * `postprocessing`'s `EffectComposer` reads `.alpha` from it in `setRenderer` and `addPass`, so a
 * post stack built during a loss threw and the game never loaded (#177).
 *
 * A context's attributes are fixed when it is created and stay the same across a restore, so the
 * last answer from the live context is the right one. Call it once while the context is live
 * (`Renderer` does, right after creating it); later calls do nothing.
 */
export function keepContextAttributes(renderer: Pick<WebGLRenderer, 'getContext'>): void {
  const gl = renderer.getContext();
  if (kept.has(gl)) return;
  kept.add(gl);
  const read = gl.getContextAttributes.bind(gl);
  let last: WebGLContextAttributes | null = read();
  gl.getContextAttributes = () => {
    const now = read();
    if (now) last = now;
    return now ?? last ?? { ...THREE_DEFAULT_ATTRIBUTES };
  };
}

/** The canvas and context a `ContextGuard` watches. */
export interface GuardedContext {
  readonly canvas: EventTarget;
  isLost(): boolean;
}

export function guardedContext(renderer: WebGLRenderer): GuardedContext {
  return { canvas: renderer.domElement, isLost: () => renderer.getContext().isContextLost() };
}

/** The part of `document` the guard reads: whether the page is visible, and when that changes. */
export type PageVisibility = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

export interface ContextGuard {
  /**
   * Resolves at once while the context is live; otherwise once it is restored. Rejects with
   * `GraphicsContextLostError` when it stays lost for `CONTEXT_RESTORE_TIMEOUT_MS`.
   */
  live(): Promise<void>;
  /** `work`, unless the context is lost and not restored in time first (then it rejects). */
  race<T>(work: Promise<T>): Promise<T>;
  /** True once the guard gave up on the context. */
  readonly failed: boolean;
  dispose(): void;
}

/**
 * Watches a WebGL context for the length of a load. GPU work (building the post stack, baking
 * impostors, the shader warm-up) waits in `live()` while the context is lost, so nothing is built
 * against a dead context, and the load fails cleanly instead of hanging if the context never
 * comes back. The time only runs while the page is visible.
 */
export function contextGuard(
  context: GuardedContext,
  {
    timeoutMs = CONTEXT_RESTORE_TIMEOUT_MS,
    doc = typeof document === 'undefined' ? undefined : document,
  }: { timeoutMs?: number; doc?: PageVisibility } = {},
): ContextGuard {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failed = false;
  let fail!: (error: Error) => void;
  const failure = new Promise<never>((_, reject) => {
    fail = reject;
  });
  failure.catch(() => undefined); // observed by `live` and `race`
  const waiters = new Set<() => void>();

  const stopTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const startTimer = () => {
    if (failed || timer !== undefined || doc?.hidden) return;
    timer = setTimeout(() => {
      timer = undefined;
      failed = true;
      fail(new GraphicsContextLostError());
    }, timeoutMs);
  };
  const onLost = () => startTimer();
  const onRestored = () => {
    stopTimer();
    for (const resolve of waiters) resolve();
    waiters.clear();
  };
  const onVisibility = () => {
    if (!context.isLost()) return;
    if (doc?.hidden) stopTimer();
    else startTimer();
  };
  context.canvas.addEventListener('webglcontextlost', onLost);
  context.canvas.addEventListener('webglcontextrestored', onRestored);
  doc?.addEventListener('visibilitychange', onVisibility);
  if (context.isLost()) startTimer();

  return {
    live() {
      if (failed) return failure;
      if (!context.isLost()) return Promise.resolve();
      // `isContextLost()` turns true before the `webglcontextlost` event, so start the clock here.
      startTimer();
      return Promise.race([new Promise<void>((resolve) => waiters.add(resolve)), failure]);
    },
    race: (work) => (failed ? failure : Promise.race([work, failure])),
    get failed() {
      return failed;
    },
    dispose() {
      stopTimer();
      waiters.clear();
      context.canvas.removeEventListener('webglcontextlost', onLost);
      context.canvas.removeEventListener('webglcontextrestored', onRestored);
      doc?.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
