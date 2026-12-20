import { describe, expect, it } from 'vitest';
import {
  applyWarps,
  cullHidden,
  FACE_TINTS,
  HM08,
  hm08Face,
  parseObj,
  type BaseHead,
} from '../src/mh-head';
import type { Vec3 } from '../src/smooth-mesh';

/** An axis-aligned box as 12 outward triangles. */
function box(lo: number, hi: number, base = 0) {
  const c = [lo, hi];
  const positions: number[] = [];
  for (let i = 0; i < 8; i++) positions.push(c[i & 1]!, c[(i >> 1) & 1]!, c[(i >> 2) & 1]!);
  const quads = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ];
  const indices = quads.flatMap(([a, b, c2, d]) => [a, b, c2, a, c2, d].map((v) => v! + base));
  return { positions, indices };
}

describe('MakeHuman base head', () => {
  it('reads vertices and the faces of each group', () => {
    const obj = parseObj(
      [
        'v 0 0 0',
        'v 1 0 0',
        'v 1 1 0',
        'v 0 1 0',
        'g body',
        'f 1/1 2/2 3/3 4/4',
        'g other',
        'f 1 2 3',
      ].join('\n'),
    );
    expect(obj.positions.length).toBe(12);
    expect(obj.groups.get('body')).toEqual([[0, 1, 2, 3]]);
    expect(obj.groups.get('other')).toEqual([[0, 1, 2]]);
  });

  it('drops triangles nobody can see (inside the head), unless told to keep them', () => {
    const outer = box(-1, 1);
    const inner = box(-0.3, 0.3, 8);
    const soup = {
      positions: Float32Array.from([...outer.positions, ...inner.positions]),
      indices: Uint32Array.from([...outer.indices, ...inner.indices]),
    };
    const kept = cullHidden(soup, [], 0.05);
    // The outer box stays whole; the inner one is hidden.
    expect(kept.length / 3).toBe(12);
    expect(Math.max(...kept)).toBeLessThan(8);
    const keepInner = cullHidden(soup, [], 0.05, (c) => Math.abs(c[0]) < 0.5);
    expect(keepInner.length / 3).toBe(24);
  });

  it('warps softly: scaled about the centre inside the radius, untouched outside', () => {
    const warp = { center: [0, 0, 0] as Vec3, radius: 1, scale: 1.2 };
    expect(applyWarps([0, 0, 0], [warp])).toEqual([0, 0, 0]);
    expect(applyWarps([2, 0, 0], [warp])).toEqual([2, 0, 0]);
    const near = applyWarps([0.1, 0, 0], [warp]);
    expect(near[0]).toBeGreaterThan(0.1);
    expect(near[0]).toBeLessThan(0.12 + 1e-9);
    const moved = applyWarps([0, 0, 0], [{ ...warp, move: [0, 0.05, 0] }]);
    expect(moved[1]).toBeCloseTo(0.05, 9);
  });

  it('paints lips redder, keeps the face out of the fit, and differs by body frame', () => {
    const head: BaseHead = {
      positions: new Float32Array(),
      indices: new Uint32Array(),
      eyes: [
        { center: [-0.3078, 7.284, 1.245], r: 0.15 },
        { center: [0.3078, 7.284, 1.245], r: 0.15 },
      ],
    };
    const face = hm08Face(head, 'masculine');
    const [mx, my] = HM08.mouth.center;
    const lip = face.tint([mx, my + 0.05, 1.55]);
    const forehead = face.tint([0, 7.8, 1.4]);
    expect(forehead).toEqual([1, 1, 1]);
    // Redder: green and blue go down more than red.
    expect(lip[0]).toBeGreaterThan(lip[1]);
    expect(lip[1]).toBeCloseTo(FACE_TINTS.lips[1], 1);
    // The upper lid darkens (lash line); the lower one only a little.
    const upper = face.tint([0.3078, 7.284 + 0.155, 1.3]);
    expect(upper[0]).toBeLessThan(0.8);
    // The nose keeps its own shape; the back of the skull fits the source head.
    expect(face.fitWeight([0, 6.95, 1.6])).toBe(0);
    expect(face.fitWeight([0, 7.6, -0.3])).toBe(1);
    expect(hm08Face(head, 'feminine').warps).not.toEqual(face.warps);
    // Detail that keeps its exact shape (eyelids, lips, nose, ears); the jaw and the skull are
    // free to be relaxed and tessellated into a smooth outline.
    expect(face.keepDetail([0.3078, 7.284 + 0.16, 1.3])).toBe(1);
    expect(face.keepDetail([mx, my, 1.55])).toBe(1);
    expect(face.keepDetail([0, 7.0, 1.6])).toBe(1);
    expect(face.keepDetail([0.75, 7.2, 0])).toBe(1);
    expect(face.keepDetail([0.45, 6.3, 0.9])).toBe(0);
    expect(face.keepDetail([0, 8.3, -0.2])).toBe(0);
  });
});
