import { Color, MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three';
import { describe, expect, it } from 'vitest';
import { GHOST_FRAGMENT, setGhost, setOutline } from '../src/characters/ghost-rim';

/**
 * #296 round 12 review: a downed teammate whose ground ring would be mostly hidden has their body's
 * edge lit in the downed pink instead. It rides on the faded body's own program (no new one), with
 * a colour of its own per material.
 */
describe('the downed outline on a faded body', () => {
  const compile = (m: MeshStandardMaterial) => {
    const shader = {
      uniforms: {},
      vertexShader: '',
      fragmentShader: '#include <common>\nvoid main() {\n#include <opaque_fragment>\n}',
    } as unknown as WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, undefined as never);
    return shader;
  };

  it('is a uniform of the ghost program, off until set, and per material', () => {
    const a = new MeshStandardMaterial();
    const b = new MeshStandardMaterial();
    setGhost(a, true);
    setGhost(b, true);
    const sa = compile(a);
    const sb = compile(b);
    expect(sa.fragmentShader).toContain('uFchOutline');
    expect(GHOST_FRAGMENT).toContain('uFchOutline');
    const ua = (sa.uniforms as Record<string, { value: { w: number; x: number } }>).uFchOutline!;
    const ub = (sb.uniforms as Record<string, { value: { w: number } }>).uFchOutline!;
    expect(ua.value.w).toBe(0);
    setOutline(a, new Color(1, 0.4, 0.4));
    expect(ua.value.w).toBeGreaterThan(0.5);
    expect(ua.value.x).toBe(1);
    expect(ub.value.w).toBe(0);
    setOutline(a, null);
    expect(ua.value.w).toBe(0);
    // The program is the ghost's own: its key does not change with the outline.
    const key = a.customProgramCacheKey();
    setOutline(a, new Color(1, 0, 0));
    expect(a.customProgramCacheKey()).toBe(key);
  });
});
