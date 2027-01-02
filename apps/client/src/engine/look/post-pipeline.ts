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
  FloatType,
  NoToneMapping,
  type Scene,
  Vector2,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { keepContextAttributes } from '../context-loss';
import { chosenFormats, glDebugFlags } from '../debug/gl-debug-flags';
import {
  frameBufferType,
  type GlCaps,
  LUT_TEXEL_TYPE,
  msaaSamples,
  readGlCaps,
  typeName,
} from '../gl-caps';
import { ColorSmaa, oneSceneTarget } from '../one-scene-target';
import { bakeLut, bakeLutHalf, type GradeParams, NEUTRAL_GRADE } from './grade';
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
  /** What the context supports, and the formats chosen from it (shown by `?debug=gl`). */
  readonly caps: GlCaps;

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
    this.caps = readGlCaps(renderer);
    const type = frameBufferType(this.caps);
    const samples = msaaSamples(q.msaaSamples, this.caps);
    this.composer = new EffectComposer(renderer, { frameBufferType: type, multisampling: samples });
    oneSceneTarget(this.composer);
    chosenFormats.set('post.target', `${typeName(type)}×${samples}`);
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = q.bloom
      ? new BloomEffect({
          // The mipmap blur works from the full-resolution input down its own mip chain, so
          // there is no resolution scale to set (it would only size a target nothing reads).
          mipmapBlur: true,
          luminanceSmoothing: 0.2,
        })
      : null;
    if (this.bloom) {
      const guarded = finiteBloomInput(this.bloom);
      chosenFormats.set('post.bloomInput', guarded ? 'finite' : 'UNGUARDED');
    }
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.lut = new LUT3DEffect(lookupTexture(NEUTRAL_GRADE));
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
    // `?debug=gl&nolut` leaves the grade out to bisect a broken frame (#191).
    const graded = glDebugFlags().nolut
      ? [this.tone, this.vignette]
      : [this.tone, this.lut, this.vignette];
    // Aberration and SMAA sample the graded image at offsets, so each needs a pass of its own;
    // grain goes last so it is never smeared.
    const sampled = [
      ...(q.smaa ? [new ColorSmaa()] : []),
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

  /** Tone mapping other than the game's AgX (the look trial, #315). */
  set toneMapping(mode: ToneMappingMode) {
    this.tone.mode = mode;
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
    const device = typeof window === 'undefined' ? 1 : window.devicePixelRatio;
    this.grain.blendMode.opacity.value = grainOpacity(
      p.grain,
      this.renderer.getPixelRatio(),
      device,
    );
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
    this.lut.lut = lookupTexture(grade);
    old.dispose();
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}

/** How `postprocessing`'s luminance shader reads the scene (the bloom's only read of it). */
const LUMINANCE_READ = 'vec4 texel=texture2D(inputBuffer,vUv);';
const LUMINANCE_MAIN = 'void main(){';

/**
 * A texel with a NaN or infinite channel reads as black (#215). The bit test can't be optimized
 * away: a fast-math compiler may assume NaN never happens and fold `isnan()` or `x != x` to false.
 * NaN and Inf are the floats whose exponent bits are all set.
 */
export const FINITE_TEXEL_GLSL = /* glsl */ `
vec4 fchFiniteTexel( vec4 c ) {
  bvec4 bad = equal( floatBitsToUint( c ) & 0x7f800000u, uvec4( 0x7f800000u ) );
  return any( bad.rgb ) ? vec4( 0.0 ) : c;
}
`;

/**
 * Make the bloom ignore non-finite scene texels (#215). The bloom's mip chain averages every
 * texel into its neighbours level after level, so a single NaN in the scene (a shader taking
 * `pow()` of a negative number, say) becomes NaN across the whole upsampled bloom, and the
 * frame is black. MSAA makes such pixels likely: an edge pixel is shaded with its varyings
 * extrapolated past the triangle. Each NaN source is fixed where it is written; this keeps a
 * new one to its own few pixels instead of the whole screen. The bloom reads the scene only
 * through its luminance pass, so that read is the one guarded. Returns false, and warns, when
 * the shader is not the one this expects (a `postprocessing` upgrade): the game still draws, and
 * the unit test that pins the guard fails.
 */
export function finiteBloomInput(bloom: BloomEffect): boolean {
  const material = bloom.luminanceMaterial as BloomEffect['luminanceMaterial'] | undefined;
  const shader = material?.fragmentShader;
  if (!material || !shader?.includes(LUMINANCE_READ) || !shader.includes(LUMINANCE_MAIN)) {
    console.warn('finiteBloomInput: unexpected bloom luminance shader; bloom input unguarded');
    return false;
  }
  material.fragmentShader = shader
    .replace(LUMINANCE_MAIN, `${FINITE_TEXEL_GLSL}${LUMINANCE_MAIN}`)
    .replace(LUMINANCE_READ, 'vec4 texel=fchFiniteTexel(texture2D(inputBuffer,vUv));');
  material.needsUpdate = true;
  return true;
}

/**
 * Film grain's opacity for the pixel ratio the scene is drawn at (#198). The grain is one random
 * value per drawn pixel, so drawn below the screen's own density each grain cell covers several
 * screen pixels and reads as coarse, heavy noise (a phone at 3× drawing at 1.2× shows cells 2.5
 * pixels wide). How strong white noise looks scales with its cell size, so the opacity scales
 * down by the same ratio: the grain looks the same on a 1× monitor, a 2× laptop and a phone.
 */
export function grainOpacity(grain: number, pixelRatio: number, devicePixelRatio: number): number {
  const device = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (!(pixelRatio > 0)) return grain;
  return grain * Math.min(1, pixelRatio / device);
}

/**
 * A grade baked into a half-float 3D LUT. `LookupTexture` defaults to 32-bit float texels, which
 * read as black where `OES_texture_float_linear` is missing (iOS Safari, #191).
 */
function lookupTexture(grade: GradeParams): LookupTexture {
  // `?debug=gl&floatlut` brings the 32-bit float LUT back, to confirm #191 on a device.
  if (glDebugFlags().floatlut) {
    chosenFormats.set('post.lut', typeName(FloatType));
    return new LookupTexture(bakeLut(LUT_SIZE, grade), LUT_SIZE);
  }
  const lut = new LookupTexture(bakeLutHalf(LUT_SIZE, grade), LUT_SIZE);
  lut.type = LUT_TEXEL_TYPE;
  chosenFormats.set('post.lut', typeName(LUT_TEXEL_TYPE));
  return lut;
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
