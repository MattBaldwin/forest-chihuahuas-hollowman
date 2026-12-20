import { LookupTexture } from 'postprocessing';
import {
  FloatType,
  HalfFloatType,
  NearestFilter,
  PerspectiveCamera,
  Scene,
  type TextureDataType,
  UnsignedByteType,
  type Vector2,
  type WebGLRenderer,
} from 'three';
import { describe, expect, it } from 'vitest';
import { AntialiasedPath } from '../src/engine/antialiased-path';
import { chosenFormats, glDebugFromSearch } from '../src/engine/debug/gl-debug-flags';
import { averagePixel } from '../src/engine/debug/gl-debug-overlay';
import {
  colorRenderable,
  frameBufferType,
  type GlCaps,
  linearFilterable,
  LUT_TEXEL_TYPE,
  msaaSamples,
  readGlCaps,
} from '../src/engine/gl-caps';
import { bakeLut, bakeLutHalf, NEUTRAL_GRADE } from '../src/engine/look/grade';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { PostPipeline } from '../src/engine/look/post-pipeline';
import { QUALITY_LEVELS, QUALITY_PRESETS } from '../src/engine/quality';

/**
 * #191: on iOS Safari the game reached the HUD but the scene was black. The night post stack's
 * colour-grade LUT was a 32-bit float 3D texture sampled with linear filtering, and iOS's WebGL2
 * has no `OES_texture_float_linear`, so every lookup read black. CI's Chromium (SwiftShader) has
 * the extension and never showed it. These tests pin every format choice against the extension
 * sets of the browsers we ship to.
 */

/** Extensions each WebGL2 implementation exposes that matter to the render formats. */
const DEVICES: Record<string, { extensions: string[]; maxSamples: number }> = {
  // iPhone, iOS 17/18 Safari: ANGLE on Metal. Renders to float, cannot filter 32-bit float.
  'iOS Safari': {
    extensions: ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'EXT_float_blend'],
    maxSamples: 4,
  },
  'desktop Chrome': {
    extensions: [
      'EXT_color_buffer_float',
      'EXT_color_buffer_half_float',
      'OES_texture_float_linear',
      'EXT_float_blend',
    ],
    maxSamples: 8,
  },
  'CI Chromium (SwiftShader)': {
    extensions: ['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_float_blend'],
    maxSamples: 4,
  },
  'bare WebGL2 (no extensions)': { extensions: [], maxSamples: 4 },
};

const MAX_SAMPLES = 0x8d57;

function fakeRenderer(extensions: string[], maxSamples: number) {
  const gl = {
    MAX_SAMPLES,
    isContextLost: () => false,
    getContextAttributes: () => ({ alpha: false, depth: true, stencil: false, antialias: false }),
    getSupportedExtensions: () => extensions,
    getExtension: (name: string) => (extensions.includes(name) ? {} : null),
    getParameter: (p: number) => (p === MAX_SAMPLES ? maxSamples : null),
  };
  return {
    domElement: new EventTarget(),
    autoClear: true,
    toneMapping: 0,
    toneMappingExposure: 1,
    outputColorSpace: 'srgb',
    capabilities: { maxSamples, isWebGL2: true },
    extensions: { has: (name: string) => extensions.includes(name) },
    getContext: () => gl,
    getSize: (v: Vector2) => v.set(640, 360),
    getDrawingBufferSize: (v: Vector2) => v.set(640, 360),
    getPixelRatio: () => 1,
  } as unknown as WebGLRenderer;
}

const capsOf = (name: string): GlCaps => {
  const d = DEVICES[name]!;
  return readGlCaps(fakeRenderer(d.extensions, d.maxSamples));
};

describe('render formats work on every WebGL2 device (#191)', () => {
  it('a 32-bit float LUT, postprocessing’s default, is black on iOS: the bug', () => {
    const neutral = LookupTexture.createNeutral(4);
    expect(neutral.type).toBe(FloatType);
    expect(linearFilterable(neutral.type, capsOf('iOS Safari'))).toBe(false);
    // ...and fine where CI runs, which is why CI never saw it.
    expect(linearFilterable(neutral.type, capsOf('CI Chromium (SwiftShader)'))).toBe(true);
  });

  it.each(Object.keys(DEVICES))('%s: the LUT and the post targets are usable', (device) => {
    const caps = capsOf(device);
    expect(linearFilterable(LUT_TEXEL_TYPE, caps)).toBe(true);
    const target = frameBufferType(caps);
    // The scene is drawn into it, and bloom and the effect passes sample it linearly.
    expect(colorRenderable(target, caps)).toBe(true);
    expect(linearFilterable(target, caps)).toBe(true);
    for (const level of QUALITY_LEVELS) {
      const samples = msaaSamples(QUALITY_PRESETS[level].msaaSamples, caps);
      expect(samples).toBeLessThanOrEqual(DEVICES[device]!.maxSamples);
    }
  });

  it('keeps half-float targets where the context can render to them (no banding)', () => {
    expect(frameBufferType(capsOf('iOS Safari'))).toBe(HalfFloatType);
    expect(frameBufferType(capsOf('desktop Chrome'))).toBe(HalfFloatType);
    expect(frameBufferType(capsOf('bare WebGL2 (no extensions)'))).toBe(UnsignedByteType);
  });

  it('reads capabilities from the context alone when the renderer has no extension helper', () => {
    const gl = {
      MAX_SAMPLES,
      getSupportedExtensions: () => ['EXT_color_buffer_half_float'],
      getParameter: () => 4,
    };
    expect(readGlCaps({ getContext: () => gl })).toEqual({
      colorBufferFloat: false,
      colorBufferHalfFloat: true,
      floatLinear: false,
      maxSamples: 4,
    });
    // A context that answers nothing reports nothing (every fallback).
    expect(readGlCaps({ getContext: () => ({}) })).toEqual({
      colorBufferFloat: false,
      colorBufferHalfFloat: false,
      floatLinear: false,
      maxSamples: 0,
    });
  });

  it('caps MSAA at the context’s MAX_SAMPLES', () => {
    const caps = capsOf('iOS Safari');
    expect(msaaSamples(8, caps)).toBe(4);
    expect(msaaSamples(4, caps)).toBe(4);
    expect(msaaSamples(0, caps)).toBe(0);
  });
});

interface Found {
  path: string;
  type: TextureDataType;
  target: boolean;
  /** A depth attachment: DEPTH_COMPONENT32F is core WebGL2, but is never linearly filterable. */
  depth: boolean;
  nearest: boolean;
}

/** Every texture and render target reachable from `root` (passes, effects, their targets). */
function texturesIn(root: unknown): Found[] {
  const found: Found[] = [];
  const seen = new Set<unknown>();
  const walk = (value: unknown, path: string, depth: number) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 8) return;
    seen.add(value);
    const v = value as {
      isWebGLRenderTarget?: boolean;
      isTexture?: boolean;
      isDepthTexture?: boolean;
      minFilter?: number;
      magFilter?: number;
      type?: TextureDataType;
      texture?: { type: TextureDataType };
    };
    if (v.isWebGLRenderTarget && v.texture) {
      found.push({ path, type: v.texture.type, target: true, depth: false, nearest: false });
    } else if (v.isTexture && typeof v.type === 'number') {
      found.push({
        path,
        type: v.type,
        target: false,
        depth: v.isDepthTexture === true,
        nearest: v.minFilter === NearestFilter && v.magFilter === NearestFilter,
      });
      return;
    }
    if (value instanceof Map) {
      for (const [k, item] of value) walk(item, `${path}.${String(k)}`, depth + 1);
      return;
    }
    for (const [k, item] of Object.entries(value)) {
      if (k === 'renderer' || k === 'parent' || k === 'children') continue;
      walk(item, `${path}.${k}`, depth + 1);
    }
  };
  walk(root, 'post', 0);
  return found;
}

describe('the night post stack on a context with no float extensions (#191)', () => {
  // No OES_texture_float_linear and no EXT_color_buffer_float or _half_float: the strictest
  // WebGL2 context. Everything the stack creates must still be drawable and samplable.
  it.each(QUALITY_LEVELS)(
    '%s: every texture is filterable and every target renderable',
    (level) => {
      const renderer = fakeRenderer([], 4);
      const caps = readGlCaps(renderer);
      const post = new PostPipeline(renderer, new Scene(), new PerspectiveCamera(), {
        ...QUALITY_PRESETS[level],
      });
      post.update(DEFAULT_LOOK, 0);
      const textures = texturesIn(post);
      // The scene targets, the LUT, and (where the preset has them) bloom's and SMAA's.
      expect(textures.length).toBeGreaterThanOrEqual(3);
      expect(textures.some((t) => /lut/i.test(t.path))).toBe(true);
      const bad = textures.filter((t) =>
        t.depth
          ? !t.nearest
          : !linearFilterable(t.type, caps) || (t.target && !colorRenderable(t.type, caps)),
      );
      expect(bad).toEqual([]);
      post.dispose();
    },
  );
});

describe('the night post stack on iOS (#191)', () => {
  const ios = DEVICES['iOS Safari']!;

  it.each(QUALITY_LEVELS)(
    '%s: grades through a half-float LUT into half-float targets',
    (level) => {
      const renderer = fakeRenderer(ios.extensions, ios.maxSamples);
      const post = new PostPipeline(renderer, new Scene(), new PerspectiveCamera(), {
        ...QUALITY_PRESETS[level],
      });
      post.update(DEFAULT_LOOK, 0);
      const lut = (post as unknown as { lut: { lut: LookupTexture } }).lut.lut;
      expect(lut.type).toBe(HalfFloatType);
      expect(lut.image.data).toBeInstanceOf(Uint16Array);
      expect(linearFilterable(lut.type, post.caps)).toBe(true);
      expect(post.sceneTarget.texture.type).toBe(HalfFloatType);
      expect(chosenFormats.get('post.lut')).toBe('RGBA16F');
      post.dispose();
    },
  );

  it('the menu path draws into a target the context can render', () => {
    const bare = fakeRenderer([], 4);
    const path = new AntialiasedPath(bare, new Scene(), new PerspectiveCamera(), {
      msaaSamples: 4,
      smaa: false,
    });
    expect(path.composer.inputBuffer.texture.type).toBe(UnsignedByteType);
    path.dispose();
  });

  it('the half-float LUT holds the same grade as the float one', () => {
    const grade = DEFAULT_LOOK.post.grade;
    const full = bakeLut(8, grade);
    const half = bakeLutHalf(8, grade);
    expect(half.length).toBe(full.length);
    // Rebuild floats from the halves: within half-float precision of the original.
    const toFloat = (h: number) => {
      const s = h >> 15 ? -1 : 1;
      const e = (h >> 10) & 0x1f;
      const m = h & 0x3ff;
      if (e === 0) return s * 2 ** -14 * (m / 1024);
      return s * 2 ** (e - 15) * (1 + m / 1024);
    };
    for (let i = 0; i < full.length; i++) {
      expect(Math.abs(toFloat(half[i]!) - full[i]!)).toBeLessThan(1 / 1024);
    }
    expect(bakeLutHalf(2, NEUTRAL_GRADE)[0]).toBe(0);
  });
});

describe('?debug=gl flags (#191)', () => {
  it('are all off without debug=gl, so normal play never changes', () => {
    const flags = glDebugFromSearch('?nopost&nolut&floatlut&noshadows&nofog');
    expect(Object.values(flags).every((v) => v === false)).toBe(true);
  });

  it('turn on with debug=gl, alone or in a list', () => {
    expect(glDebugFromSearch('?debug=gl')).toMatchObject({ overlay: true, nopost: false });
    expect(glDebugFromSearch('?debug=net,gl&nopost&nofog=1&nolut=0')).toMatchObject({
      overlay: true,
      nopost: true,
      nofog: true,
      nolut: false,
    });
  });
});

describe('the overlay’s canvas sample (#191)', () => {
  it('reports the mean colour and the share of black pixels', () => {
    const px = new Uint8Array([0, 0, 0, 255, 0, 0, 0, 255, 40, 60, 80, 255, 40, 60, 80, 255]);
    const a = averagePixel(px);
    expect(a).toMatchObject({ r: 20, g: 30, b: 40, black: 0.5 });
    expect(averagePixel(new Uint8Array())).toMatchObject({ black: 1 });
  });
});
