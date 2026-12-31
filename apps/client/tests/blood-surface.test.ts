import { MeshStandardMaterial, ShaderChunk, ShaderLib, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { asBlood } from '../src/combat-fx/blood-surface';

/** The light decides how bright the blood on the ground is, never its hue (#310). */
describe('the surface of blood on the ground', () => {
  it('finds every place in the lit shader it changes: with one missing it would be lit as before', () => {
    const { vertexShader, fragmentShader } = ShaderLib.standard;
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    const m = asBlood(new MeshStandardMaterial());
    m.onBeforeCompile(shader as never, null as unknown as WebGLRenderer);
    expect(shader.vertexShader).toContain('vBloodAt = ');
    expect(shader.fragmentShader).toContain('float bloodNoise(');
    expect(shader.fragmentShader).toContain('bloodThick');
    expect(shader.fragmentShader).toContain('float bloodLight = ');
    // (These are three's own, where the changed ones take them from.)
    expect(shader.fragmentShader.indexOf('float bloodLight')).toBeGreaterThan(
      shader.fragmentShader.indexOf('vec3 totalDiffuse'),
    );
    expect(ShaderChunk.opaque_fragment).toContain('outgoingLight');
    // The colour goes in once, in the blood's own light.
    expect(shader.fragmentShader).not.toContain('#include <color_fragment>');
  });

  it('is a stain and no lid: the ground shows through its thickest part', () => {
    const shader = { ...ShaderLib.standard, uniforms: {} };
    asBlood(new MeshStandardMaterial()).onBeforeCompile(shader as never, null as never);
    const most = Number(/diffuseColor\.a = ([\d.]+) \*/.exec(shader.fragmentShader)?.[1]);
    expect(most).toBeGreaterThan(0.6);
    expect(most).toBeLessThan(0.85);
  });
});
