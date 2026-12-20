import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  LookupTexture,
  LUT3DEffect,
  NoiseEffect,
  SMAAEffect,
  SMAAPreset,
  BlendFunction,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import {
  type Camera,
  HalfFloatType,
  NoToneMapping,
  type Scene,
  Vector2,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { keepContextAttributes } from '../context-loss';
import { bakeLut, type GradeParams } from './grade';
import type { LookSettings } from './look-settings';

const LUT_SIZE = 32;

/** Which parts of the stack run, from the quality preset. Everything is on when omitted. */
export interface PostQuality {
  bloom: boolean;
  chromaticAberration: boolean;
  msaaSamples: number;
  smaa: boolean;
}

const FULL_POST: PostQuality = {
  bloom: true,
  chromaticAberration: true,
  msaaSamples: 0,
  smaa: false,
};

/**
 * The night post stack: bloom on emissive sources only (HDR buffer with a
 * luminance threshold above lit surfaces), AgX tone mapping, LUT grade,
 * vignette, film grain, and chromatic aberration that only flashes on scares.
 */
export class PostPipeline {
  readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom: BloomEffect | null;
  private readonly tone: ToneMappingEffect;
  private readonly lut: LUT3DEffect;
  private readonly vignette: VignetteEffect;
  private readonly grain: NoiseEffect;
  private readonly aberration: ChromaticAberrationEffect | null;
  /** The grade the LUT was last baked for (compared field by field, every frame). */
  private baked: GradeParams | null = null;
  private scare = 0;
  private readonly renderer: WebGLRenderer;

  constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    quality: Partial<PostQuality> = {},
  ) {
    const q = { ...FULL_POST, ...quality };
    this.renderer = renderer;
    renderer.toneMapping = NoToneMapping;
    // The composer reads the context's attributes, which are null while the context is lost.
    keepContextAttributes(renderer);
    this.composer = new EffectComposer(renderer, {
      frameBufferType: HalfFloatType,
      multisampling: q.msaaSamples,
    });
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = q.bloom
      ? new BloomEffect({
          // The mipmap blur works from the full-resolution input down its own mip chain, so
          // there is no resolution scale to set (it would only size a target nothing reads).
          mipmapBlur: true,
          luminanceSmoothing: 0.2,
        })
      : null;
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.lut = new LUT3DEffect(LookupTexture.createNeutral(LUT_SIZE));
    this.vignette = new VignetteEffect({ offset: 0.3 });
    this.grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.aberration = q.chromaticAberration
      ? new ChromaticAberrationEffect({
          offset: new Vector2(),
          radialModulation: true,
          modulationOffset: 0.15,
        })
      : null;
    this.composer.addPass(this.renderPass);
    const graded = [this.tone, this.lut, this.vignette];
    // Aberration and SMAA sample the graded image at offsets, so each needs a pass of its own;
    // grain goes last so it is never smeared.
    const sampled = [
      ...(q.smaa ? [new SMAAEffect({ preset: SMAAPreset.HIGH })] : []),
      ...(this.aberration ? [this.aberration] : []),
    ];
    if (sampled.length) {
      this.composer.addPass(new EffectPass(camera, ...(this.bloom ? [this.bloom] : []), ...graded));
      sampled.forEach((effect, i) =>
        this.composer.addPass(
          new EffectPass(camera, effect, ...(i === sampled.length - 1 ? [this.grain] : [])),
        ),
      );
    } else {
      this.composer.addPass(
        new EffectPass(camera, ...(this.bloom ? [this.bloom] : []), ...graded, this.grain),
      );
    }
  }

  /** Where the scene is drawn before the post passes (what shaders compile against). */
  get sceneTarget(): WebGLRenderTarget {
    return this.composer.inputBuffer;
  }

  set camera(camera: Camera) {
    this.renderPass.mainCamera = camera;
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height, false);
  }

  /** Start a chromatic-aberration burst (jump-scare preview). It decays over ~0.6 s. */
  triggerScare(): void {
    this.scare = 1;
  }

  update(look: LookSettings, dt: number): void {
    const p = look.post;
    if (this.bloom) {
      this.bloom.intensity = p.bloomIntensity;
      this.bloom.luminanceMaterial.threshold = p.bloomThreshold;
    }
    this.grain.blendMode.opacity.value = p.grain;
    this.vignette.darkness = p.vignette;
    this.renderer.toneMappingExposure = p.exposure;
    this.scare = Math.max(0, this.scare - dt / 0.6);
    const ca = p.scareAberration * this.scare * this.scare;
    this.aberration?.offset.set(ca, ca * 0.6);
    this.setGrade(p.grade);
  }

  private setGrade(grade: GradeParams): void {
    if (this.baked && sameGrade(this.baked, grade)) return;
    this.baked = {
      shadowTint: { ...grade.shadowTint },
      highlightTint: { ...grade.highlightTint },
      saturation: grade.saturation,
      contrast: grade.contrast,
    };
    const old = this.lut.lut;
    this.lut.lut = new LookupTexture(bakeLut(LUT_SIZE, grade), LUT_SIZE);
    old.dispose();
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}

function sameGrade(a: GradeParams, b: GradeParams): boolean {
  return (
    a.saturation === b.saturation &&
    a.contrast === b.contrast &&
    a.shadowTint.r === b.shadowTint.r &&
    a.shadowTint.g === b.shadowTint.g &&
    a.shadowTint.b === b.shadowTint.b &&
    a.highlightTint.r === b.highlightTint.r &&
    a.highlightTint.g === b.highlightTint.g &&
    a.highlightTint.b === b.highlightTint.b
  );
}
