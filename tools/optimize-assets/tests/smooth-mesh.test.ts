import { describe, expect, it } from 'vitest';
import { shellStack, withHairFlow } from '../src/hair-shells';
import type { Piece } from '../src/player-bodies';
import {
  autoSmooth,
  decimate,
  DEFAULT_REFINE,
  groupOf,
  hairFlowUVs,
  pnTessellate,
  refine,
  type RefineMesh,
  smoothGroupBorders,
  taubin,
  weld,
} from '../src/smooth-mesh';

/**
 * A flat-shaded icosahedron (a vertex per triangle corner, like the source packs): faceted, but
 * every edge soft enough (about 42° between face normals) to be smoothed rather than kept.
 */
function icosahedron(skinned = false): RefineMesh {
  const g = (1 + Math.sqrt(5)) / 2;
  const raw = [
    [-1, g, 0],
    [1, g, 0],
    [-1, -g, 0],
    [1, -g, 0],
    [0, -1, g],
    [0, 1, g],
    [0, -1, -g],
    [0, 1, -g],
    [g, 0, -1],
    [g, 0, 1],
    [-g, 0, -1],
    [-g, 0, 1],
  ];
  const v = raw.map((p) => p.map((x) => x / Math.hypot(...p)));
  const faces = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  const positions = new Float32Array(faces.flat().flatMap((i) => v[i]!));
  const count = positions.length / 3;
  const mesh: RefineMesh = {
    positions,
    indices: Uint32Array.from({ length: count }, (_, i) => i),
    groups: new Uint16Array(faces.length),
  };
  if (skinned) {
    // Joint 0 up top, joint 1 below, blended by height: a vertex's skin depends on where it is.
    mesh.joints = new Uint16Array(count * 4);
    mesh.weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const w = (positions[i * 3 + 1]! + 1) / 2;
      mesh.joints.set([0, 1, 0, 0], i * 4);
      mesh.weights.set([w, 1 - w, 0, 0], i * 4);
    }
  }
  return mesh;
}

/** Edges used by exactly one triangle: none on a closed surface. */
function openEdges(mesh: RefineMesh): number {
  const count = new Map<string, number>();
  for (let t = 0; t < mesh.indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.indices[t + k]!;
      const b = mesh.indices[t + ((k + 1) % 3)]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  return [...count.values()].filter((c) => c === 1).length;
}

describe('weld', () => {
  it('joins coincident corners into one shared vertex', () => {
    const welded = weld(icosahedron());
    expect(welded.positions.length / 3).toBe(12);
    expect(welded.indices.length).toBe(60);
    expect(openEdges(welded)).toBe(0);
  });
});

describe('refine', () => {
  it('curves a faceted closed surface without opening cracks', () => {
    const refined = refine(icosahedron());
    expect(refined.indices.length / 3).toBeGreaterThan(20);
    expect(openEdges(refined)).toBe(0);
    expect(refined.groups.length).toBe(refined.indices.length / 3);
    // PN triangles bulge new points outward, toward the sphere through the corners.
    let maxRadius = 0;
    for (let i = 0; i < refined.positions.length; i += 3) {
      maxRadius = Math.max(maxRadius, Math.hypot(...refined.positions.subarray(i, i + 3)));
    }
    expect(maxRadius).toBeLessThanOrEqual(1.0001);
    const mid = Math.cos(Math.atan(2) / 2); // a flat edge midpoint (half the edge's arc)
    const midpoints = [];
    for (let i = 12 * 3; i < refined.positions.length; i += 3) {
      midpoints.push(Math.hypot(...refined.positions.subarray(i, i + 3)));
    }
    expect(Math.min(...midpoints)).toBeGreaterThan(mid);
  });

  it('keeps skinning on new vertices: four weights summing to one, from the edge ends', () => {
    const refined = refine(icosahedron(true));
    const count = refined.positions.length / 3;
    expect(refined.joints!.length).toBe(count * 4);
    for (let i = 0; i < count; i++) {
      const w = refined.weights!.subarray(i * 4, i * 4 + 4);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
      for (let k = 0; k < 4; k++) {
        if (w[k]! > 0) expect([0, 1]).toContain(refined.joints![i * 4 + k]);
      }
    }
  });

  it('relaxing with Taubin smoothing keeps the volume (no shrinking toward the centre)', () => {
    const refined = refine(icosahedron());
    const relaxed = taubin(refined, 10);
    const meanRadius = (m: RefineMesh) => {
      let sum = 0;
      for (let i = 0; i < m.positions.length; i += 3) {
        sum += Math.hypot(...m.positions.subarray(i, i + 3));
      }
      return sum / (m.positions.length / 3);
    };
    expect(meanRadius(relaxed)).toBeGreaterThan(meanRadius(refined) * 0.9);
    expect(openEdges(relaxed)).toBe(0);
  });

  it('a masked Taubin pass moves only the vertices its mask allows (#211 hand region)', () => {
    const refined = refine(icosahedron());
    const n = refined.positions.length / 3;
    // Only the upper half may move.
    const mask = new Float32Array(n).map((_, v) => (refined.positions[v * 3 + 1]! > 0 ? 1 : 0));
    const relaxed = taubin(refined, 10, 0.5, -0.53, mask);
    let movedAbove = 0;
    for (let v = 0; v < n; v++) {
      const d = Math.hypot(
        ...[0, 1, 2].map((a) => relaxed.positions[v * 3 + a]! - refined.positions[v * 3 + a]!),
      );
      if (mask[v] === 0) expect(d).toBe(0);
      else if (d > 1e-6) movedAbove++;
    }
    expect(movedAbove).toBeGreaterThan(0);
  });
});

describe('autoSmooth', () => {
  it('shares normals across soft edges and splits them at creases', () => {
    const refined = refine(icosahedron());
    const smooth = autoSmooth(refined, DEFAULT_REFINE.creaseAngle);
    const hard = autoSmooth(refined, 0.01);
    expect(smooth.normals.length).toBe(smooth.positions.length);
    expect(hard.positions.length).toBeGreaterThan(smooth.positions.length);
    for (let i = 0; i < smooth.normals.length; i += 3) {
      expect(Math.hypot(...smooth.normals.subarray(i, i + 3))).toBeCloseTo(1, 4);
    }
    expect(groupOf(smooth, 0).indices.length).toBe(smooth.indices.length);
  });
});

describe('decimate', () => {
  it('reduces to the triangle budget without opening the surface', async () => {
    const dense = refine(icosahedron(), { ...DEFAULT_REFINE, passes: 4, minEdge: 0 });
    const before = dense.indices.length / 3;
    const reduced = await decimate(dense, Math.round(before / 4), 0.2);
    expect(reduced.indices.length / 3).toBeLessThanOrEqual(before / 2);
    expect(reduced.groups.length).toBe(reduced.indices.length / 3);
    expect(openEdges(reduced)).toBe(0);
  });

  it('gives a group its own budget, and the others share what is left (#211)', async () => {
    const dense = refine(icosahedron(), { ...DEFAULT_REFINE, passes: 4, minEdge: 0 });
    // Group 1 is the upper half (a detail region), group 0 the rest.
    const groups = new Uint16Array(dense.indices.length / 3).map((_, t) => {
      let y = 0;
      for (let k = 0; k < 3; k++) y += dense.positions[dense.indices[t * 3 + k]! * 3 + 1]!;
      return y > 0 ? 1 : 0;
    });
    const inUpper = groups.filter((g) => g === 1).length;
    const target = Math.round(inUpper * 0.6);
    const reduced = await decimate(
      { ...dense, groups },
      target + 120,
      0.5,
      null,
      new Map([[1, target]]),
    );
    const count = (g: number) => reduced.groups.filter((x) => x === g).length;
    expect(count(1)).toBeLessThanOrEqual(target);
    expect(count(1)).toBeGreaterThan(target * 0.8);
    expect(count(0)).toBeLessThanOrEqual(120);
  });
});

describe('hair flow', () => {
  it('maps azimuth to u and polar angle to v, in repeats', () => {
    const uv = hairFlowUVs(new Float32Array([0, 1, 0, 0, -1, 0, 1, 0, 0]), [0, 0, 0], 4);
    expect(uv[1]).toBeCloseTo(0, 4); // the crown
    expect(uv[3]! - uv[1]!).toBeCloseTo(2 * (uv[5]! - uv[1]!), 4); // polar angle is linear in v
    expect(uv[5]).toBeGreaterThan(0); // the equator
  });

  it('gives triangles across the seam their own copies, so none spans the whole texture', () => {
    const piece = weld(icosahedron());
    const normals = new Float32Array(piece.positions.length);
    for (let i = 0; i < normals.length; i += 3) {
      const len = Math.hypot(...piece.positions.subarray(i, i + 3));
      for (let a = 0; a < 3; a++) normals[i + a] = piece.positions[i + a]! / len;
    }
    const repeat = 6;
    const textured = withHairFlow(
      { positions: piece.positions, normals, indices: piece.indices } satisfies Piece,
      repeat,
    );
    for (let t = 0; t < textured.indices.length; t += 3) {
      // Azimuth is undefined on the axis itself (the crown): skip triangles that touch it.
      const onAxis = [0, 1, 2].some((k) => {
        const i = textured.indices[t + k]! * 3;
        return Math.hypot(textured.positions[i]!, textured.positions[i + 2]!) < 1e-3;
      });
      if (onAxis) continue;
      const us = [0, 1, 2].map((k) => textured.uvs[textured.indices[t + k]! * 2]!);
      expect(Math.max(...us) - Math.min(...us)).toBeLessThanOrEqual(repeat / 2);
    }

    const shells = shellStack(textured, 2, 0.1);
    const count = textured.positions.length / 3;
    expect(shells.positions.length).toBe(textured.positions.length * 2);
    expect(shells.indices.length).toBe(textured.indices.length * 2);
    expect(shells.layers[0]).toBeCloseTo(0.5);
    expect(shells.layers[count]).toBeCloseTo(1);
    // The outer shell sits `thickness` out along the normal.
    const r = Math.hypot(...shells.positions.subarray(count * 3, count * 3 + 3));
    expect(r).toBeCloseTo(1.1, 3);
  });
});

describe('smoothGroupBorders', () => {
  it('straightens a zigzag border between two groups and leaves the rest alone', () => {
    // A 4×2 strip of quads; the border between the groups zigzags along the middle row.
    const positions: number[] = [];
    for (let j = 0; j <= 2; j++)
      for (let i = 0; i <= 4; i++) positions.push(i, j + (j === 1 ? (i % 2 ? 0.3 : -0.3) : 0), 0);
    const indices: number[] = [];
    const groups: number[] = [];
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 4; i++) {
        const a = j * 5 + i;
        indices.push(a, a + 1, a + 5, a + 1, a + 6, a + 5);
        groups.push(j, j);
      }
    const mesh: RefineMesh = {
      positions: Float32Array.from(positions),
      indices: Uint32Array.from(indices),
      groups: Uint16Array.from(groups),
    };
    const out = smoothGroupBorders(mesh, 6);
    const ys = [1, 2, 3].map((i) => out.positions[(5 + i) * 3 + 1]!);
    // Inner border vertices pulled toward the line between the pinned ends (open edges, both at
    // y = 0.7): the zigzag of ±0.3 flattens out.
    expect(Math.max(...ys) - 0.7).toBeLessThan(0.25);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.2);
    expect(out.positions[5 * 3 + 1]).toBeCloseTo(0.7, 5);
    expect(out.positions[0 * 3 + 1]).toBe(0);
    expect(out.indices).toEqual(mesh.indices);
  });
});

describe('pnTessellate (silhouette-aware tessellation)', () => {
  /** The welded icosahedron with its true (sphere) normals: a coarse outline of a round body. */
  const coarse = () => {
    const w = weld(icosahedron());
    const normals = Float32Array.from(w.positions);
    return { ...w, normals, carried: [Float32Array.from(w.positions)] };
  };
  const radius = (p: Float32Array, i: number) =>
    Math.hypot(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);

  it('splits curved edges onto the curve, not their chords: the outline rounds out', () => {
    const before = coarse();
    const out = pnTessellate(before, 4, 2, 0);
    expect(out.indices.length / 3).toBeGreaterThan(before.indices.length / 3);
    // Every new vertex lies near the unit sphere (a chord's midpoint is at about 0.85).
    for (let i = before.positions.length / 3; i < out.positions.length / 3; i++) {
      expect(radius(out.positions, i)).toBeGreaterThan(0.95);
      expect(radius(out.normals, i)).toBeCloseTo(1, 5);
    }
    // Attributes are carried (linearly) and every triangle stays in its group.
    expect(out.carried[0]!.length).toBe(out.positions.length);
    expect(out.groups.length).toBe(out.indices.length / 3);
  });

  it('leaves alone what is already within tolerance, and what the caller keeps', () => {
    const before = coarse();
    expect(pnTessellate(before, 4, 2, 10).indices).toEqual(before.indices);
    expect(pnTessellate(before, 4, 2, 0, () => false).indices).toEqual(before.indices);
  });
});
