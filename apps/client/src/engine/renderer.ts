import { PCFShadowMap, SRGBColorSpace, WebGLRenderer, type Camera, type Scene } from 'three';
import { keepContextAttributes } from './context-loss';
import { glDebugFlags } from './debug/gl-debug-flags';
import { effectivePixelRatio, type QualityPreset } from './quality';

/**
 * Owns the WebGL2 renderer and keeps it sized to its container, respecting the
 * quality preset's pixel-ratio cap.
 */
export class Renderer {
  readonly three: WebGLRenderer;
  private readonly container: HTMLElement;
  private readonly observer: ResizeObserver;
  private preset: QualityPreset;
  private dynamicScale = 1;
  private readonly resizeListeners = new Set<(w: number, h: number) => void>();

  constructor(container: HTMLElement, preset: QualityPreset) {
    this.container = container;
    this.preset = preset;
    this.three = new WebGLRenderer({
      antialias: preset.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    // The post stacks read the context's attributes; keep them readable through a loss (#177).
    keepContextAttributes(this.three);
    this.three.outputColorSpace = SRGBColorSpace;
    this.three.shadowMap.type = PCFShadowMap;
    container.append(this.three.domElement);
    this.applyPreset(preset);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  get domElement(): HTMLCanvasElement {
    return this.three.domElement;
  }

  get size(): { width: number; height: number } {
    return { width: this.container.clientWidth, height: this.container.clientHeight };
  }

  applyPreset(preset: QualityPreset): void {
    this.preset = preset;
    // `?debug=gl&noshadows` turns shadow maps off to bisect a broken frame (#191).
    this.three.shadowMap.enabled = preset.shadows && !glDebugFlags().noshadows;
    this.resize();
  }

  /** Dynamic resolution: render at `scale` × the preset's pixel ratio (1 = native). */
  setDynamicScale(scale: number): void {
    if (scale === this.dynamicScale) return;
    this.dynamicScale = scale;
    this.resize();
  }

  onResize(listener: (width: number, height: number) => void): () => void {
    this.resizeListeners.add(listener);
    listener(this.size.width, this.size.height);
    return () => this.resizeListeners.delete(listener);
  }

  readonly resize = (): void => {
    const { width, height } = this.size;
    if (width === 0 || height === 0) return;
    this.three.setPixelRatio(
      effectivePixelRatio(window.devicePixelRatio, this.preset) * this.dynamicScale,
    );
    this.three.setSize(width, height, false);
    for (const listener of this.resizeListeners) listener(width, height);
  };

  render(scene: Scene, camera: Camera): void {
    this.three.render(scene, camera);
  }

  dispose(): void {
    this.observer.disconnect();
    window.removeEventListener('resize', this.resize);
    this.three.dispose();
    this.three.domElement.remove();
  }
}
