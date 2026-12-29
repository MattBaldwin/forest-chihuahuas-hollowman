import {
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Texture,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { ShaderLib, UniformsUtils } from 'three';
import { expect, it } from 'vitest';
import type { ItemHold } from '../src/items/hold';
import { paintedMaterial } from '../src/scenes/look-trial/painted';
import { dressHeld } from '../src/scenes/look-trial/weapons';

/** What a material's shader is given, and its text. */
function compiled(m: MeshStandardMaterial) {
  const shader = {
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
    uniforms: UniformsUtils.clone(ShaderLib.standard.uniforms),
  } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, null as unknown as WebGLRenderer);
  return shader;
}

it('what a hand holds wears the figures’ surface, on a program they have loaded (#393)', () => {
  const map = new Texture();
  const normalMap = new Texture();
  const bark = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map, normalMap }));
  const iron = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ color: '#ff0000' }));
  const things: Record<string, { object: Object3D; hold: Pick<ItemHold, 'painted'> }> = {
    stick: { object: bark, hold: { painted: [0.5, 0.25, 0.125] } },
    iron: { object: iron, hold: {} },
  };
  dressHeld({ items: () => Object.keys(things), get: (id) => things[id] });

  // The guardian's, as `FigureSet` makes it: the one that stands at every camp.
  const dog = paintedMaterial(
    { color: new Texture(), relief: new Texture() },
    { roughness: 1 },
    2.4,
  );
  const [theirs, stick, plain] = [dog, bark.material, iron.material].map((m) =>
    compiled(m as MeshStandardMaterial),
  );
  for (const [m, shader] of [
    [bark.material, stick],
    [iron.material, plain],
  ] as const) {
    expect(m.customProgramCacheKey()).toBe(dog.customProgramCacheKey());
    expect(shader!.fragmentShader).toBe(theirs!.fragmentShader);
    expect(shader!.vertexShader).toBe(theirs!.vertexShader);
    // What three.js would tell apart: a texture of its own, colours at the corners, both sides.
    expect([m.map, m.normalMap, m.vertexColors, m.side]).toEqual([null, null, false, 0]);
  }
  expect(stick!.uniforms.ltPaint!.value).toBe(map);
  expect(stick!.uniforms.ltRelief!.value).toBe(normalMap);
  // A scan's rows run from the top, a sculpt's from the bottom.
  expect(stick!.uniforms.ltGreen!.value).toBe(-1);
  expect(theirs!.uniforms.ltGreen!.value).toBe(1);
  expect(bark.material.color.toArray()).toEqual([0.5, 0.25, 0.125]);
  // Without textures its own colour shows.
  expect(iron.material.color.r).toBeCloseTo(0.8, 5);
  expect(iron.material.color.g).toBe(0);
});
