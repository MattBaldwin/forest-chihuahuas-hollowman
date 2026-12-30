import { type BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PlaceholderShape } from '@fch/content';
import { buildPlaceholderGeometry } from '../src/scenes/flora/prop-geometry';

const build = (s: unknown) => buildPlaceholderGeometry([PlaceholderShape.parse(s)]);
const points = (g: BufferGeometry) =>
  Array.from({ length: g.attributes.position!.count }, (_, i) =>
    new Vector3().fromBufferAttribute(g.attributes.position!, i),
  );
const drape = {
  shape: 'DRAPE',
  size: [1.4, 1.8, 0.3],
  at: [0, 1, 0],
  color: '#ffffff',
  ties: [
    [-0.6, 0.8, 0],
    [0.6, 0.4, 0],
  ],
};
const loft = {
  shape: 'LOFT',
  size: [0.5, 2, 0.5],
  at: [0, 1, 0],
  color: '#ffffff',
  rings: [
    { at: [0, 1, 0], r: [0.05, 0.05] },
    { at: [0, -1, 0], r: [0.2, 0.2] },
  ],
};

describe('cloth and trunks of placeholder models (#450)', () => {
  it('hangs a drape from its ties and never lets it into the ground', () => {
    const all = points(build(drape));
    for (const [x, y] of [
      [-0.6, 1.8],
      [0.6, 1.4],
    ] as const)
      expect(Math.min(...all.map((p) => p.distanceTo(new Vector3(x, y, 0))))).toBeLessThan(0.06);
    expect(Math.max(...all.map((p) => p.y))).toBeLessThan(1.81);
    expect(Math.min(...all.map((p) => p.y))).toBeGreaterThan(0.05);
  });

  it('draws a loft as one skin that faces outwards and tapers', () => {
    const g = build(loft);
    const all = points(g);
    const out = all.filter((p, i) => {
      const n = new Vector3().fromBufferAttribute(g.attributes.normal!, i);
      return n.x * p.x + n.z * p.z > 0;
    });
    expect(out.length / all.length).toBeGreaterThan(0.98);
    const wide = (y: number) =>
      Math.max(...all.filter((p) => Math.abs(p.y - y) < 0.15).map((p) => Math.hypot(p.x, p.z)));
    expect(wide(0.1)).toBeGreaterThan(2 * wide(1.9));
  });

  it('is dark inside an open end', () => {
    const tone = (open: boolean) => {
      const c = build({ ...loft, open }).attributes.color!;
      return Math.min(...Array.from({ length: c.count }, (_, i) => c.getX(i)));
    };
    expect(tone(false)).toBeGreaterThan(0.5);
    expect(tone(true)).toBeLessThan(0.15);
  });

  it('stains a shape from the ground up to a ragged edge', () => {
    const g = build({ ...loft, stain: { color: '#000000', height: 1, ragged: 0.3 } });
    const c = g.attributes.color!;
    const dark = points(g).map((p, i) => ({ y: p.y, dark: c.getX(i) < 0.3 }));
    expect(dark.filter((v) => v.y < 0.55).every((v) => v.dark)).toBe(true);
    expect(dark.filter((v) => v.y > 1.45).some((v) => v.dark)).toBe(false);
    const edge = dark.filter((v) => v.y > 0.75 && v.y < 1.25);
    expect(edge.some((v) => v.dark) && edge.some((v) => !v.dark)).toBe(true);
  });

  it('refuses a drape without ties, a loft without rings, and either outside its box', () => {
    const ok = (s: unknown) => PlaceholderShape.safeParse(s).success;
    expect(ok({ ...drape, ties: undefined })).toBe(false);
    expect(ok({ ...loft, rings: undefined })).toBe(false);
    expect(ok({ ...loft, ties: drape.ties })).toBe(false);
    expect(ok({ ...drape, size: [0.4, 1.8, 0.3] })).toBe(false);
  });
});
