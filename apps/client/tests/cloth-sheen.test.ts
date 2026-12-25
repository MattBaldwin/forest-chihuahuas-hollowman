/**
 * How bright a garment's grazing sheen gets next to the garment itself (#259 review, #262). The
 * camera looks almost along a raised thigh in the crouch, so the whole of it is "edge": a sheen
 * brighter than the cloth turned dark trousers cream there, under the sun, the moon and the fire.
 *
 * The numbers come from the shader's own lines: the cloth block is taken out of the patched source
 * and run as arithmetic. For a grey garment under white light every colour has three equal
 * channels, so one number stands for each vector.
 */
import { Color, ShaderChunk, ShaderLib } from 'three';
import { describe, expect, it } from 'vitest';
import { patchShader } from '../src/characters/surfaces';

/** The most the sheen may add, as a multiple of the garment's own diffuse at the same angles. */
const MOST = 1.01;

type Shade = (tone: number, toLight: number, toEye: number) => { diffuse: number; sheen: number };

/** The cloth block of the patched fragment shader as a function of the garment and the angles. */
function clothShading(): Shade {
  const shader = {
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  };
  patchShader(shader, 'cloth', ShaderChunk.lights_physical_pars_fragment, true);
  const source = shader.fragmentShader;
  const end = 'mix( vec3( 1.0 ), fchHue, CLOTH_SHEEN_HUE );';
  const to = source.indexOf(end);
  // The skin's block above starts with the same line: take the nearest one before the end.
  const from = source.lastIndexOf('float fchNL =', to);
  if (from < 0 || to < 0) throw new Error('cloth block not found in the shader');
  const defines = [...source.matchAll(/#define (CLOTH_\w+) ([\d.]+)/g)]
    .map(([, name, value]) => `const ${name} = ${value};`)
    .join('\n');
  const body = source
    .slice(from, to + end.length)
    .replace(/\/\/.*$/gm, '')
    .replaceAll('dot( geometryNormal, directLight.direction )', 'toLight')
    .replaceAll('dot( geometryNormal, geometryViewDir )', 'toEye')
    .replace(/material\.diffuseColor(\.[rgb])?/g, 'tone')
    .replaceAll('directLight.color', '1.0')
    .replaceAll('diffuseBRDF', '( tone * RECIPROCAL_PI )')
    .replace(/\( 1\.0 - F \)/g, '1.0')
    .replace(/vec3\( 1\.0 \)/g, '1.0')
    .replace('reflectedLight.directDiffuse', 'diffuse')
    .replace('reflectedLight.directSpecular', 'sheen')
    .replace(/\b(float|vec3) (\w+) =/g, 'const $2 =');
  // The shader's own arithmetic, run as JavaScript.
  return new Function(
    'tone',
    'toLight',
    'toEye',
    `const { max, min, pow } = Math;
     const RECIPROCAL_PI = 1 / Math.PI;
     const saturate = ( x ) => min( 1, max( 0, x ) );
     const mix = ( a, b, t ) => a + ( b - a ) * t;
     ${defines}
     let diffuse = 0, sheen = 0;
     ${body}
     return { diffuse, sheen };`,
  ) as Shade;
}

/** The brightest channel of a garment's colour, linear, as the shader takes its tone. */
function toneOf(hex: string): number {
  const c = new Color(hex);
  return Math.max(c.r, c.g, c.b);
}

describe('cloth sheen', () => {
  const shade = clothShading();
  const FACINGS = [0, 0.05, 0.1, 0.2, 0.4, 0.7, 1];

  it.each([
    ['black', '#1c1c1e'],
    ['the default trousers', '#4a4a3a'],
    ['denim', '#4a5260'],
    ['a red shirt', '#7a3b2e'],
    ['pale cloth', '#d8d2c4'],
  ])('never outshines %s itself, at any angle', (_name, hex) => {
    const tone = toneOf(hex);
    let worst = 0;
    for (const toLight of FACINGS) {
      for (const toEye of FACINGS) {
        const { diffuse, sheen } = shade(tone, toLight, toEye);
        expect(diffuse).toBeGreaterThan(0);
        worst = Math.max(worst, sheen / diffuse);
      }
    }
    expect(worst).toBeLessThanOrEqual(MOST);
    // Still there at the very edge, where it separates one garment from the next (#211).
    expect(worst).toBeGreaterThan(0.5);
  });
});
