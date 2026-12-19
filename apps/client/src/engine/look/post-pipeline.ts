import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  LookupTexture,
  LUT3DEffect,
  NoiseEffect,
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
} from 'three';
import { bakeLut, type GradeParams } from './grade';
import type { LookSettings } from './look-settings';

const LUT_SIZE = 32;

/**
 * The night post stack: bloom on emissive sources only (HDR buffer with a
 * luminance threshold above lit surfaces), AgX tone mapping, LUT grade,
 * vignette, film grain, and chromatic aberration that only flashes on scares.
 */
export class PostPipeline {
  readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom: BloomEffect;
  private readonly tone: ToneMappingEffect;
  private readonly lut: LUT3DEffect;
  private readonly vignette: VignetteEffect;
  private readonly grain: NoiseEffect;
  private readonly aberration: ChromaticAberrationEffect;
  private gradeKey = '';
  private scare = 0;
  private readonly renderer: WebGLRenderer;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
    this.renderer = renderer;
    renderer.toneMapping = NoToneMapping;
    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType });
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceSmoothing: 0.2 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.lut = new LUT3DEffect(LookupTexture.createNeutral(LUT_SIZE));
    this.vignette = new VignetteEffect({ offset: 0.3 });
    this.grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.aberration = new ChromaticAberrationEffect({
      offset: new Vector2(),
      radialModulation: true,
      modulationOffset: 0.15,
    });
    this.composer.addPass(this.renderPass);
    this.composer.addPass(new EffectPass(camera, this.bloom, this.tone, this.lut, this.vignette));
    this.composer.addPass(new EffectPass(camera, this.aberration, this.grain));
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
    this.bloom.intensity = p.bloomIntensity;
    this.bloom.luminanceMaterial.threshold = p.bloomThreshold;
    this.grain.blendMode.opacity.value = p.grain;
    this.vignette.darkness = p.vignette;
    this.renderer.toneMappingExposure = p.exposure;
    this.scare = Math.max(0, this.scare - dt / 0.6);
    const ca = p.scareAberration * this.scare * this.scare;
    this.aberration.offset.set(ca, ca * 0.6);
    this.setGrade(p.grade);
  }

  private setGrade(grade: GradeParams): void {
    const key = JSON.stringify(grade);
    if (key === this.gradeKey) return;
    this.gradeKey = key;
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
