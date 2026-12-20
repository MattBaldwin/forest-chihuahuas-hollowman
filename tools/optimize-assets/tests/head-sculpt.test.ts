import { describe, expect, it } from 'vitest';
import {
  blurField,
  browCard,
  eyeball,
  fieldNormal,
  gridAround,
  sampleField,
  signedField,
  surfaceNets,
  transferSkin,
} from '../src/head-sculpt';
import { eyeTexture } from '../src/character-textures';

/** A closed cube, side 2 around the origin, wound outward. */
function cube() {
  const positions = Float32Array.from([
    -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
  ]);
  const indices = Uint32Array.from([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2,
    6, 1, 6, 5,
  ]);
  return { positions, indices };
}

function field() {
  const soup = cube();
  const grid = gridAround(soup.positions, 0.1, 4);
  return { soup, grid, field: signedField(soup, grid, 10) };
}

describe('head sculpt', () => {
  it('signs the distance field: negative inside a closed mesh, positive outside', () => {
    const { grid, field: f } = field();
    expect(sampleField(f, grid, [0, 0, 0])).toBeCloseTo(-1, 1);
    expect(sampleField(f, grid, [1.3, 0, 0])).toBeCloseTo(0.3, 1);
    expect(sampleField(f, grid, [0, -1.2, 0.2])).toBeGreaterThan(0);
  });

  it('re-meshes the field into a closed surface whose triangles face outward', () => {
    const { grid, field: f } = field();
    blurField(f, grid, 1.5);
    const nets = surfaceNets(f, grid);
    expect(nets.indices.length).toBeGreaterThan(0);
    // Closed: every edge is shared by exactly two triangles, once in each direction.
    const edges = new Map<string, number>();
    for (let t = 0; t < nets.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = nets.indices[t + k]!;
        const b = nets.indices[t + ((k + 1) % 3)]!;
        edges.set(`${a},${b}`, (edges.get(`${a},${b}`) ?? 0) + 1);
      }
    }
    for (const [key, n] of edges) {
      const [a, b] = key.split(',');
      expect(n).toBe(1);
      expect(edges.get(`${b},${a}`)).toBe(1);
    }
    // Outward: each triangle's normal agrees with the field's gradient there.
    const at = (i: number) =>
      [0, 1, 2].map((k) => nets.positions[i * 3 + k]!) as [number, number, number];
    let agree = 0;
    for (let t = 0; t < nets.indices.length; t += 3) {
      const [a, b, c] = [at(nets.indices[t]!), at(nets.indices[t + 1]!), at(nets.indices[t + 2]!)];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ];
      const g = fieldNormal(f, grid, a);
      if (n[0]! * g[0] + n[1]! * g[1] + n[2]! * g[2] > 0) agree++;
    }
    expect(agree).toBe(nets.indices.length / 3);
  });

  it('carries skin weights over that sum to one, from the nearest source vertices', () => {
    const source = {
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1]),
      joints: Uint16Array.from([0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 1, 2, 0, 0]),
      weights: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0]),
    };
    const { joints, weights } = transferSkin(
      Float32Array.from([0.01, 0, 0, 0.5, 0.5, 0.5]),
      source,
    );
    for (let v = 0; v < 2; v++) {
      const sum = [0, 1, 2, 3].reduce((s, k) => s + weights[v * 4 + k]!, 0);
      expect(sum).toBeCloseTo(1, 5);
    }
    // Right next to source vertex 0, its joint dominates.
    const strongest = [0, 1, 2, 3].reduce(
      (best, k) => (weights[k]! > weights[best]! ? k : best),
      0,
    );
    expect(joints[strongest]).toBe(0);
  });

  it('builds eyeballs as front caps, with the pupil (texture centre) facing forward', () => {
    const eye = eyeball([0, 0, 0], 1);
    // 12 triangles round the front pole, then four bands of 24.
    expect(eye.indices.length / 3).toBe(12 + 4 * 24);
    // The front pole is the first vertex: straight ahead, at the centre of the texture.
    expect(Array.from(eye.positions.slice(0, 3))).toEqual([0, 0, 1]);
    expect(Array.from(eye.uvs!.slice(0, 2))).toEqual([0.5, 0.5]);
    // Nothing behind the eye's middle reaches far back (the back of the eye is left out).
    for (let i = 2; i < eye.positions.length; i += 3)
      expect(eye.positions[i]!).toBeGreaterThan(-0.5);
  });

  it('paints an eye with a dark pupil, a coloured iris and a light sclera', () => {
    const img = eyeTexture(64);
    const px = (u: number, v: number) => {
      const i = (Math.floor(v * 64) * 64 + Math.floor(u * 64)) * 4;
      return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!];
    };
    const [pr] = px(0.5, 0.5);
    const iris = px(0.5 + 0.18, 0.5);
    const sclera = px(0.5 + 0.35, 0.5);
    expect(pr).toBeLessThan(20);
    expect(iris[0]!).toBeGreaterThan(iris[2]!); // warm hazel, not grey
    expect(sclera[1]!).toBeGreaterThan(170);
  });

  it('lays brow cards on the surface, feathered: fewer strands at the edges and ends', () => {
    const { grid, field: f } = field();
    const path: [number, number, number][] = [
      [-0.5, 0.5, 1],
      [0, 0.6, 1],
      [0.5, 0.5, 1],
    ];
    const card = browCard(f, grid, path, () => 0.2, 0.01);
    expect(card.positions.length / 3).toBe(path.length * 3);
    expect(card.indices.length / 3).toBe((path.length - 1) * 4);
    // On the cube's front face (z = 1), just outside it.
    for (let i = 2; i < card.positions.length; i += 3)
      expect(card.positions[i]!).toBeCloseTo(1.01, 1);
    const layer = (i: number) => card.uvs1![i * 2]!;
    // Middle sample: centre row below the edges; end samples: no lower than the middle centre.
    expect(layer(4)).toBeLessThan(layer(3));
    expect(layer(4)).toBeLessThan(layer(5));
    expect(layer(1)).toBeGreaterThanOrEqual(layer(4));
  });
});
