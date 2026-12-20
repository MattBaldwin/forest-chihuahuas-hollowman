import { describe, expect, it } from 'vitest';
import {
  Envelope,
  fillFromOutside,
  flowAt,
  Guide,
  layLocks,
  LOCK_OPTIONS,
  mergeCardPieces,
  UNDER_OPTIONS,
  rng,
  underLayer,
} from '../src/hair-cards';
import type { Grid } from '../src/head-sculpt';
import type { Piece, Vec3 } from '../src/player-bodies';
import { vertexNormals } from '../src/smooth-mesh';

/** A UV sphere (poles on y), wound outward, with smooth normals. */
function sphere(r: number, segments = 32, rings = 20, upTo = rings): Piece {
  const positions: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const theta = (j / rings) * Math.PI;
    for (let i = 0; i < segments; i++) {
      const phi = (i / segments) * Math.PI * 2;
      positions.push(
        r * Math.sin(theta) * Math.sin(phi),
        r * Math.cos(theta),
        r * Math.sin(theta) * Math.cos(phi),
      );
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < upTo; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * segments + i;
      const b = j * segments + ((i + 1) % segments);
      indices.push(a, a + segments, b, b, a + segments, b + segments);
    }
  }
  const mesh = {
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    groups: new Uint16Array(indices.length / 3),
  };
  return { positions: mesh.positions, indices: mesh.indices, normals: vertexNormals(mesh) };
}

const at = (a: Float32Array, i: number): Vec3 => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];

describe('stylized hair', () => {
  it('rng is reproducible and in 0..1', () => {
    const a = rng(7);
    const b = rng(7);
    const xs = Array.from({ length: 100 }, () => a());
    expect(xs).toEqual(Array.from({ length: 100 }, () => b()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
  });

  it('a guide finds closest points and smooth normals on its surface', () => {
    const guide = new Guide(sphere(0.5));
    const hit = guide.closest([0, 0, 2]);
    expect(Math.hypot(...hit.point)).toBeCloseTo(0.5, 2);
    expect(hit.normal[2]).toBeGreaterThan(0.99);
    expect(hit.distance).toBeCloseTo(1.5, 2);
    // Seen from outside; a point inside a second, larger shell is not.
    expect(guide.exposed([0, 0, 0.5], [0, 0, 1])).toBe(true);
    const nested = new Guide({
      positions: Float32Array.from([...sphere(0.5).positions, ...sphere(0.55).positions]),
      normals: Float32Array.from([...sphere(0.5).normals, ...sphere(0.55).normals]),
      indices: Uint32Array.from([
        ...sphere(0.5).indices,
        ...Array.from(sphere(0.55).indices, (i) => i + sphere(0.5).positions.length / 3),
      ]),
    });
    expect(nested.exposed([0, 0, 0.5], [0, 0, 1])).toBe(false);
  });

  it('flow runs across the surface, away from the crown and down', () => {
    const side = flowAt([0.5, 0, 0], [1, 0, 0], LOCK_OPTIONS.gravity);
    expect(Math.abs(side[0])).toBeLessThan(1e-6);
    expect(side[1]).toBeLessThan(-0.9);
  });

  it('fills unknown cells from outside: the border is outside, enclosed pockets inside', () => {
    const grid: Grid = { min: [0, 0, 0], cell: 1, dims: [5, 5, 5] };
    const field = new Float32Array(125).fill(NaN);
    // A closed known shell around the centre cell.
    for (let k = 1; k <= 3; k++)
      for (let j = 1; j <= 3; j++) for (let i = 1; i <= 3; i++) field[i + 5 * (j + 5 * k)] = 0;
    field[2 + 5 * (2 + 5 * 2)] = NaN;
    fillFromOutside(field, grid, 3);
    expect(field[0]).toBe(3);
    expect(field[2 + 5 * (2 + 5 * 2)]).toBe(-3);
  });

  it('an envelope rounds a volume and keeps a thin lock', () => {
    const envelope = new Envelope(sphere(0.4, 24, 16), {
      cell: 0.02,
      band: 0.1,
      blur: 1.5,
      dilate: 0.02,
    });
    // Outside by about the dilation, everywhere around.
    for (const dir of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, -1],
    ] as Vec3[]) {
      const hit = envelope.closest([dir[0] * 0.5, dir[1] * 0.5, dir[2] * 0.5]);
      expect(Math.hypot(...hit.point)).toBeGreaterThan(0.4);
      expect(Math.hypot(...hit.point)).toBeLessThan(0.45);
    }
    // A thin open cap (no inside) survives the blur.
    const cap = new Envelope(sphere(0.4, 24, 16, 5), {
      cell: 0.02,
      band: 0.1,
      blur: 1.5,
      dilate: 0.02,
    });
    expect(cap.distance([0, 0.4, 0])).toBeLessThan(0);
  });

  it('lays smooth locks that hug the volume, end in points and stay off the face', () => {
    const envelope = new Envelope(sphere(0.4, 24, 16), {
      cell: 0.02,
      band: 0.1,
      blur: 1.5,
      dilate: 0.02,
    });
    const face = (p: Vec3) => p[2] > 0.25 && p[1] < 0;
    const locks = layLocks(envelope, 600, face);
    const opts = LOCK_OPTIONS;
    const R = opts.ring;
    // Within the budget, and close to it (locks that stop early leave a little over).
    expect(locks.indices.length / 3).toBeLessThanOrEqual(600);
    expect(locks.indices.length / 3).toBeGreaterThan(600 - opts.segments * R * 2 * 2);
    const rings = locks.positions.length / 3 / R;
    const centre = (r: number) =>
      [0, 1, 2].map(
        (a) =>
          Array.from({ length: R }, (_, j) => locks.positions[(r * R + j) * 3 + a]!).reduce(
            (x, y) => x + y,
          ) / R,
      ) as Vec3;
    let tips = 0;
    for (let r = 0; r < rings; r++) {
      const c = centre(r);
      // On the volume: roots sink a little into it, the rest stands just off it.
      expect(envelope.distance(c)).toBeGreaterThan(-opts.width[1]);
      expect(envelope.distance(c)).toBeLessThan(opts.width[1]);
      let radius = 0;
      for (let j = 0; j < R; j++) {
        const v = r * R + j;
        const out = [0, 1, 2].map((a) => locks.positions[v * 3 + a]! - c[a]!) as Vec3;
        radius = Math.max(radius, Math.hypot(...out));
        // Smooth normals point out of the lock.
        if (Math.hypot(...out) > 1e-3) {
          const n = at(locks.normals, v);
          expect(n[0] * out[0] + n[1] * out[1] + n[2] * out[2]).toBeGreaterThan(0);
        }
        // Opaque: no edge cut on locks.
        expect(locks.uv1[v * 2]).toBe(0);
      }
      if (radius < 1e-3) tips++;
    }
    // Every lock ends in a point (one degenerate ring per lock).
    expect(tips).toBeGreaterThan(5);
    // Reproducible.
    expect(layLocks(envelope, 600, face).positions).toEqual(locks.positions);
  });

  it('merges hair pieces into one, offsetting indices', () => {
    const piece = (n: number) => ({
      positions: new Float32Array(n * 3),
      normals: new Float32Array(n * 3),
      uvs: new Float32Array(n * 2),
      uv1: new Float32Array(n * 2),
      colors: new Float32Array(n * 3),
      indices: Uint32Array.from([0, 1, 2]),
    });
    const merged = mergeCardPieces([piece(3), piece(4)]);
    expect(merged.positions.length).toBe(21);
    expect(Array.from(merged.indices)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('cuts the under-layer back at every open edge: hairlines and free ends', () => {
    // A cap (top rings of a sphere): its open edge is a hairline where `onScalp` says, a free
    // end elsewhere; both get the edge cut.
    const cap = sphere(0.5, 24, 16, 6);
    const uvs = new Float32Array((cap.positions.length / 3) * 2);
    const front = underLayer(cap, uvs, (p) => p[2] > 0);
    let frontEdge = 0;
    let backEdge = 0;
    const edgeRing = 6 * 24;
    for (let i = 0; i < 24; i++) {
      const v = edgeRing + i;
      if (cap.positions[v * 3 + 2]! > 0.1) frontEdge = Math.max(frontEdge, front.uv1[v * 2]!);
      if (cap.positions[v * 3 + 2]! < -0.1) backEdge = Math.max(backEdge, front.uv1[v * 2]!);
    }
    expect(frontEdge).toBe(1);
    expect(backEdge).toBe(1);
    // Away from the edges (the top of the cap) it stays whole.
    expect(front.uv1[0]).toBe(0);
    // Pulled in a little below the volume.
    expect(Math.hypot(...at(front.positions, 0))).toBeCloseTo(0.5 - UNDER_OPTIONS.sink, 3);
  });
});
