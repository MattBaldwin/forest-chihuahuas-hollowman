import { describe, expect, it } from 'vitest';
import { withPlainGaps } from '../scripts/look-trial/gaps';
import { onOnePiece } from '../scripts/look-trial/pack';

const SIZE = 128;
/** One triangle in the lower left quarter, on a picture where no two neighbours are alike. */
const uv = [0.1, 0.1, 0.4, 0.1, 0.1, 0.4];
const data = new Uint8Array(SIZE * SIZE * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 73) % 251));
const out = withPlainGaps({ data, width: SIZE, height: SIZE }, uv, [0, 1, 2]);
const at = (d: Uint8Array, x: number, y: number) => [
  ...d.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4),
];

describe('the gaps in a figure’s texture (#326)', () => {
  it('leaves the part and 8 texels round it as they were painted', () => {
    const [low, high] = [0.1 * SIZE, 0.4 * SIZE];
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const inside = x >= low - 8 && y >= low - 8 && x + y <= low + high && x < high && y < high;
        if (inside) expect(at(out.data, x, y), `${x},${y}`).toEqual(at(data, x, y));
      }
  });

  it('fills the rest with plain cells, near the part in its mean colour', () => {
    const cell = (cx: number, cy: number) =>
      new Set(
        Array.from({ length: 1024 }, (_, k) =>
          at(out.data, cx * 32 + (k % 32), cy * 32 + Math.floor(k / 32)).join(),
        ),
      );
    for (const [x, y] of [
      [2, 2],
      [3, 0],
      [3, 3],
    ] as const)
      expect(cell(x, y).size).toBe(1);
    expect([...cell(3, 3)][0]).not.toBe('0,0,0,255');
  });

  it('refuses a picture its cells do not fit', () => {
    expect(() => withPlainGaps({ data, width: 100, height: 100 }, uv, [0, 1, 2])).toThrow();
  });
});

describe('a lighter copy at a seam of the texture (#326)', () => {
  // Corner 3 is corner 2 again, on the piece of the texture where 0 and 1 are; 4 is there too, but faces away.
  const it3 = {
    position: [0, 0, 0, 0.1, 0, 0, 0, 0.1, 0, 0, 0.1, 0, 0, 0.1, 0, 0.1, 0.1, 0, 0.2, 0, 0],
    uv: [0, 0, 0.1, 0, 0.9, 0.9, 0, 0.1, 0, 0.09, 0.1, 0.1, 0.2, 0],
    normal: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 1, 0, 0, 1],
  };
  it('takes the twin on its own piece, and leaves the others alone', () => {
    const sound = [0, 1, 3, 1, 5, 3, 1, 6, 5];
    expect(onOnePiece(it3, [...sound, 0, 1, 2])).toEqual([...sound, 0, 1, 3]);
  });
});
