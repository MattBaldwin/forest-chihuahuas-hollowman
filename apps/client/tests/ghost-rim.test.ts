import { MeshStandardMaterial, Vector4, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { ghostRimUniforms, inTheWayLook, setGhost } from '../src/characters/ghost-rim';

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

/** The uniform object the shader is given as it compiles. */
function compiled(m: MeshStandardMaterial): { value: Vector4 } {
  const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '', fragmentShader: '' };
  m.onBeforeCompile(shader as never, null as unknown as WebGLRenderer);
  return shader.uniforms.uFchGhost as { value: Vector4 };
}

describe('a faded body', () => {
  it('takes on the edge of one who strikes little by little', () => {
    ghostRimUniforms.uFchGhost.value.set(1.4, 2, 0.8, 1);
    const at = [0, 0.5, 1].map((edge) => inTheWayLook(edge, new Vector4()));
    expect(at[0]!.x).toBe(0);
    expect(at[1]!.x).toBeCloseTo(0.7);
    expect(at[1]!.w).toBeCloseTo(0.56);
    expect(at[2]!.toArray()).toEqual([1.4, 2, 0.8, 1]);
  });

  it('in the way has no rim and hardly any light; downed keeps both', () => {
    const downed = new MeshStandardMaterial();
    const inTheWay = new MeshStandardMaterial();
    setGhost(downed, true);
    setGhost(inTheWay, true, inTheWayLook(0, new Vector4()));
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
    setGhost(m, true, inTheWayLook(0, new Vector4()));
    const key = m.customProgramCacheKey();
    setGhost(m, true);
    expect(m.customProgramCacheKey()).toBe(key);
    expect(look(m).ghost).toBe(ghostRimUniforms.uFchGhost.value);
    setGhost(m, false);
    expect(m.customProgramCacheKey()).toBe(own);
  });

  it('takes the look asked for the second time it fades too, on every material', () => {
    // three gives a material that goes back to a program it had the uniforms it had with it: what
    // the first fade handed over is all the shader ever reads. In a reviewed film a creature's
    // trousers kept the rim of its last blow while the rest of it had none.
    const m = new MeshStandardMaterial();
    setGhost(m, true);
    const read = compiled(m);
    setGhost(m, false);
    setGhost(m, true, inTheWayLook(0, new Vector4()));
    expect(read.value.x).toBe(0);
    setGhost(m, true);
    expect(read.value).toBe(ghostRimUniforms.uFchGhost.value);
  });
});
