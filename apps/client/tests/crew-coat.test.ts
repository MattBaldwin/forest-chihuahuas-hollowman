import type { Vector4 } from 'three';
import { Color, ShaderLib, Texture, UniformsUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { paintedMaterial } from '../src/scenes/look-trial/painted';

/**
 * #465: a crew member's coat is SET to its type's colour through one uniform of the painted surface,
 * off unless given, so every painted body keeps the one program.
 */
const paint = () => ({ color: new Texture(), relief: new Texture() });
function coatOf(m: ReturnType<typeof paintedMaterial>): Vector4 {
  const shader = {
    uniforms: UniformsUtils.clone(ShaderLib.physical.uniforms),
    vertexShader: ShaderLib.physical.vertexShader,
    fragmentShader: ShaderLib.physical.fragmentShader,
  };
  m.onBeforeCompile(shader as never, {} as never);
  expect(shader.fragmentShader).toContain('ltCoat');
  return (shader.uniforms as Record<string, { value: unknown }>).ltCoat!.value as Vector4;
}

describe('a crew coat (#465)', () => {
  it('is off unless given, and given is its colour, on', () => {
    expect(coatOf(paintedMaterial(paint())).w).toBe(0);
    const c = new Color('#7d848c');
    const set = coatOf(paintedMaterial(paint(), {}, 2.4, undefined, 0, 0, '#7d848c'));
    expect(set.w).toBe(1);
    expect([set.x, set.y, set.z]).toEqual([c.r, c.g, c.b]);
  });

  it('keeps the one program: the same key and the same source with a coat or without', () => {
    const plain = paintedMaterial(paint());
    const coated = paintedMaterial(paint(), {}, 2.4, undefined, 0, 0, '#5a3a28');
    expect(coated.customProgramCacheKey()).toBe(plain.customProgramCacheKey());
    const source = (m: typeof plain) => {
      const shader = {
        uniforms: UniformsUtils.clone(ShaderLib.physical.uniforms),
        vertexShader: ShaderLib.physical.vertexShader,
        fragmentShader: ShaderLib.physical.fragmentShader,
      };
      m.onBeforeCompile(shader as never, {} as never);
      return shader.vertexShader + shader.fragmentShader;
    };
    expect(source(coated)).toBe(source(plain));
  });
});
