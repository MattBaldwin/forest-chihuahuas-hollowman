import type { WebGLRenderer } from 'three';

/** Rolling frame-rate counter (pure, testable). */
export class FpsCounter {
  private frames = 0;
  private elapsed = 0;
  private value = 0;
  private readonly windowSeconds: number;

  constructor(windowSeconds = 0.5) {
    this.windowSeconds = windowSeconds;
  }

  /** Record a frame; returns the current fps estimate. */
  frame(dt: number): number {
    this.frames++;
    this.elapsed += dt;
    if (this.elapsed >= this.windowSeconds) {
      this.value = this.frames / this.elapsed;
      this.frames = 0;
      this.elapsed = 0;
    }
    return this.value;
  }

  get fps(): number {
    return this.value;
  }
}

/** Default dev key for the stats overlay. */
export const STATS_TOGGLE_KEY = 'F3';

/**
 * Small fixed overlay with fps, draw calls and triangles. Hidden by default;
 * toggled with F3 (or `?stats=1`). Reads `renderer.info` after each render.
 */
export class StatsOverlay {
  private readonly el: HTMLDivElement;
  private readonly counter = new FpsCounter();
  private visible: boolean;
  private lastText = '';

  constructor(parent: HTMLElement, visible = false) {
    this.el = parent.ownerDocument.createElement('div');
    this.el.setAttribute('data-testid', 'stats-overlay');
    this.el.style.cssText =
      'position:fixed;top:8px;left:8px;z-index:1000;padding:4px 8px;font:12px/1.4 ui-monospace,monospace;color:#cfe3c4;background:rgba(0,0,0,.6);border-radius:4px;pointer-events:none;white-space:pre';
    parent.append(this.el);
    this.visible = visible;
    this.el.style.display = visible ? 'block' : 'none';
    parent.ownerDocument.addEventListener('keydown', this.onKey);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.code === STATS_TOGGLE_KEY) {
      e.preventDefault();
      this.toggle();
    }
  };

  toggle(force?: boolean): void {
    this.visible = force ?? !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
  }

  get isVisible(): boolean {
    return this.visible;
  }

  update(dt: number, renderer: WebGLRenderer, extra = ''): void {
    const fps = this.counter.frame(dt);
    if (!this.visible) return;
    const { calls, triangles } = renderer.info.render;
    const programs = renderer.info.programs?.length ?? 0;
    const text = `${fps.toFixed(0)} fps\n${calls} draw calls\n${triangles.toLocaleString('en-US')} tris\n${programs} shader programs${extra ? `\n${extra}` : ''}`;
    if (text !== this.lastText) {
      this.el.textContent = text;
      this.lastText = text;
    }
  }

  dispose(): void {
    this.el.ownerDocument.removeEventListener('keydown', this.onKey);
    this.el.remove();
  }
}
