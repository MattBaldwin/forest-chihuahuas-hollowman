import {
  BoxGeometry,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Scene,
  ShaderLib,
  Texture,
  type Vector2,
} from 'three';
import { describe, expect, it } from 'vitest';
import { DetailMaterial } from '../src/characters/surfaces';
import { createBeamCookie } from '../src/engine/lighting/flashlight-beam';
import { HeightFog } from '../src/engine/look/height-fog';
import {
  DEFAULT_LAMP_CEILING,
  LAMP_CEILING_EXEMPT,
  lampCeilingGaps,
  lampCeilingOf,
  lampLevelled,
  levelLamps,
} from '../src/engine/look/lamp-ceiling';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';
import type { ForestMaps } from '../src/scenes/forest/forest-maps';
import {
  createForestFloor,
  createForestMaterials,
  LAMP_LIMIT,
  SURFACE_LAMP,
} from '../src/scenes/forest/forest-materials';

/** Compile a material's shader as three does, without a GPU. */
function compile(material: Material) {
  const m = material as Material & Record<string, unknown>;
  const lib = m.isMeshLambertMaterial
    ? ShaderLib.lambert
    : m.isMeshPhongMaterial
      ? ShaderLib.phong
      : ShaderLib.physical;
  const shader = {
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
    uniforms: {} as Record<string, { value: unknown }>,
  };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
}
const mesh = (m: Material, name = '') => {
  const o = new Mesh(new BoxGeometry(), m);
  o.name = name;
  return o;
};
const texture = new Texture();
const pair = { map: texture, normalMap: texture };
const maps = {
  canopy: texture,
  needles: texture,
  undergrowth: texture,
  bark: pair,
  moss: pair,
  litter: pair,
  ash: pair,
} as unknown as ForestMaps;

describe('the lamp ceiling (#259)', () => {
  it('is in every kind of lit material the fog patches, with no shader of its own', () => {
    const fog = new HeightFog(new Scene());
    for (const m of [
      new MeshStandardMaterial(),
      new MeshPhysicalMaterial(),
      new MeshLambertMaterial(),
      new MeshPhongMaterial(),
    ]) {
      fog.patch(m);
      const { fragmentShader, uniforms } = compile(m);
      // Once where it is declared, once for point lights and once for spot lights.
      expect(fragmentShader.split('fchLampLevelled(')).toHaveLength(4);
      const { knee, max } = DEFAULT_LAMP_CEILING;
      expect((uniforms.fchLamp!.value as Vector2).toArray()).toEqual([knee, max]);
    }
    const [a, b] = [new MeshStandardMaterial(), new MeshStandardMaterial()];
    b.userData.lampCeiling = { knee: 0, max: 30 };
    fog.patch(a);
    fog.patch(b);
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
  });

  it('never touches the sun and the moon', () => {
    const at = (info: string) => {
      const chunk = levelLamps();
      const from = chunk.indexOf(info);
      expect(from).toBeGreaterThan(-1);
      return chunk.slice(from, chunk.indexOf('RE_Direct(', from)).includes('fchLampLevelled');
    };
    expect(at('getSpotLightInfo(')).toBe(true);
    expect(at('getPointLightInfo(')).toBe(true);
    expect(at('getDirectionalLightInfo(')).toBe(false);
  });

  it('lets no light past the edge of the beam’s pattern', () => {
    // Three skips the pattern outside its square, which drew bright lines beside the beam.
    expect(levelLamps()).not.toContain('inSpotLightMap ?');
    expect(levelLamps()).toContain('directLight.color = directLight.color * spotColor.rgb;');
    // So the pattern must be black all along its border.
    const { data, width, height } = createBeamCookie().image as {
      data: Uint8Array;
      width: number;
      height: number;
    };
    for (let i = 0; i < width; i++) {
      for (const [x, y] of [
        [i, 0],
        [i, height - 1],
        [0, i],
        [width - 1, i],
      ] as const) {
        expect(data[(y * width + x) * 4]).toBe(0);
      }
    }
  });

  it('comes after the beam’s pattern and its shadow, which would dim levelled light', () => {
    const chunk = levelLamps();
    const spot = chunk.slice(chunk.indexOf('getSpotLightInfo('));
    const level = spot.indexOf('fchLampLevelled(');
    expect(spot.indexOf('spotLightMap[')).toBeGreaterThan(-1);
    expect(spot.indexOf('spotLightMap[')).toBeLessThan(level);
    expect(spot.indexOf('spotShadowMap[')).toBeLessThan(level);
    expect(level).toBeLessThan(spot.indexOf('RE_Direct('));
  });

  it('holds a surface steady from arm’s length to 4 m, and leaves faint light alone', () => {
    const { intensity, decay } = DEFAULT_LOOK.flashlight.upright;
    const beam = (d: number) => intensity / Math.pow(d, decay);
    for (const c of [
      DEFAULT_LAMP_CEILING,
      { knee: 0, max: LAMP_LIMIT },
      { knee: 0, max: SURFACE_LAMP.bark },
      { knee: 0, max: SURFACE_LAMP.ground },
    ]) {
      expect(lampLevelled(beam(1.2), c)).toBeLessThan(c.max);
      expect(lampLevelled(beam(1.2), c) / lampLevelled(beam(4), c)).toBeLessThan(1.3);
    }
    // The fire, three metres away.
    const fire = DEFAULT_LOOK.fire.intensity / 9;
    expect(lampLevelled(fire, DEFAULT_LAMP_CEILING)).toBe(fire);
    // No step where it starts to level off.
    const { knee } = DEFAULT_LAMP_CEILING;
    expect(lampLevelled(knee + 1e-4, DEFAULT_LAMP_CEILING)).toBeCloseTo(knee, 3);
  });

  it('covers the forest’s and the campsites’ own materials, textures loaded or not', () => {
    for (const m of [maps, null]) {
      const { bark, stem, weathered, leaves } = createForestMaterials(m);
      const all = [bark, stem, weathered, ...Object.values(leaves), createForestFloor(maps)];
      const scene = new Scene();
      const fog = new HeightFog(scene);
      scene.add(...all.map((x) => mesh(x)));
      fog.applyTo(scene);
      all.forEach(compile);
      expect(lampCeilingGaps(scene)).toEqual({ gaps: [], uncompiled: [] });
    }
  });

  it('names a lit material that has none', () => {
    const scene = new Scene();
    const fog = new HeightFog(scene);
    const props = new Group();
    props.name = 'props';
    scene.add(props);
    const good = new MeshStandardMaterial({ name: 'good' });
    // Opted out of the fog, so never patched.
    const fogless = new MeshStandardMaterial({ name: 'fogless', fog: false });
    // Brings its own copy of the lights code, so the patch finds nothing to level.
    const own = new MeshStandardMaterial({ name: 'own-lights' });
    own.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', '// mine');
    };
    const unlit = new MeshBasicMaterial({ name: 'unlit', fog: false });
    props.add(...[good, fogless, own, unlit].map((m) => mesh(m, m.name)));
    fog.applyTo(scene);
    const late = new MeshStandardMaterial({ name: 'added-later' });
    props.add(mesh(late, 'late'));
    [good, own, late].forEach(compile);
    const { gaps, uncompiled } = lampCeilingGaps(scene);
    expect(uncompiled).toEqual([]);
    expect(gaps.map((g) => /"(.*)"/.exec(g)![1])).toEqual(['fogless', 'own-lights', 'added-later']);
  });

  it('leaves out only characters, which level lamps themselves', () => {
    expect(LAMP_CEILING_EXEMPT).toHaveLength(1);
    expect(LAMP_CEILING_EXEMPT[0]!.why).toMatch(/#281.*#285/);
    const skin = new DetailMaterial({
      kind: 'skin',
      detail: 'skin',
      normalScale: 1,
      roughness: 0.6,
    } as unknown as ConstructorParameters<typeof DetailMaterial>[0]);
    expect(lampCeilingOf(skin)).toBeNull();
    expect(lampCeilingOf(new MeshStandardMaterial())).toEqual(DEFAULT_LAMP_CEILING);
  });
});

describe('a surface that levels lamps itself (the new look, #393)', () => {
  it('is no gap once its finished shader shows the bend; one without it still is', async () => {
    const { trialMaterial } = await import('../src/scenes/look-trial/material');
    const { levelsLampsItself } = await import('../src/engine/look/lamp-ceiling');
    const stones = trialMaterial({ soft: 0.6 });
    stones.name = 'stones';
    // The same kind of surface, its direct light left as three has it.
    const bare = new MeshStandardMaterial({ name: 'bare' });
    // The new look's switch without the bend: still a fault.
    const switched = new MeshStandardMaterial({ name: 'switched-only' });
    const notYet = new MeshStandardMaterial({ name: 'not-yet' });
    const scene = new Scene();
    scene.add(...[stones, bare, switched, notYet].map((m) => mesh(m, m.name)));
    const sources = new Map<Material, string | null>([
      [stones, compile(stones).fragmentShader],
      [bare, compile(bare).fragmentShader],
      [switched, '#undef RE_Direct\n#define RE_Direct LtDirect\nvoid LtDirect() {}'],
      [notYet, null],
    ]);
    expect(levelsLampsItself(sources.get(stones)!)).toBe(true);
    const { gaps, uncompiled } = lampCeilingGaps(scene, (m) => sources.get(m) ?? null);
    expect(gaps.map((g) => /"(.*)"/.exec(g)![1])).toEqual(['bare', 'switched-only']);
    expect(uncompiled.map((g) => /"(.*)"/.exec(g)![1])).toEqual(['not-yet']);
  });
});
