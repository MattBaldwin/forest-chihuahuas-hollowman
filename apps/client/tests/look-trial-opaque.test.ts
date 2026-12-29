import { type Material, ShaderChunk, ShaderLib, Texture } from 'three';
import { expect, it } from 'vitest';
import { opaqueGrass } from '../src/scenes/look-trial/flag';
import { trialMaterial } from '../src/scenes/look-trial/material';
import { clover, fern, grass, isSolid, rosette, shrub } from '../src/scenes/look-trial/plants';

/** What the game's renderer never turns on. */
const UNUSED = /NUM_CLIPPING_PLANES|USE_LOGARITHMIC_DEPTH_BUFFER/;

/** The fragment shader as three hands it on: its chunks filled in, what is switched off left out. */
function compiled(m: Material, defines: readonly string[]): string {
  const { vertexShader, fragmentShader } = ShaderLib.lambert;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  m.onBeforeCompile(shader as never, null as never);
  const fill = (text: string): string =>
    text.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name: string) =>
      fill(ShaderChunk[name as keyof typeof ShaderChunk]),
    );
  const on: boolean[] = [];
  return fill(shader.fragmentShader)
    .split('\n')
    .filter((line) => {
      const [, word, rest = ''] = /^\s*#\s*(\w+)\s*(.*)/.exec(line) ?? [];
      if (word === 'ifdef') on.push(defines.includes(rest.trim()));
      else if (word === 'ifndef') on.push(!defines.includes(rest.trim()));
      else if (word === 'if') on.push(!UNUSED.test(rest));
      else if (word === 'else') on.push(!on.pop());
      else if (word === 'endif') on.pop();
      else return on.every(Boolean);
      return false;
    })
    .join('\n');
}

it('is only asked for with ?grass=opaque', () => {
  expect([opaqueGrass('?look=trial&grass=opaque'), opaqueGrass('?look=trial')]).toEqual([
    true,
    false,
  ]);
});

it('throws no pixel of solid grass away, so a phone may skip what is hidden', () => {
  const leaves = new Texture();
  const plain = trialMaterial({ leaves, through: 0.7, wind: true });
  const solid = trialMaterial({ leaves, through: 0.7, wind: true, solid: true });
  // The check itself sees a discard where there is one.
  expect(compiled(plain, ['USE_ALPHATEST', 'ALPHA_TO_COVERAGE'])).toMatch(/\bdiscard\b/);
  for (const defines of [[], ['ALPHA_TO_COVERAGE']])
    expect(compiled(solid, defines)).not.toMatch(/\bdiscard\b|gl_FragDepth/);
  expect([solid.alphaTest, solid.alphaToCoverage, solid.transparent]).toEqual([0, false, false]);
  expect(solid.customProgramCacheKey()).not.toBe(plain.customProgramCacheKey());
});

it('takes for solid only what has no holes and never turns to the camera', () => {
  const colors = { root: '#294a30', tip: '#8fab48' };
  const blades = grass('g', {
    blades: 6,
    height: 0.4,
    width: 0.03,
    radius: 0.2,
    segments: 2,
    ...colors,
  });
  const green = { dark: '#223344', mid: '#446655', light: '#88aa66' };
  expect(isSolid(blades)).toBe(true);
  expect(isSolid(clover('c'))).toBe(true);
  expect(isSolid(rosette('h', 0.5, green, 9))).toBe(true);
  expect(isSolid(fern('f', 0.95, green, 0))).toBe(true);
  expect(isSolid(fern('f', 0.95, green, 1))).toBe(true);
  // The farthest fern is a picture of a frond, a bush is cards.
  expect(isSolid(fern('f', 0.95, green, 2))).toBe(false);
  expect(isSolid(shrub('b', 0.95, green, 'broad', 0))).toBe(false);
});
