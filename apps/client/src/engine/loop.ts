import { displayRefresh } from './refresh-rate';

export interface FrameInfo {
  /** Seconds since the previous frame, clamped to avoid huge steps after a tab switch. */
  dt: number;
  /** High-resolution timestamp of this frame, ms. */
  now: number;
}

/** Longest frame step we pass on (a backgrounded tab can report seconds). */
export const MAX_FRAME_DT = 0.25;

/**
 * The clock test's frame cap (#412): frames sooner than `minMs` after the last one drawn are
 * skipped (the browser's frame comes and goes; nothing is drawn or stepped). 0: no cap, always.
 */
export const frameCap = { minMs: 0 };

/**
 * requestAnimationFrame loop. It knows nothing about sim ticks: callers pair it
 * with a TickClock (or a transport) to get the interpolation alpha.
 */
export class RenderLoop {
  private handle = 0;
  private last = 0;
  private running = false;
  private readonly onFrame: (frame: FrameInfo) => void;

  constructor(onFrame: (frame: FrameInfo) => void) {
    this.onFrame = onFrame;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const frame = (now: number) => {
      if (!this.running) return;
      // 2 ms early is still on time: frames come at the display's pace, give or take.
      if (frameCap.minMs > 0 && now - this.last < frameCap.minMs - 2) {
        this.handle = requestAnimationFrame(frame);
        return;
      }
      const dt = Math.min(MAX_FRAME_DT, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      displayRefresh.observe(dt);
      this.onFrame({ dt, now });
      this.handle = requestAnimationFrame(frame);
    };
    this.handle = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.handle);
  }

  get isRunning(): boolean {
    return this.running;
  }
}
