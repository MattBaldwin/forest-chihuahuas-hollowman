/**
 * #215: on the owner's iPhone the game scene went black in the DAY, under a working HUD. In real
 * WebKit at the phone's default preset (Medium: MSAA, bloom, half-float targets) a few edge
 * pixels of the scene were NaN. A shader took `pow()` of a number that MSAA's extrapolated
 * varyings had pushed below zero. The bloom's mip chain spread them over the whole frame. These
 * tests pin the bloom's guard: the scene's non-finite texels never reach the mip chain.
 */
import { chromium } from 'playwright';
import { PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chosenFormats } from '../src/engine/debug/gl-debug-flags';
import { FINITE_TEXEL_GLSL, PostPipeline } from '../src/engine/look/post-pipeline';
import { QUALITY_LEVELS, QUALITY_PRESETS } from '../src/engine/quality';

/** A renderer stand-in with iOS Safari's extensions (enough for the stack to build). */
function iosRenderer(): WebGLRenderer {
  const extensions = ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'EXT_float_blend'];
  const gl = {
    MAX_SAMPLES: 0x8d57,
    getParameter: (p: number) => (p === 0x8d57 ? 4 : 0),
    getSupportedExtensions: () => extensions,
    getContextAttributes: () => ({ alpha: false, depth: true, stencil: false }),
  };
  let pixelRatio = 1;
  return {
    getContext: () => gl,
    extensions: { has: (name: string) => extensions.includes(name) },
    getPixelRatio: () => pixelRatio,
    setPixelRatio: (r: number) => (pixelRatio = r),
    getSize: (v: { set(x: number, y: number): unknown }) => v.set(390, 664),
    getDrawingBufferSize: (v: { set(x: number, y: number): unknown }) => v.set(780, 1328),
    capabilities: { isWebGL2: true, maxSamples: 4 },
    autoClear: true,
    toneMapping: 0,
    toneMappingExposure: 1,
    outputColorSpace: 'srgb',
    domElement: { width: 780, height: 1328 },
  } as unknown as WebGLRenderer;
}

describe('the bloom reads only finite scene texels (#215)', () => {
  it.each(QUALITY_LEVELS.filter((level) => QUALITY_PRESETS[level].bloom))(
    '%s: the luminance pass guards its read of the scene',
    (level) => {
      const post = new PostPipeline(iosRenderer(), new Scene(), new PerspectiveCamera(), {
        ...QUALITY_PRESETS[level],
      });
      const bloom = (
        post as unknown as { bloom: { luminanceMaterial: { fragmentShader: string } } }
      ).bloom;
      const shader = bloom.luminanceMaterial.fragmentShader;
      expect(shader).toContain('vec4 fchFiniteTexel(');
      expect(shader).toContain('fchFiniteTexel(texture2D(inputBuffer,vUv))');
      // The unguarded read is gone: it was the bloom's only read of the scene.
      expect(shader).not.toMatch(/texel=texture2D\(inputBuffer/);
      expect(chosenFormats.get('post.bloomInput')).toBe('finite');
      post.dispose();
    },
  );
});

describe('fchFiniteTexel in a real WebGL2 (#215)', () => {
  let browser: Awaited<ReturnType<typeof chromium.launch>>;
  beforeAll(async () => {
    browser = await chromium.launch({
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
  });
  afterAll(async () => {
    await browser?.close();
  });

  it('turns NaN and infinite texels black and passes finite ones through', async () => {
    const page = await browser.newPage();
    const out = await page.evaluate((glsl) => {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2');
      if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
      // Texels: finite, NaN, +Inf, -Inf, NaN in alpha only (alpha is not bloomed), bright finite.
      // prettier-ignore
      const input = new Float32Array([
        0.25, 0.5, 0.75, 1,
        Number.NaN, 0.5, 0.5, 1,
        0.1, Number.POSITIVE_INFINITY, 0.1, 1,
        0.1, 0.1, Number.NEGATIVE_INFINITY, 1,
        0.375, 0.375, 0.375, Number.NaN,
        300, 200, 100, 1,
      ]);
      const W = input.length / 4;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, 1, 0, gl.RGBA, gl.FLOAT, input);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const target = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, target);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, W, 1);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
      const compile = (type: number, src: string) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)!);
        return s;
      };
      const program = gl.createProgram()!;
      gl.attachShader(
        program,
        compile(
          gl.VERTEX_SHADER,
          `#version 300 es
          void main() {
            vec2 p = vec2(float(gl_VertexID % 2), float(gl_VertexID / 2)) * 4.0 - 1.0;
            gl_Position = vec4(p, 0.0, 1.0);
          }`,
        ),
      );
      gl.attachShader(
        program,
        compile(
          gl.FRAGMENT_SHADER,
          `#version 300 es
          precision highp float;
          // The precision the luminance shader samples at with a half-float frame buffer.
          uniform mediump sampler2D inputBuffer;
          out vec4 color;
          ${glsl}
          void main() {
            color = fchFiniteTexel(texelFetch(inputBuffer, ivec2(gl_FragCoord.xy), 0));
          }`,
        ),
      );
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link failed');
      gl.useProgram(program);
      gl.viewport(0, 0, W, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const result = new Float32Array(W * 4);
      gl.readPixels(0, 0, W, 1, gl.RGBA, gl.FLOAT, result);
      return Array.from(result, (v) => (Number.isFinite(v) ? v : String(v)));
    }, FINITE_TEXEL_GLSL);
    expect(out).not.toBeNull();
    // prettier-ignore
    expect(out).toEqual([
      0.25, 0.5, 0.75, 1,
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
      0.375, 0.375, 0.375, 'NaN',
      300, 200, 100, 1,
    ]);
  });
});
