import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { NEUTRAL_GRADE } from '../src/engine/look/grade';
import { sceneColorForScreen, screenOf } from '../src/engine/look/screen-color';

const hex = (c: [number, number, number]) =>
  '#' +
  c
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const lin = (h: string): [number, number, number] => {
  const c = new Color(h);
  return [c.r, c.g, c.b];
};

describe('screen colour (#251)', () => {
  it('models AgX pulling the palette blood toward rose (three AgX at exposure 1.1)', () => {
    // Worked out independently from three's shader source: #9b1616 -> #a9332b.
    const out = screenOf(lin('#9b1616'), { exposure: 1.1, grade: NEUTRAL_GRADE });
    expect(hex(out)).toBe('#a9332b');
  });

  it('finds the scene colour the game look shows as the palette blood, as near as AgX allows', () => {
    const chain = DEFAULT_LOOK.post;
    const scene = sceneColorForScreen('#9b1616', chain);
    const [r, g, b] = screenOf([scene.r, scene.g, scene.b], chain).map((v) => v * 255);
    // The red lands on the palette's; AgX's gamut compression keeps a little green and blue in
    // even a pure red (about #9b2921 at best): a deep red, nowhere near the rose it was.
    expect(Math.abs(r! - 0x9b)).toBeLessThanOrEqual(3);
    expect(g!).toBeLessThanOrEqual(0x2c);
    expect(b!).toBeLessThanOrEqual(0x24);
    // Without the correction the same input shows much lighter and pinker.
    const [r0, g0] = screenOf(
      [new Color('#9b1616').r, new Color('#9b1616').g, new Color('#9b1616').b],
      chain,
    ).map((v) => v * 255);
    expect(g0! - g!).toBeGreaterThan(5);
    expect(r0!).toBeGreaterThan(r!);
  });
});
