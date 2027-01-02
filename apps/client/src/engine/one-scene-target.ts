import { EffectAttribute, type EffectComposer, SMAAEffect, SMAAPreset } from 'postprocessing';

/**
 * Keep multisampling and depth for the one target the scene is drawn into (#412).
 *
 * `EffectComposer` makes its second target as a copy of the first, samples and depth included.
 * But the scene only ever goes into the first. The second holds the result of a full-screen pass
 * on its way to the next: one triangle that covers every sample of every pixel alike and is drawn
 * without a depth test. Its samples and its depth cost memory and a resolve per frame, and change
 * nothing.
 *
 * Nobody reads the scene's depth after it is drawn either, so it isn't copied out of the
 * multisampled buffer, and the GPU needn't keep it. An effect that wants depth (fog, depth of
 * field, outlines) has to take both back; a test holds every pass we add to that.
 *
 * Call it before the first frame: the targets get their storage when they are first drawn into.
 */
export function oneSceneTarget(composer: EffectComposer): void {
  const { inputBuffer: scene, outputBuffer: between } = composer;
  between.samples = 0;
  between.depthBuffer = false;
  scene.resolveDepthBuffer = false;
  scene.storeMultisampledDepthBuffer = false;
}

/**
 * SMAA that finds its edges in the colours, as ours does. The library marks every SMAA as reading
 * depth, for two modes we don't use, and the composer then keeps a depth texture per target and
 * one more target, and copies the scene's depth into it each frame (#412).
 */
export class ColorSmaa extends SMAAEffect {
  constructor() {
    super({ preset: SMAAPreset.HIGH });
    this.setAttributes(EffectAttribute.CONVOLUTION);
  }
}
