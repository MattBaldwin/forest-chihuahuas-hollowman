import { PCFShadowMap, SRGBColorSpace, WebGLRenderer, type Camera, type Scene } from 'three';
import { keepContextAttributes } from './context-loss';
import { chosenFormats, glDebugFlags } from './debug/gl-debug-flags';
import { effectivePixelRatio, type QualityPreset } from './quality';
import { overlayQuery } from './perf/overlay-query';

export interface Picture {
  readonly width: number;
  readonly height: number;
  /** Drawn pixels per pixel of the screen, across. */
  readonly screen: number;
  /** What dynamic resolution has left of the preset's own size (1 = all). */
  readonly scale: number;
  /** The scene target's texel type and samples. */
  readonly formats: string;
  /** The most samples the context gives that type (0 when unknown). */
  readonly mostSamples: number;
}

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

  /** How the picture is drawn: its size against the screen's own pixels, and its edge smoothing. */
  get picture(): Picture {
    const { width, height } = this.three.domElement;
    const across = this.size.width * window.devicePixelRatio;
    return {
      width,
      height,
      screen: across > 0 ? width / across : 1,
      scale: this.dynamicScale,
      formats: chosenFormats.get('post.target') ?? chosenFormats.get('aa.target') ?? 'canvas',
      mostSamples: this.mostSamples(),
    };
  }

  /**
   * What the context can smooth in the format in use, not what was asked of it. Asked of the GPU
   * once (#412: a query that waits for the GPU's answer, four times a second for the overlay).
   */
  private mostSamples(): number {
    if (overlayQuery.cached && this.samplesKnown !== null) return this.samplesKnown;
    const gl = this.three.getContext() as WebGL2RenderingContext;
    const most = gl.getInternalformatParameter?.(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
    this.samplesKnown = Number((most as Int32Array | null | undefined)?.[0] ?? 0);
    return this.samplesKnown;
  }
  private samplesKnown: number | null = null;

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
