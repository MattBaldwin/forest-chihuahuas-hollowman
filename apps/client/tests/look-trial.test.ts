import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readBody } from '../src/scenes/look-trial/body';
import { lookTrial } from '../src/scenes/look-trial/flag';
import { groundHeight, trailDistance } from '../src/scenes/look-trial/layout';

describe('look trial (#315)', () => {
  it('is on only with ?look=trial, and only in builds that allow it', () => {
    expect(lookTrial('?look=trial', true)).toBe(true);
    expect(lookTrial('?look=trial', false)).toBe(false);
    expect(lookTrial('?look=other', true)).toBe(false);
    expect(lookTrial('', true)).toBe(false);
  });

  it('reads a sculpted player that is whole and fully weighted to real joints', () => {
    const file = readFileSync(new URL('../src/scenes/look-trial/body.bin', import.meta.url));
    const { geometry, joints } = readBody(new Uint8Array(file).buffer);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const skin = geometry.getAttribute('skinIndex');
    const weight = geometry.getAttribute('skinWeight');
    expect(new Set(joints).size).toBe(joints.length);
    let worstWeight = 0;
    let shortest = 1;
    let highest = 0;
    for (let i = 0; i < position.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += weight.getComponent(i, k);
        expect(skin.getComponent(i, k)).toBeLessThan(joints.length);
      }
      worstWeight = Math.max(worstWeight, Math.abs(sum - 1));
      shortest = Math.min(shortest, Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)));
      highest = Math.max(highest, position.getY(i));
    }
    // A zero normal shades as NaN, which bloom turns into white specks.
    expect(shortest).toBeGreaterThan(0.9);
    expect(worstWeight).toBeLessThan(0.02);
    expect(highest).toBeGreaterThan(1.75);
    expect(highest).toBeLessThan(1.95);
    const index = geometry.getIndex()!;
    for (let i = 0; i < index.count; i++) expect(index.getX(i)).toBeLessThan(position.count);
  });

  it('keeps the camp near the ground the simulation walks, and the trail walkable', () => {
    for (let a = 0; a < 6.28; a += 0.4)
      expect(Math.abs(groundHeight(Math.cos(a) * 4, Math.sin(a) * 4))).toBeLessThan(0.4);
    expect(trailDistance(2.2, 0)).toBeLessThan(0.3);
  });
});
