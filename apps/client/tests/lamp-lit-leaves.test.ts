import { Color, type Material, Scene, ShaderLib, Texture, Vector3 } from 'three';
import type { ForestMaps } from '../src/scenes/forest/forest-maps';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { HeightFog } from '../src/engine/look/height-fog';
import {
  createForestFloor,
  createForestMaterials,
  LAMP_LIMIT,
  LAMP_RICHNESS,
  SURFACE_LAMP,
} from '../src/scenes/forest/forest-materials';

/** The fragment shader a material compiles, includes of this patch expanded. */
function fragmentOf(material: Material): string {
  const { vertexShader, fragmentShader } = ShaderLib.lambert;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader as never, null as never);
  return shader.fragmentShader;
}

describe('leaves under a lamp (#259)', () => {
  const leaf = createForestMaterials(null).leaves.undergrowth;
  const glsl = fragmentOf(leaf);

  it('greys leaves only for the moon and the sky, never for a flashlight or the fire', () => {
    expect(glsl).toContain('indirectDiffuse += irradiance * BRDF_Lambert( fchMoonlit )');
    expect(glsl).toContain('directDiffuse += irradiance * BRDF_Lambert( fchLeaf )');
    expect(glsl).not.toMatch(/BRDF_Lambert\( material\.diffuseColor \)/);
    // The one way a direct light gets the moonlit colour.
    expect(glsl.match(/fchLeaf = fchMoonlit/g)).toHaveLength(1);
    expect(glsl).toContain('directLight.direction == directionalLights[ 0 ].direction');
    // Declared before the leaf's colour is worked out.
    expect(glsl.indexOf('vec3 fchMoonlit = ')).toBeLessThan(glsl.indexOf('fchMoonlit = mix('));
  });

  it.each([1.5, 4, 8])('keeps a green hue and does not burn out in the beam at %s m', (d) => {
    // The shader's own sums, with the upright flashlight's strength and falloff.
    const { intensity, decay } = DEFAULT_LOOK.flashlight.upright;
    const beam = intensity / Math.pow(d, decay);
    const day = new Color('#5f8a35');
    const luma = 0.3 * day.r + 0.6 * day.g + 0.1 * day.b;
    const lit = (c: number) =>
      (Math.max(0, luma + (c - luma) * LAMP_RICHNESS) / (1 + beam / LAMP_LIMIT)) * beam;
    const hsl = { h: 0, s: 0, l: 0 };
    const [r, g, b] = [lit(day.r), lit(day.g), lit(day.b)];
    const peak = Math.max(r, g, b);
    new Color(r / peak, g / peak, b / peak).getHSL(hsl);
    const want = { h: 0, s: 0, l: 0 };
    day.getHSL(want);
    expect(Math.abs(hsl.h - want.h) * 360).toBeLessThan(15);
    // Within a stop of the same leaf at 8 m, however close.
    expect(peak).toBeLessThan(LAMP_LIMIT * day.g * 2);
  });
});

describe('bark and ground under a lamp (#259)', () => {
  const texture = new Texture();
  const pair = { map: texture, normalMap: texture };
  const maps = { canopy: texture, needles: texture, undergrowth: texture } as object;
  const floor = createForestFloor({
    ...maps,
    bark: pair,
    moss: pair,
    litter: pair,
    ash: pair,
  } as unknown as ForestMaps);
  const { bark } = createForestMaterials(null);

  it.each([
    ['ground', floor, SURFACE_LAMP.ground],
    ['bark', bark, SURFACE_LAMP.bark],
  ] as const)('%s levels off near a lamp, and never for the moon or sun', (_, m, limit) => {
    const glsl = fragmentOf(m);
    expect(glsl).toContain(`/ ${limit.toFixed(1)} );`);
    expect(glsl).toContain('dotNL * fchLevel * directLight.color');
    expect(glsl).toMatch(
      /directLight\.direction == directionalLights\[ 0 \]\.direction \) \{\s+dotNL = saturate\( fchDot \);\s+fchLevel = 1\.0;/,
    );
    // From 1.2 m to 4 m the beam weakens four times; what the surface shows, much less.
    const { intensity, decay } = DEFAULT_LOOK.flashlight.upright;
    const shown = (d: number) => {
      const e = intensity / Math.pow(d, decay);
      return e / (1 + e / limit);
    };
    expect(shown(1.2)).toBeLessThan(limit);
    expect(shown(1.2) / shown(4)).toBeLessThan(1.3);
  });
});

describe('campsite props under a lamp (#259)', () => {
  it('level off near a lamp once their texture has loaded, and never for the moon or sun', () => {
    const texture = new Texture();
    const pair = { map: texture, normalMap: texture };
    const { weathered } = createForestMaterials({
      canopy: texture,
      needles: texture,
      undergrowth: texture,
      bark: pair,
      moss: pair,
      litter: pair,
      ash: pair,
    } as unknown as ForestMaps);
    const shader = { ...ShaderLib.standard, uniforms: {} };
    weathered.onBeforeCompile(shader as never, null as never);
    const glsl = shader.fragmentShader;
    expect(glsl).toContain('fchGrime');
    expect(glsl).toContain(`/ ${SURFACE_LAMP.props.toFixed(1)} );`);
    expect(glsl).toContain('directLight.color *= fchLevel;');
    expect(glsl).toContain(
      'if ( fchLight.direction == directionalLights[ 0 ].direction ) fchLevel = 1.0;',
    );
    // The levelled light is what three's own shading then uses.
    expect(glsl.indexOf('directLight.color *= fchLevel;')).toBeLessThan(
      glsl.indexOf('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );'),
    );
  });
});

describe('the painted treeline (#259)', () => {
  it('takes the fire’s amber as real fogged trees do when the viewer stands by the fire', () => {
    const fog = new HeightFog(new Scene());
    fog.update(DEFAULT_LOOK, new Vector3(), 12, 1);
    const far = fog.farColor(new Vector3(200, 2, 0), new Color());
    const near = fog.farColor(new Vector3(2, 2, 0), new Color());
    expect(far.equals(fog.fog.color)).toBe(true);
    // Warmer: more red for its blue.
    expect(near.r / near.b).toBeGreaterThan(far.r / far.b);
  });
});
