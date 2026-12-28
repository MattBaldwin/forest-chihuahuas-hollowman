import type { BufferGeometry } from 'three';
import { expect, it } from 'vitest';
import { BOUGH_STEPS } from '../src/scenes/look-trial/builder';
import { broadleaf, conifer, type TreeDetail } from '../src/scenes/look-trial/plants';
import { LEAF_CELL } from '../src/scenes/look-trial/textures';

/** Side of a square of the outline (m): what a phone shows as two pixels at 20 m. */
const STEP = 0.1;
const SIZE = 260;

/** What a crown covers of the sky seen from the side, from `turn`, 16 m off at eye level. */
function outline(leaves: BufferGeometry, turn: number): Uint8Array {
  const seen = new Uint8Array(SIZE * SIZE);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const { position, normal, uv, aCard } = leaves.attributes as Record<
    string,
    { array: ArrayLike<number> }
  >;
  const at = (i: number) => {
    const [x, y, z] = [0, 1, 2].map((k) => position!.array[i * 3 + k]!) as [number, number, number];
    const [nx, ny, nz] = [0, 1, 2].map((k) => normal!.array[i * 3 + k]!) as [
      number,
      number,
      number,
    ];
    const [cx, cy] = [aCard!.array[i * 2]!, aCard!.array[i * 2 + 1]!];
    let [h, v] = [x * c + z * s, y];
    if (cy > 50) {
      // A spray, along its length and across it.
      const wide = cy - 100;
      const [ah, av] = [nx * c + nz * s, ny];
      const l = Math.hypot(ah, av) || 1;
      h += ah * cx - (av / l) * wide;
      v += av * cx + (ah / l) * wide;
    } else if (cy > -40) [h, v] = [h + cx, v + cy];
    return { h, v, u: uv!.array[i * 2]!, w: uv!.array[i * 2 + 1]!, spray: cy > 50, card: cx || cy };
  };
  const index = leaves.index!.array;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, d] = [at(index[i]!), at(index[i + 1]!), at(index[i + 2]!)];
    const area = (b.h - a.h) * (d.v - a.v) - (b.v - a.v) * (d.h - a.h);
    if (Math.abs(area) < 1e-9) continue;
    const span = (k: 'h' | 'v') =>
      [Math.min(a[k], b[k], d[k]), Math.max(a[k], b[k], d[k])] as const;
    const [h0, h1] = span('h');
    const [v0, v1] = span('v');
    for (let q = Math.ceil(v0 / STEP); q * STEP <= v1; q++)
      for (let p = Math.ceil(h0 / STEP); p * STEP <= h1; p++) {
        const [h, v] = [p * STEP, q * STEP];
        const wb = ((h - a.h) * (d.v - a.v) - (v - a.v) * (d.h - a.h)) / area;
        const wd = ((b.h - a.h) * (v - a.v) - (b.v - a.v) * (h - a.h)) / area;
        if (wb < 0 || wd < 0 || wb + wd > 1) continue;
        if (a.card && !a.spray) {
          // A cluster of leaves is round, whatever the corners of its card.
          const u = a.u + wb * (b.u - a.u) + wd * (d.u - a.u);
          const w = a.w + wb * (b.w - a.w) + wd * (d.w - a.w);
          const cell = Object.values(LEAF_CELL).find(
            ([x, y]) => u >= x && u < x + 0.5 && w >= y && w < y + 0.5,
          );
          if (!cell || Math.hypot(u - cell[0] - 0.25, w - cell[1] - 0.25) > 0.21) continue;
        }
        const [i, j] = [p + SIZE / 2, q + 5];
        if (i >= 0 && i < SIZE && j >= 0 && j < SIZE) seen[j * SIZE + i] = 1;
      }
  }
  return seen;
}

/** How much of the crown `b` covers that `a` does not, and the other way round, as shares of `a`. */
function apart(a: BufferGeometry, b: BufferGeometry): [grows: number, shrinks: number] {
  let [all, grows, shrinks] = [0, 0, 0];
  for (const turn of [0.3, 1.6, 2.9, 4.4]) {
    const [p, q] = [outline(a, turn), outline(b, turn)];
    p.forEach((v, i) => {
      all += v;
      if (q[i]! > v) grows++;
      if (q[i]! < v) shrinks++;
    });
  }
  return [grows / all, shrinks / all];
}
/** Side of the squares round one of the outline that count as next to it. */
const NEXT = 3;
/** Crown (m2) that `b` has further than a leaf or two from anything `a` has: a mass out of nowhere. */
function sprouts(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  b.forEach((v, i) => {
    if (!v || a[i]) return;
    for (let y = -NEXT; y <= NEXT; y++)
      for (let x = -NEXT; x <= NEXT; x++)
        if (x * x + y * y <= NEXT * NEXT && a[i + y * SIZE + x]) return;
    n++;
  });
  return n * STEP * STEP;
}
const LEAF = { dark: '#1d3a1c', mid: '#2f5a26', light: '#6b9a3a' };
const oak = (detail: TreeDetail, i = 1) =>
  broadleaf(
    {
      seed: `oak${i}`,
      height: 11.5 + i * 1.4,
      girth: 0.47,
      clear: 4.2 + i * 0.4,
      spread: 4.4,
      puffs: 11,
      bark: ['#4b3a34', '#8a6a52', '#a98a68'],
      colors: LEAF,
      cardSize: 1.2,
      flare: 1.1,
    },
    detail,
  );
const birch = (detail: TreeDetail) =>
  broadleaf(
    {
      seed: 'birch1',
      height: 11.5,
      girth: 0.17,
      clear: 4.4,
      spread: 2.5,
      puffs: 9,
      lean: -0.7,
      bark: ['#4d5138', '#aaa594', '#9d9988'],
      colors: LEAF,
      cell: 'small',
      cardSize: 1.15,
      flare: 0.45,
    },
    detail,
  );
const pine = (detail: TreeDetail) =>
  conifer(
    {
      seed: 'pine0',
      height: 15.5,
      girth: 0.36,
      clear: 1.7,
      spread: 3.3,
      tiers: 24,
      bark: ['#4c3d38', '#86654f'],
      colors: LEAF,
    },
    detail,
  );

it.each([
  ['oak', oak],
  ['birch', birch],
  ['pine', pine],
] as const)('a %s keeps its outline when its model changes', (_, make) => {
  const [near, mid, far, last] = ([0, 1, 2, 3] as const).map((d) => make(d).leaves) as [
    BufferGeometry,
    BufferGeometry,
    BufferGeometry,
    BufferGeometry,
  ];
  for (const [a, b] of [
    [near, mid],
    [mid, far],
    [far, last],
  ] as const) {
    const [grows, shrinks] = apart(a, b);
    // The last one takes over twice as far off as the one before, where a leaf is a pixel or two.
    const most = b === last ? 0.08 : 0.07;
    expect(grows).toBeLessThan(most);
    expect(shrinks).toBeLessThan(most);
    expect(Math.abs(grows - shrinks)).toBeLessThan(0.05);
  }
});

it('wears a branch down to a thread, and never the trunk', () => {
  const spec = {
    height: 11,
    girth: 0.3,
    clear: 2,
    spread: 2.4,
    bark: ['#5a4030', '#6d4c38'] as const,
    colors: { dark: '#123', mid: '#234', light: '#345', tip: '#456' },
  };
  // The third model is never drawn as near as this happens.
  const models = [0, 1].flatMap((d) => [
    conifer({ ...spec, seed: 'thin', tiers: 14, gaps: 0.6 }, d as TreeDetail),
    broadleaf(
      { ...spec, seed: 'thin', puffs: 9, bark: ['#543', '#654', '#765'] as const },
      d as TreeDetail,
    ),
  ]);
  for (const { wood } of models) {
    const { position, normal, aWind } = wood.attributes as Record<
      string,
      { array: ArrayLike<number>; count: number }
    >;
    const rings = new Map<string, number>();
    for (let i = 0; i < position!.count; i++) {
      const thick = aWind!.array[i]!;
      if (!thick) continue;
      // What a ring shrinks to: its points must meet, whichever side of it they were on.
      const [x, y, z] = [0, 1, 2].map(
        (k) => position!.array[i * 3 + k]! - normal!.array[i * 3 + k]! * thick,
      );
      const near = [...rings.keys()].some((key) => {
        const [a, b, c] = key.split(',').map(Number);
        return Math.hypot(a! - x!, b! - y!, c! - z!) < Math.max(0.006, thick * 0.5);
      });
      if (!near) rings.set(`${x},${y},${z}`, thick);
    }
    const branches = [...(aWind!.array as Float32Array)].filter((v) => v > 0).length;
    if (branches) expect(rings.size).toBeLessThan(branches / 2.5);
    // The trunk's foot is whole.
    for (let i = 0; i < position!.count; i++)
      if (position!.array[i * 3 + 1]! < 0.5) expect(aWind!.array[i]).toBe(0);
  }
});

it.each([0, 1, 2])('no mass comes out of nowhere at the rim of oak %i', (i) => {
  const models = ([0, 1, 2] as const).map((d) => oak(d, i).leaves);
  for (let turn = 0; turn < Math.PI; turn += Math.PI / 4) {
    const [near, mid, far] = models.map((m) => outline(m, turn)) as [
      Uint8Array,
      Uint8Array,
      Uint8Array,
    ];
    for (const [a, b] of [
      [mid, near],
      [far, mid],
    ] as const)
      expect(sprouts(a, b)).toBeLessThan(0.7);
  }
});

it('has one number for all of a bough, wood and needles, that says where it is', () => {
  const { wood, leaves } = pine(0);
  const array = (g: BufferGeometry, name: string) => g.getAttribute(name).array;
  const carried = new Map<number, number>();
  const wind = array(leaves, 'aWind');
  const foot = array(leaves, 'position');
  for (let i = 0; i < wind.length; i++) {
    const code = Math.floor(wind[i]!);
    expect(code).toBeGreaterThan(0);
    // What is left is how far it sways: never a whole one.
    expect(wind[i]! - code).toBeGreaterThan(0.05);
    // The bough's height, to the step it is written in, and no needles far from it.
    const high = ((code - 1) % 64) * BOUGH_STEPS.high;
    if (high < 15) expect(Math.abs(foot[i * 3 + 1]! - high)).toBeLessThan(2.2);
    carried.set(code, (carried.get(code) ?? 0) + 1);
  }
  const boughs = new Set([...array(wood, 'aCard')].filter((v, i) => i % 2 === 1 && v > 0));
  expect(boughs.size).toBeGreaterThan(60);
  const bearing = [...boughs].filter((code) => carried.has(code));
  expect(bearing.length).toBe(boughs.size);
});
