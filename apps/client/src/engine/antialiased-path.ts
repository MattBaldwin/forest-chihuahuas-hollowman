import { CopyPass, EffectComposer, EffectPass, type Pass, RenderPass } from 'postprocessing';
import { type Camera, type Scene, type WebGLRenderer } from 'three';
import { keepContextAttributes } from './context-loss';
import { chosenFormats } from './debug/gl-debug-flags';
import { frameBufferType, msaaSamples, readGlCaps, typeName } from './gl-caps';
import { ColorSmaa, oneSceneTarget } from './one-scene-target';
import type { QualityPreset } from './quality';

/** The preset fields that decide how a scene is anti-aliased. */
export type AntialiasQuality = Pick<QualityPreset, 'msaaSamples' | 'smaa'>;

/** True when a preset anti-aliases scenes through this path (the canvas has no MSAA). */
export function isAntialiased(q: AntialiasQuality): boolean {
  return q.msaaSamples > 0 || q.smaa;
}

/**
 * The minimal render path for scenes without the night post stack (menu, lobby, character
 * builder): the scene into a half-float target (8-bit where the context cannot render half float) with the preset's MSAA, then SMAA where the preset
 * uses it, or a plain copy to the canvas. No tone mapping, grade or grain, so these scenes look
 * as they did when they drew straight to the canvas, only anti-aliased.
 *
 * The canvas itself is created without MSAA on every preset (`QualityPreset.antialias`), so
 * every scene must draw through this path or the game's `PostPipeline` to be anti-aliased.
 */
export class AntialiasedPath {
  readonly composer: EffectComposer;
  /** The pass after the scene render: SMAA, or a copy to the canvas. */
  readonly finalPass: Pass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, quality: AntialiasQuality) {
    // The composer reads the context's attributes, which are null while the context is lost.
    keepContextAttributes(renderer);
    const caps = readGlCaps(renderer);
    const type = frameBufferType(caps);
    const samples = msaaSamples(quality.msaaSamples, caps);
    // Half float where the context can render to it, else 8-bit (#191).
    this.composer = new EffectComposer(renderer, { frameBufferType: type, multisampling: samples });
    oneSceneTarget(this.composer);
    chosenFormats.set('aa.target', `${typeName(type)}×${samples}`);
    this.composer.addPass(new RenderPass(scene, camera));
    this.finalPass = quality.smaa ? new EffectPass(camera, new ColorSmaa()) : new CopyPass();
    this.composer.addPass(this.finalPass);
  }

  /** CSS size of the canvas; the targets follow the renderer's pixel ratio. */
  setSize(width: number, height: number): void {
    this.composer.setSize(width, height, false);
  }

  render(dt = 0): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}

/** An `AntialiasedPath` kept at the canvas size, for a scene's lifetime (load → unload). */
export interface SceneRenderPath {
  /** Draw this frame. */
  render(dt?: number): void;
  /**
   * For a still scene (the lobby's backdrop): draw only on the first frame, after a resize and
   * after the WebGL context is restored.
   * The canvas keeps showing the last frame in between, so the scene costs nothing while it sits.
   */
  renderIfChanged(dt?: number): void;
  dispose(): void;
}

export function sceneRenderPath(
  renderer: {
    readonly three: WebGLRenderer;
    onResize(listener: (w: number, h: number) => void): () => void;
  },
  quality: AntialiasQuality,
  scene: Scene,
  camera: Camera,
): SceneRenderPath {
  const path = new AntialiasedPath(renderer.three, scene, camera, quality);
  let changed = true;
  const stopResize = renderer.onResize((w, h) => {
    path.setSize(w, h);
    changed = true;
  });
  const restored = (): void => {
    changed = true;
  };
  const canvas = renderer.three.domElement as HTMLCanvasElement | undefined;
  canvas?.addEventListener('webglcontextrestored', restored);
  return {
    render: (dt) => path.render(dt),
    renderIfChanged(dt) {
      if (!changed) return;
      changed = false;
      path.render(dt);
    },
    dispose() {
      stopResize();
      canvas?.removeEventListener('webglcontextrestored', restored);
      path.dispose();
    },
  };
}
