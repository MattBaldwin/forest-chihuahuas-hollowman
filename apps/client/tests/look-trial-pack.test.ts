import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inBytes } from '../scripts/look-trial/pack';
import { readBody } from '../src/scenes/look-trial/body';

/**
 * A point drawn with weights that add up to 254 or 256 of 255 is scaled about the figure's origin: at
 * hand height by 4 mm, another way than the point beside it. It made teeth of every outline (#326).
 */
describe('the weights of a figure', () => {
  it('add up to the whole however they round', () => {
    // Rounded each for itself, these make 254 and 256.
    for (const w of [
      [0.3345, 0.3345, 0.331, 0],
      [0.4137, 0.4138, 0.1725, 0],
      [1, 0, 0, 0],
      [0.25, 0.25, 0.25, 0.25],
      [0.7004, 0.2, 0.0996, 0.0001],
    ]) {
      const out = inBytes(w);
      expect(out.reduce((a, b) => a + b, 0)).toBe(255);
      out.forEach((v, i) => expect(Math.abs(v - w[i]! * 255)).toBeLessThan(1.01));
    }
  });

  it.each(['body', 'hollowed-standing', 'guardian'])('do in %s.bin', (name) => {
    const bin = new Uint8Array(readFileSync(`src/scenes/look-trial/${name}.bin`));
    const weights = readBody(bin.buffer).geometry.getAttribute('skinWeight').array;
    let off = 0;
    for (let i = 0; i < weights.length; i += 4)
      off += Number(weights[i]! + weights[i + 1]! + weights[i + 2]! + weights[i + 3]! !== 255);
    expect(weights.length).toBeGreaterThan(0);
    expect(off).toBe(0);
  });
});
