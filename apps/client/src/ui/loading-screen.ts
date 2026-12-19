import type { BundleProgress } from '../assets/asset-manager';

/**
 * Minimal DOM loading screen showing bundle progress. The React UI (#9) can
 * replace it; it only needs `update()` and `hide()`.
 */
export class LoadingScreen {
  private readonly el: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly label: HTMLDivElement;

  constructor(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    this.el = doc.createElement('div');
    this.el.setAttribute('data-testid', 'loading-screen');
    this.el.setAttribute('role', 'progressbar');
    this.el.setAttribute('aria-valuemin', '0');
    this.el.setAttribute('aria-valuemax', '100');
    this.el.style.cssText =
      'position:fixed;inset:0;z-index:900;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#07090b;color:#b9b2a3;font:14px/1.4 system-ui,sans-serif;transition:opacity .4s';
    const track = doc.createElement('div');
    track.style.cssText =
      'width:min(320px,70vw);height:4px;background:#1c2126;border-radius:2px;overflow:hidden';
    this.bar = doc.createElement('div');
    this.bar.style.cssText = 'height:100%;width:0;background:#e0892f;transition:width .15s';
    track.append(this.bar);
    this.label = doc.createElement('div');
    this.label.textContent = 'Loading…';
    this.el.append(track, this.label);
    parent.append(this.el);
  }

  update(progress: BundleProgress): void {
    const pct = Math.round(progress.fraction * 100);
    this.bar.style.width = `${pct}%`;
    this.el.setAttribute('aria-valuenow', String(pct));
    this.label.textContent = `Loading ${progress.bundle}… ${pct}%`;
  }

  hide(): void {
    this.el.style.opacity = '0';
    setTimeout(() => this.el.remove(), 400);
  }
}
