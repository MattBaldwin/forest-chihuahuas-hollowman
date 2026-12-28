/**
 * Ground cover without shadow lookups (#412, behind `&cover=unshaded`): the same leaves material
 * with its shadow code compiled out, vertex and fragment, and a program of its own.
 */
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  ShaderChunk,
  Texture,
  MeshLambertMaterial,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { unshadedCover } from '../src/scenes/look-trial/flag';
import { trialMaterial } from '../src/scenes/look-trial/material';
import { farShade, isLeafCard, sceneParts } from '../src/scenes/scene-parts';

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

  it('is switched at run time by the speed test, the same shaders, the crowns left as they are', () => {
    const leaves = compiled(false).m;
    const cover = new InstancedMesh(new BoxGeometry(1, 0.5, 1), leaves, 10);
    const crown = new InstancedMesh(new BoxGeometry(1, 12, 1), leaves, 10);
    const plants = new Group().add(cover, crown);
    const parts = sceneParts({
      three: { shadowMap: {} } as never,
      scene: new Group().add(plants),
      plants: () => [plants],
      people: () => [],
      scale: () => 1,
      setScale: () => undefined,
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
    });
    parts.set('coverShaded', false);
    const twin = cover.material as MeshLambertMaterial;
    expect(twin).not.toBe(leaves);
    expect(crown.material).toBe(leaves);
    expect([twin.map, twin.alphaTest, twin.alphaToCoverage, twin.side, twin.vertexColors]).toEqual([
      leaves.map,
      leaves.alphaTest,
      leaves.alphaToCoverage,
      leaves.side,
      leaves.vertexColors,
    ]);
    // What it compiles is what `&cover=unshaded` compiles.
    const shader = {
      vertexShader: ShaderChunk.meshlambert_vert,
      fragmentShader: ShaderChunk.meshlambert_frag,
      uniforms: {},
    } as unknown as WebGLProgramParametersWithUniforms;
    twin.onBeforeCompile(shader, null as never);
    const asked = compiled(true).shader;
    expect([shader.vertexShader, shader.fragmentShader]).toEqual([
      asked.vertexShader,
      asked.fragmentShader,
    ]);
    expect(twin.customProgramCacheKey()).not.toBe(leaves.customProgramCacheKey());
    parts.set('coverShaded', true);
    expect(cover.material).toBe(leaves);
    // Again: the same twin, no new program to compile.
    parts.set('coverShaded', false);
    expect(cover.material).toBe(twin);
    parts.set('coverShaded', true);
  });

  it('keeps nine shadow samples near and takes one from 15 m on, on its own program', () => {
    const leaves = compiled(false).m;
    const cover = new InstancedMesh(new BoxGeometry(1, 0.5, 1), leaves, 10);
    const crown = new InstancedMesh(new BoxGeometry(1, 12, 1), leaves, 10);
    const plants = new Group().add(cover, crown);
    const parts = sceneParts({
      three: { shadowMap: {} } as never,
      scene: new Group().add(plants),
      plants: () => [plants],
      people: () => [],
      scale: () => 1,
      setScale: () => undefined,
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
    });
    parts.set('coverFarShade', false);
    const twin = cover.material as MeshLambertMaterial;
    expect(crown.material).toBe(leaves);
    const shader = {
      vertexShader: ShaderChunk.meshlambert_vert,
      fragmentShader: ShaderChunk.meshlambert_frag,
      uniforms: {},
    } as unknown as WebGLProgramParametersWithUniforms;
    twin.onBeforeCompile(shader, null as never);
    const lit = compiled(false).shader;
    // The forest's own filter, as it is, within 15 m; one sample beyond; nothing else changed.
    expect(farShade(lit.fragmentShader)).toBe(shader.fragmentShader);
    expect(shader.fragmentShader).toContain(
      'if ( length( vViewPosition ) > 15.0 ) shadow = texture( shadowMap, shadowCoord.xyz );',
    );
    expect(shader.fragmentShader.match(/shadow \+= wu\[ i \]/g)).toHaveLength(1);
    expect(shader.vertexShader).toBe(lit.vertexShader);
    expect(twin.customProgramCacheKey()).toBe(`${leaves.customProgramCacheKey()}|far-shade`);
    parts.set('coverFarShade', true);
    expect(cover.material).toBe(leaves);
    // If the forest's filter changes, the row says so (and draws the cover as it is).
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(farShade('void main() {}')).toBe('void main() {}');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('shadow filter'));
    error.mockRestore();
  });

  it('changes only the leaf cards among the low meshes, as `&cover=unshaded` does', () => {
    const leaves = compiled(false).m;
    const stones = trialMaterial({ color: '#777' });
    const oldWorld = new MeshLambertMaterial({ map: new Texture(), alphaTest: 0.5 });
    expect([leaves, stones, oldWorld].map(isLeafCard)).toEqual([true, false, false]);
    const low = (m: Material) => new InstancedMesh(new BoxGeometry(1, 0.5, 1), m, 4);
    const [cover, stone, old] = [low(leaves), low(stones), low(oldWorld)];
    const plants = new Group().add(cover, stone, old);
    const parts = sceneParts({
      three: { shadowMap: {} } as never,
      scene: new Group().add(plants),
      plants: () => [plants],
      people: () => [],
      scale: () => 1,
      setScale: () => undefined,
      setPost: () => undefined,
      setSimulation: () => undefined,
      setMessages: () => undefined,
    });
    for (const part of ['coverShaded', 'coverFarShade'] as const) {
      parts.set(part, false);
      expect(cover.material, part).not.toBe(leaves);
      expect([stone.material, old.material], part).toEqual([stones, oldWorld]);
      parts.set(part, true);
      expect(cover.material, part).toBe(leaves);
    }
  });
});
