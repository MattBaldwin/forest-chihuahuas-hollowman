/**
 * GPU frame time through `EXT_disjoint_timer_query_webgl2` (#156). One TIME_ELAPSED query wraps
 * the whole frame; results arrive a few frames later, so queries rotate through a small pool.
 * Browsers that do not expose the extension (Safari, most phones, Firefox by default) get
 * `null`, which the overlay shows as "n/a".
 */

interface TimerExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

const POOL = 6;

export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerExt;
  private readonly free: WebGLQuery[] = [];
  private readonly pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  private last: number | null = null;

  private constructor(gl: WebGL2RenderingContext, ext: TimerExt) {
    this.gl = gl;
    this.ext = ext;
    for (let i = 0; i < POOL; i++) {
      const q = gl.createQuery();
      if (q) this.free.push(q);
    }
  }

  /** A timer for this context, or null when GPU timing is unsupported. */
  static create(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuTimer | null {
    if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext))
      return null;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
    return ext ? new GpuTimer(gl, ext) : null;
  }

  /** Call before the frame's first draw. */
  begin(): void {
    this.poll();
    if (this.active) return;
    const q = this.free.pop();
    if (!q) return; // every query is still in flight: skip timing this frame
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  /** Call after the frame's last draw. */
  end(): void {
    if (!this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  private poll(): void {
    const gl = this.gl;
    if (this.pending.length === 0) return;
    // A disjoint event (clock change, context switch, power state) invalidates every query in
    // flight, not just the oldest: discard them all. Reading the flag also clears it.
    if (gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean) {
      this.discardPending();
      return;
    }
    while (this.pending.length > 0) {
      const q = this.pending[0] as WebGLQuery;
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      this.last = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
      this.free.push(q);
    }
  }

  /** Throw away every query in flight; fresh ones replace them in the pool. */
  private discardPending(): void {
    for (const q of this.pending) {
      this.gl.deleteQuery(q);
      const fresh = this.gl.createQuery();
      if (fresh) this.free.push(fresh);
    }
    this.pending.length = 0;
  }

  /** The latest completed frame's GPU time in ms (null until one completes). */
  get ms(): number | null {
    return this.last;
  }

  /**
   * The context was lost: its queries no longer exist, so forget them without GL calls. The
   * owner makes a new timer once the context is restored.
   */
  lost(): void {
    this.free.length = 0;
    this.pending.length = 0;
    this.active = null;
  }

  dispose(): void {
    if (this.active) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    for (const q of [...this.free, ...this.pending]) this.gl.deleteQuery(q);
    this.free.length = 0;
    this.pending.length = 0;
    this.active = null;
  }
}
