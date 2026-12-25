import { MeshStandardMaterial, type Vector4, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { ghostRimUniforms, setGhost } from '../src/characters/ghost-rim';

/** The two looks of a faded body share one program (#310): downed glows, in the way goes dim. */
function look(m: MeshStandardMaterial): { ghost: Vector4; fragment: string } {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '',
    fragmentShader: '#include <common>\n#include <opaque_fragment>',
  };
  m.onBeforeCompile(shader as never, null as unknown as WebGLRenderer);
  return { ghost: shader.uniforms.uFchGhost!.value as Vector4, fragment: shader.fragmentShader };
}

describe('a faded body', () => {
  it('in the way has no rim and hardly any light; downed keeps both', () => {
    const downed = new MeshStandardMaterial();
    const inTheWay = new MeshStandardMaterial();
    setGhost(downed, true);
    setGhost(inTheWay, true, true);
    const a = look(downed);
    const b = look(inTheWay);
    expect(a.ghost).toBe(ghostRimUniforms.uFchGhost.value);
    expect(a.ghost.w).toBe(1);
    expect(b.ghost.x).toBe(0);
    expect(b.ghost.z).toBe(0);
    expect(b.ghost.w).toBeLessThan(0.2);
    expect(a.fragment).toBe(b.fragment);
    expect(downed.customProgramCacheKey()).toBe(inTheWay.customProgramCacheKey());
  });

  it('changes look without a new program, and stands again with its own', () => {
    const m = new MeshStandardMaterial();
    const own = m.customProgramCacheKey();
    setGhost(m, true, true);
    const key = m.customProgramCacheKey();
    setGhost(m, true, false);
    expect(m.customProgramCacheKey()).toBe(key);
    expect(look(m).ghost).toBe(ghostRimUniforms.uFchGhost.value);
    setGhost(m, false);
    expect(m.customProgramCacheKey()).toBe(own);
  });
});
