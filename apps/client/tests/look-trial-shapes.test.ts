import { createRng } from '@fch/shared';
import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Builder } from '../src/scenes/look-trial/builder';
import { Footprints, footprint } from '../src/scenes/look-trial/footprints';
import { trailDistance, TRAIL_LINE } from '../src/scenes/look-trial/layout';
import { Spots } from '../src/scenes/look-trial/near';

describe('what the forest is built with, worked out the short way', () => {
  it('gives only the new part of a shape its normals, and the ones three would', () => {
    const rng = createRng('normals');
    const b = new Builder();
    const point = () => new Vector3(rng.float(-1, 1), rng.float(-1, 1), rng.float(-1, 1));
    const part = () => {
      const from = b.count;
      for (let i = 0; i < 12; i++) b.vertex(point(), new Vector3(0, 1, 0), new Color(), 0, 0);
      for (let i = 0; i < 10; i++) b.index.push(from + i, from + i + 1, from + i + 2);
      return from;
    };
    part();
    const before = [...b.normal];
    const from = part();
    b.smoothNormals(from);
    expect(b.normal.slice(0, from * 3)).toEqual(before);
    const g = b.geometry();
    g.computeVertexNormals();
    expect(b.normal.slice(from * 3)).toEqual([...g.attributes.normal!.array].slice(from * 3));
  });

  it('finds the way to a shape from everywhere round it', () => {
    const g = new BufferGeometry();
    const flat = [0, 0, 0, 1.4, 0, 0, 0, 0, 0.9];
    g.setAttribute('position', new BufferAttribute(new Float32Array(flat), 3));
    const f = footprint([g]);
    const covered: [number, number][] = [];
    f.gap.forEach((v, k) => v === 0 && covered.push([k % f.nx, Math.floor(k / f.nx)]));
    expect(covered.length).toBeGreaterThan(20);
    f.gap.forEach((v, k) => {
      const [i, j] = [k % f.nx, Math.floor(k / f.nx)];
      const d = Math.min(...covered.map(([a, b]) => Math.hypot(a - i, b - j))) * 0.15;
      expect(v).toBeCloseTo(Math.min(2, d), 5);
    });
    const all = new Footprints();
    all.add(f, 5, -40, 1.1, 1.3);
    expect(all.gap(5.05, -40.05)).toBeLessThan(0.2);
    expect(all.gap(5, -30)).toBe(2);
  });

  it('knows how far the trail is, also far from it and past its ends', () => {
    const rng = createRng('trail');
    for (let i = 0; i < 2000; i++) {
      const [x, z] = [rng.float(-60, 60), rng.float(-130, 60)];
      let best = Infinity;
      for (let k = 1; k < TRAIL_LINE.length; k++) {
        const [a, b] = [TRAIL_LINE[k - 1]!, TRAIL_LINE[k]!];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
        const s = Math.min(1, Math.max(0, t));
        best = Math.min(best, Math.hypot(a.x + dx * s - x, a.z + dz * s - z));
      }
      expect(trailDistance(x, z)).toBeCloseTo(best, 9);
    }
  });

  it('finds what stands close by', () => {
    const rng = createRng('spots');
    const spot = () => ({ x: rng.float(-9, 9), z: rng.float(-9, 9), size: rng.float(0.5, 1) });
    const list = Array.from({ length: 200 }, spot);
    const spots = new Spots(1, list);
    for (let i = 0; i < 500; i++) {
      const { x, z } = spot();
      const off = (p: { x: number; z: number }) => Math.hypot(p.x - x, p.z - z);
      expect(spots.within(x, z, 0.6)).toBe(list.some((p) => off(p) < 0.6));
      expect(spots.within(x, z, 0.9, true)).toBe(list.some((p) => off(p) < 0.9 * p.size));
    }
  });
});
