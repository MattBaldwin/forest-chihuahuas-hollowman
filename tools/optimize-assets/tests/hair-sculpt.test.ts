import { describe, expect, it } from 'vitest';
import {
  clipBelow,
  dropIslands,
  flowTangents,
  hairlineAt,
  lockTaper,
  lockWidth,
  scallopAt,
  smax,
  smin,
  surfaceNets,
} from '../src/hair-sculpt';
import type { Grid } from '../src/head-sculpt';
import { SCULPT_STYLES } from '../src/hair-styles';

/** A sphere's signed distance on a grid around it. */
function sphereField(r: number, cell: number): { field: Float32Array; grid: Grid } {
  const n = Math.ceil((2 * r + 0.2) / cell);
  const grid: Grid = { min: [-r - 0.1, -r - 0.1, -r - 0.1], cell, dims: [n, n, n] };
  const field = new Float32Array(n * n * n);
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const p = [i, j, k].map((x, a) => grid.min[a]! + x * cell);
        field[i + n * (j + n * k)] = Math.hypot(p[0]!, p[1]!, p[2]!) - r;
      }
    }
  }
  return { field, grid };
}

describe('sculpted hair', () => {
  it('smooth min and max round the corner and match min and max away from it', () => {
    expect(smin(0, 1, 0.1)).toBe(0);
    expect(smax(0, 1, 0.1)).toBe(1);
    // At the corner: below the plain minimum (rounded, not a crease).
    expect(smin(0.5, 0.5, 0.2)).toBeLessThan(0.5);
    expect(smax(0.5, 0.5, 0.2)).toBeGreaterThan(0.5);
    // Continuous across the corner.
    expect(Math.abs(smin(0.5, 0.5001, 0.2) - smin(0.5, 0.5, 0.2))).toBeLessThan(1e-3);
  });

  it('meshes a field into a closed surface on its zero level, wound outward', () => {
    const { field, grid } = sphereField(0.5, 0.05);
    const nets = surfaceNets(field, grid);
    const P = nets.positions;
    expect(nets.indices.length / 3).toBeGreaterThan(500);
    for (let v = 0; v < P.length / 3; v++) {
      expect(Math.abs(Math.hypot(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!) - 0.5)).toBeLessThan(
        0.05,
      );
    }
    // Closed: every edge shared by exactly two triangles.
    const edges = new Map<string, number>();
    const I = nets.indices;
    for (let t = 0; t < I.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = I[t + e]!;
        const b = I[t + ((e + 1) % 3)]!;
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((c) => c === 2)).toBe(true);
    // Wound outward: each triangle's normal points away from the centre.
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t]!, I[t + 1]!, I[t + 2]!].map((v) => [
        P[v * 3]!,
        P[v * 3 + 1]!,
        P[v * 3 + 2]!,
      ]) as [number[], number[], number[]];
      const e1 = [0, 1, 2].map((x) => b[x]! - a[x]!);
      const e2 = [0, 1, 2].map((x) => c[x]! - a[x]!);
      const n = [
        e1[1]! * e2[2]! - e1[2]! * e2[1]!,
        e1[2]! * e2[0]! - e1[0]! * e2[2]!,
        e1[0]! * e2[1]! - e1[1]! * e2[0]!,
      ];
      expect(n[0]! * a[0]! + n[1]! * a[1]! + n[2]! * a[2]!).toBeGreaterThan(0);
    }
  });

  it('hairlines interpolate smoothly between their keys, the same on both sides', () => {
    const keys = SCULPT_STYLES.SHORT.hairline;
    for (const [az, y] of keys) expect(hairlineAt(keys, az)).toBeCloseTo(y, 6);
    expect(hairlineAt(keys, -40)).toBe(hairlineAt(keys, 40));
    // No jumps: neighbouring azimuths stay close (a cut line would jump).
    for (let az = 0; az < 180; az += 0.5) {
      expect(Math.abs(hairlineAt(keys, az + 0.5) - hairlineAt(keys, az))).toBeLessThan(0.02);
    }
  });

  it('locks taper to a rounded tip: full early, thin but not zero near the end', () => {
    expect(lockTaper(0.2)).toBeGreaterThan(0.85);
    expect(lockTaper(0.95)).toBeLessThan(0.3);
    expect(lockTaper(1)).toBe(0);
    // Monotone after the widest point.
    for (let t = 0.25; t < 0.9; t += 0.05) expect(lockTaper(t + 0.05)).toBeLessThan(lockTaper(t));
  });

  it('fringe locks stay broad and close in a round lobe, never a point', () => {
    for (let t = 0; t <= 1.0001; t += 0.05) expect(lockWidth(Math.min(1, t))).toBeGreaterThan(0.45);
    expect(lockWidth(0.5)).toBeGreaterThan(0.9);
    // Rounding off toward the tip, without a kink: small steps everywhere.
    for (let t = 0; t < 0.99; t += 0.01) {
      expect(Math.abs(lockWidth(t + 0.01) - lockWidth(t))).toBeLessThan(0.08);
    }
  });

  it('scallops a hairline into smooth, rounded lobes within its span only', () => {
    const spec = { from: -30, to: 30, count: 4, depth: 0.03, seed: 1 };
    expect(scallopAt(undefined, 0)).toBe(0);
    expect(scallopAt(spec, 70)).toBe(0);
    expect(scallopAt(spec, -70)).toBe(0);
    let lo = Infinity;
    let hi = 0;
    for (let az = -30; az <= 30; az += 0.25) {
      const d = scallopAt(spec, az);
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
      // No cusps: the drop changes smoothly.
      expect(Math.abs(scallopAt(spec, az + 0.25) - d)).toBeLessThan(0.002);
    }
    // Lobes and the notches between them, but the notches never cut back to the bare line.
    expect(hi).toBeGreaterThan(0.025);
    expect(lo).toBeGreaterThan(0);
    expect(hi - lo).toBeGreaterThan(0.005);
  });

  it('drops small islands and keeps the main piece', () => {
    // Two triangles sharing an edge (the piece), and one lone triangle (a speck).
    const piece = [0, 1, 2, 2, 1, 3];
    const speck = [10, 11, 12];
    expect(dropIslands([...piece, ...speck], 0.5)).toEqual(piece);
    expect(dropIslands([...piece, ...speck], 0.1)).toEqual([...piece, ...speck]);
  });

  it('gives each vertex the direction in which the flow coordinate grows, along its surface', () => {
    // A flat quad in z = 0 whose v runs along y.
    const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]);
    const normals = Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const uvs = Float32Array.from([0, 0, 1, 0, 0, 2, 1, 2]);
    const indices = Uint32Array.from([0, 1, 2, 2, 1, 3]);
    const t = flowTangents(positions, normals, uvs, indices);
    for (let v = 0; v < 4; v++) {
      expect(t[v * 4]).toBeCloseTo(0, 6);
      expect(t[v * 4 + 1]).toBeCloseTo(1, 6);
      expect(t[v * 4 + 2]).toBeCloseTo(0, 6);
      expect(t[v * 4 + 3]).toBe(1);
    }
  });

  it('clips a mesh along a smooth level: crossing triangles split exactly on it, winding kept', () => {
    const { field, grid } = sphereField(0.5, 0.05);
    const nets = surfaceNets(field, grid);
    const clipped = clipBelow(nets.positions, nets.indices, (p) => p[1] - 0.1);
    const P = clipped.positions;
    const I = clipped.indices;
    expect(I.length).toBeGreaterThan(0);
    expect(I.length).toBeLessThan(nets.indices.length);
    // Nothing below the level; the open border lies on it.
    const edges = new Map<string, number>();
    for (let t = 0; t < I.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = I[t + e]!;
        const b = I[t + ((e + 1) % 3)]!;
        expect(P[a * 3 + 1]!).toBeGreaterThanOrEqual(0.1 - 1e-6);
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    const border = [...edges].filter(([, c]) => c === 1).map(([k]) => k.split(',').map(Number));
    expect(border.length).toBeGreaterThan(20);
    for (const [a, b] of border) {
      expect(P[a! * 3 + 1]!).toBeCloseTo(0.1, 6);
      expect(P[b! * 3 + 1]!).toBeCloseTo(0.1, 6);
    }
    // Still wound outward.
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t]!, I[t + 1]!, I[t + 2]!].map((v) => [
        P[v * 3]!,
        P[v * 3 + 1]!,
        P[v * 3 + 2]!,
      ]) as [number[], number[], number[]];
      const e1 = [0, 1, 2].map((x) => b[x]! - a[x]!);
      const e2 = [0, 1, 2].map((x) => c[x]! - a[x]!);
      const n = [
        e1[1]! * e2[2]! - e1[2]! * e2[1]!,
        e1[2]! * e2[0]! - e1[0]! * e2[2]!,
        e1[0]! * e2[1]! - e1[1]! * e2[0]!,
      ];
      const area = Math.hypot(n[0]!, n[1]!, n[2]!);
      if (area > 1e-9) expect(n[0]! * a[0]! + n[1]! * a[1]! + n[2]! * a[2]!).toBeGreaterThan(0);
    }
  });
});
