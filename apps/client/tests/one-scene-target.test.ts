import { EffectComposer, type Pass } from 'postprocessing';
import { HalfFloatType, PerspectiveCamera, Scene, type Vector2, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { AntialiasedPath } from '../src/engine/antialiased-path';
import { PostPipeline } from '../src/engine/look/post-pipeline';
import { oneSceneTarget } from '../src/engine/one-scene-target';
import { QUALITY_LEVELS, QUALITY_PRESETS } from '../src/engine/quality';

/** As much of a renderer as the real composer asks for before the first frame. */
const gl = {
  MAX_SAMPLES: 0x8d57,
  getContextAttributes: () => ({ alpha: false }),
  getParameter: (what: number) => (what === 0x8d57 ? 8 : 0),
  createRenderbuffer: () => ({}),
  bindRenderbuffer: () => {},
  deleteRenderbuffer: () => {},
  renderbufferStorageMultisample: () => {},
};
const renderer = {
  capabilities: { maxSamples: 8, isWebGL2: true },
  extensions: { has: () => true, get: () => ({}) },
  getContext: () => gl,
  getSize: (v: Vector2) => v.set(390, 844),
  getDrawingBufferSize: (v: Vector2) => v.set(780, 1688),
  setSize: () => {},
  getPixelRatio: () => 2,
} as unknown as WebGLRenderer;

describe('the scene alone is multisampled and has depth (#412)', () => {
  it('takes both from the target between two full-screen passes', () => {
    const composer = new EffectComposer(renderer, {
      frameBufferType: HalfFloatType,
      multisampling: 4,
    });
    // What the library does by itself. Once this fails, `oneSceneTarget` may be needless.
    expect(composer.outputBuffer.samples).toBe(4);
    expect(composer.outputBuffer.depthBuffer).toBe(true);

    oneSceneTarget(composer);
    expect(composer.outputBuffer.samples).toBe(0);
    expect(composer.outputBuffer.depthBuffer).toBe(false);
    expect(composer.outputBuffer.texture.type).toBe(HalfFloatType);
    expect(composer.inputBuffer.samples).toBe(4);
    expect(composer.inputBuffer.depthBuffer).toBe(true);
  });

  it.each(QUALITY_LEVELS)(
    '%s: both render paths, also after a resize, and no pass wants depth',
    (level) => {
      const preset = QUALITY_PRESETS[level];
      for (const path of [
        new PostPipeline(renderer, new Scene(), new PerspectiveCamera(), preset),
        new AntialiasedPath(renderer, new Scene(), new PerspectiveCamera(), preset),
      ]) {
        path.setSize(844, 390);
        const { inputBuffer, outputBuffer, passes } = path.composer;
        expect(inputBuffer.samples).toBe(preset.msaaSamples);
        expect(inputBuffer.depthBuffer).toBe(true);
        expect(outputBuffer.samples).toBe(0);
        expect(outputBuffer.depthBuffer).toBe(false);
        expect(passes.length).toBeGreaterThan(1);
        for (const pass of passes as (Pass & { needsDepthTexture: boolean })[])
          expect(pass.needsDepthTexture, pass.name).toBe(false);
        // The library gives the targets a depth texture as soon as a pass wants one.
        expect(inputBuffer.depthTexture).toBeNull();
        // The scene is drawn by the first pass, and into the first target only.
        expect(passes[0]!.name).toBe('RenderPass');
        expect(passes[0]!.needsSwap).toBe(false);
        expect(passes.filter((p) => p.name === 'RenderPass')).toHaveLength(1);
      }
    },
  );
});
