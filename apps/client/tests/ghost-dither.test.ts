import { MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three';
import { describe, expect, it } from 'vitest';
import { ghostDither } from '../src/characters/ghost-dither';
import { setGhost } from '../src/characters/ghost-rim';

/** What a material's compile hook makes of a standard shader. */
function compiled(m: MeshStandardMaterial): string {
  const shader = {
    uniforms: {},
    vertexShader: '',
    fragmentShader: '#include <common>\nvoid main() {\n#include <opaque_fragment>\n}',
  } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, undefined as never);
  return shader.fragmentShader;
}

/** A character material: it has its own program key, as every one the rigs make does. */
function characterMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial();
  m.customProgramCacheKey = () => 'fch-detail-skin';
  return m;
}

describe('dithered fade trial (#339)', () => {
  it('is off unless asked for, and only in builds with test switches', () => {
    expect(ghostDither('', true)).toBe(false);
    expect(ghostDither('?ghost=dither', true)).toBe(true);
    expect(ghostDither('?ghost=dither', false)).toBe(false);
  });

  it('cuts the faded body away under its own program key, and puts the standing one back', () => {
    const m = characterMaterial();
    const standing = m.customProgramCacheKey();
    setGhost(m, true, true);
    expect(m.customProgramCacheKey()).toBe(`${standing}|ghost-dither`);
    const source = compiled(m);
    expect(source).toContain('fchDither( gl_FragCoord.xy )');
    expect(source).toContain('discard;');
    // The rim's alpha lift comes before the cut, so the silhouette keeps its pixels.
    expect(source.indexOf('fchRim * uFchGhost.z')).toBeLessThan(source.indexOf('discard;'));
    setGhost(m, false, true);
    expect(m.customProgramCacheKey()).toBe(standing);
  });

  it('leaves today’s blended fade unchanged', () => {
    const m = characterMaterial();
    setGhost(m, true);
    expect(m.customProgramCacheKey().endsWith('|ghost')).toBe(true);
    expect(compiled(m)).not.toContain('fchDither');
  });
});
