/**
 * Ground cover without shadow lookups (#412, behind `&cover=unshaded`): the same leaves material
 * with its shadow code compiled out, vertex and fragment, and a program of its own.
 */
import { ShaderChunk, Texture, type WebGLProgramParametersWithUniforms } from 'three';
import { describe, expect, it } from 'vitest';
import { unshadedCover } from '../src/scenes/look-trial/flag';
import { trialMaterial } from '../src/scenes/look-trial/material';

const compiled = (unshaded: boolean) => {
  const m = trialMaterial({ leaves: new Texture(), through: 0.7, wind: true, unshaded });
  const shader = {
    vertexShader: ShaderChunk.meshlambert_vert,
    fragmentShader: ShaderChunk.meshlambert_frag,
    uniforms: {},
  } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, null as never);
  return { m, shader };
};

describe('unshaded ground cover (#412)', () => {
  it('is off unless asked for', () => {
    expect(unshadedCover('')).toBe(false);
    expect(unshadedCover('?look=trial')).toBe(false);
    expect(unshadedCover('?look=trial&cover=unshaded')).toBe(true);
  });

  it('compiles the shadow code out of both shaders, and only that', () => {
    const lit = compiled(false);
    const flat = compiled(true);
    const off = '#undef USE_SHADOWMAP\n';
    expect(lit.shader.vertexShader.startsWith(off)).toBe(false);
    expect(lit.shader.fragmentShader.startsWith(off)).toBe(false);
    expect(flat.shader.vertexShader).toBe(off + lit.shader.vertexShader);
    expect(flat.shader.fragmentShader).toBe(off + lit.shader.fragmentShader);
    // Its own program: never shared with the shaded leaves of the crowns.
    expect(flat.m.customProgramCacheKey()).not.toBe(lit.m.customProgramCacheKey());
    // The crowns' key as it was, so their program is not compiled anew.
    expect(lit.m.customProgramCacheKey()).not.toContain('unshaded');
  });
});
