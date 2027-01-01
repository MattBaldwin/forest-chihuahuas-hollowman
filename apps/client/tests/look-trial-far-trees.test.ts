import { type BufferGeometry, BoxGeometry, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { farTrees } from '../src/scenes/look-trial/flag';
import {
  broadleaf,
  conifer,
  type ConiferSpec,
  type TreeDetail,
} from '../src/scenes/look-trial/plants';
import { Scatter, triangles } from '../src/scenes/look-trial/scatter';

const oak = (detail: TreeDetail) =>
  broadleaf(
    {
      seed: 'far-oak',
      height: 12,
      girth: 0.45,
      clear: 4.2,
      spread: 4.4,
      puffs: 11,
      bark: ['#4b3a34', '#8a6a52', '#a98a68'],
      colors: { dark: '#123', mid: '#364', light: '#8a5' },
    },
    detail,
  );
const pine = (detail: TreeDetail, shape: Partial<ConiferSpec> = {}) =>
  conifer(
    {
      seed: 'far-pine',
      height: 15.5,
      girth: 0.36,
      clear: 1.7,
      spread: 3.3,
      tiers: 24,
      bark: ['#4c3d38', '#86654f'],
      colors: { dark: '#123', mid: '#364', light: '#8a5' },
      ...shape,
    },
    detail,
  );
/** How wide its leaves reach at each eighth of its height: cards turn, so by their half width. */
function outline(g: BufferGeometry): number[] {
  const [at, card] = [g.getAttribute('position'), g.getAttribute('aCard')];
  const out = new Array<number>(8).fill(0);
  for (let i = 0; i < at.count; i++) {
    const [w, h] = [card.getX(i), card.getY(i)];
    const spray = h > 50;
    if (h === -50) continue;
    const y = at.getY(i) + (spray ? 0 : h);
    const r = Math.hypot(at.getX(i), at.getZ(i)) + (spray ? 0.8 * w : Math.abs(w));
    const k = Math.min(7, Math.max(0, Math.floor(y / 2)));
    out[k] = Math.max(out[k]!, r);
  }
  return out;
}

it('is only asked for with ?trees=far', () => {
  expect([farTrees('?trees=far'), farTrees('?look=trial')]).toEqual([true, false]);
});

it.each([
  ['an oak', oak, 0.6],
  ['a pine', pine, 0.8],
])('makes %s simpler and leaves its outline alone', (_, tree, share) => {
  const [was, now] = [tree(2), tree(3)];
  const all = (t: typeof was) => triangles(t.wood) + triangles(t.leaves);
  expect(all(now)).toBeLessThan(share * all(was));
  const [a, b] = [outline(was.leaves), outline(now.leaves)];
  a.forEach((r, i) => {
    if (r > 1) expect(Math.abs(b[i]! - r)).toBeLessThan(0.3 * r);
  });
});

it('takes over at 40 m on every preset, however little room there is, and is not counted as saved', () => {
  const box = () => new BoxGeometry(1, 1, 1);
  const crowd = new BoxGeometry(1, 1, 1, 8, 8, 8);
  for (const detail of [0.6, 1])
    for (const limit of [Infinity, 200]) {
      const scatter = new Scatter(detail, 0, limit);
      const matrices = new Float32Array(32);
      [-38, -42].forEach((z, i) =>
        matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1], i * 16),
      );
      scatter.add({
        material: new MeshBasicMaterial(),
        levels: [
          { geometry: crowd, until: 13 },
          { geometry: box(), until: 40, firm: true },
          { geometry: box(), until: 400, counts: crowd },
        ],
        matrices,
        colors: new Float32Array(6),
        cell: 1,
        reach: 1,
      });
      const camera = new PerspectiveCamera(60, 1, 0.1, 500);
      camera.updateMatrixWorld();
      scatter.update(camera, 1);
      expect(scatter.root.children.map((m) => (m as unknown as { count: number }).count)).toEqual([
        0, 1, 1,
      ]);
      // As the limiter sees it the far one still costs as much as a near one.
      if (limit === 200) expect(scatter.near).toBeLessThan(1);
    }
});

it.each([
  ['an oak', oak],
  ['a pine', pine],
  [
    'a low pine',
    (detail: TreeDetail) => pine(detail, { height: 3.1, clear: 0.25, spread: 1.05, tiers: 11 }),
  ],
  ['a gappy pine', (detail: TreeDetail) => pine(detail, { height: 20, clear: 3.2, gaps: 0.5 })],
])('makes %s of whole numbers at every distance', (_, tree) => {
  for (const detail of [0, 1, 2, 3] as const) {
    const { wood, leaves } = tree(detail);
    for (const g of [wood, leaves]) {
      for (const [name, a] of Object.entries(g.attributes)) {
        expect(a.count, name).toBeGreaterThan(0);
        expect([...a.array].every(Number.isFinite), `${name} at ${detail}`).toBe(true);
      }
      g.computeBoundingSphere();
      expect(g.boundingSphere!.radius).toBeGreaterThan(0.5);
      expect(g.boundingSphere!.radius).toBeLessThan(40);
    }
  }
});
