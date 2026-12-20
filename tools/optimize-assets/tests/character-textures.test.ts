import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  coverageScales,
  foldDetail,
  HAIR_CARD_CLUMPS,
  HAIR_CARD_COVERAGE,
  hairCardCoverage,
  hairCardDetail,
  hairDetail,
  packScan,
  rng,
  skinDetail,
  tileBlur,
} from '../src/character-textures';
import type { DecodedImage } from '../src/optimize';
import { classify, isDataTexture } from '../src/optimize';

/** Mean absolute difference between opposite edges, against the mean step inside the map. */
function seamRatio(img: DecodedImage, channel: number): number {
  const { width: w, height: h, data } = img;
  const at = (x: number, y: number) => data[(y * w + x) * 4 + channel]!;
  let seam = 0;
  let inner = 0;
  for (let y = 0; y < h; y++) {
    seam += Math.abs(at(w - 1, y) - at(0, y));
    inner += Math.abs(at(w / 2, y) - at(w / 2 - 1, y));
  }
  return seam / Math.max(1, inner);
}

describe('character detail maps', () => {
  it('rng is seeded and repeatable', () => {
    const a = rng(7);
    const b = rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('tileBlur wraps around the edges (a single bright texel spreads to the far side)', () => {
    const size = 8;
    const src = new Float32Array(size * size);
    src[0] = 1;
    const out = tileBlur(src, size, 1);
    expect(out[size - 1]).toBeGreaterThan(0);
    expect(out[(size - 1) * size]).toBeGreaterThan(0);
  });

  for (const [name, make] of [
    ['skin', skinDetail],
    ['hair', hairDetail],
    ['folds', foldDetail],
  ] as const) {
    it(`${name}: deterministic, and it tiles without a seam`, () => {
      const a = make(64);
      const b = make(64);
      expect(a.width).toBe(64);
      expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
      // Normal X and the detail channel wrap: the step across the edge is like any other step.
      expect(seamRatio(a, 0)).toBeLessThan(3);
      expect(seamRatio(a, 3)).toBeLessThan(3);
    });
  }

  it('packScan carries the normal and roughness and high-passes the albedo around 0.5', () => {
    const size = 32;
    const solid = (v: number): DecodedImage => ({
      width: size,
      height: size,
      data: new Uint8Array(size * size * 4).fill(v),
    });
    const packed = packScan(solid(180), solid(128), solid(200));
    expect(packed.data[0]).toBe(128);
    expect(packed.data[2]).toBe(200);
    // A flat albedo has no weave: the detail channel is neutral.
    expect(packed.data[3]).toBe(128);
  });

  it('detail maps are optimized as linear data, other PNGs as colour', () => {
    expect(isDataTexture('core/textures/skin-detail.png')).toBe(true);
    expect(isDataTexture('core/textures/bark.png')).toBe(false);
    expect(classify('core/textures/skin-detail.png')).toEqual({
      kind: 'texture',
      outExt: '.ktx2',
    });
  });
});

describe('hair-card map', () => {
  const map = hairCardDetail();
  const alpha = (x: number, y: number) => map.data[(y * map.width + x) * 4 + 3]! / 255;

  it('draws one whole clump per column: solid at the root, clear at the tip and between columns', () => {
    const column = map.width / HAIR_CARD_CLUMPS;
    for (let c = 0; c < HAIR_CARD_CLUMPS; c++) {
      const mid = Math.floor(c * column + column / 2);
      expect(alpha(mid, 8)).toBeGreaterThan(0.85);
      expect(alpha(mid, map.height - 1)).toBeLessThan(0.05);
      expect(alpha(c * column, 8)).toBeLessThan(0.05);
    }
    expect(hairCardDetail().data).toEqual(map.data);
  });

  it('keeps alpha-tested coverage across mip levels (scales from level 0 upward)', () => {
    // Thin strands one texel apart: averaging halves their alpha, so a test at 0.5 would drop
    // them all at the first level without the scale.
    const size = 16;
    const a = new Float32Array(size * size);
    for (let i = 0; i < a.length; i++) a[i] = i % 2 === 0 ? 1 : 0;
    const scales = coverageScales(a, size);
    expect(scales).toHaveLength(5);
    expect(scales[0]).toBe(1);
    expect(scales[1]!).toBeGreaterThanOrEqual(1);
    expect(0.5 * scales[1]!).toBeGreaterThanOrEqual(0.5);
  });

  it('ships the coverage scales the client reads, matching the map', () => {
    const shipped = JSON.parse(readFileSync(HAIR_CARD_COVERAGE, 'utf8'));
    expect(shipped).toEqual(hairCardCoverage(map));
  });
});
