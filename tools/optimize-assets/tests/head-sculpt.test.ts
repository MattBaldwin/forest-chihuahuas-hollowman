import { describe, expect, it } from 'vitest';
import {
  browCard,
  eyeball,
  gridAround,
  DEFAULT_SCULPT,
  fieldSurface,
  fitBaseHead,
  frameScale,
  relaxNeck,
  sampleField,
  signedField,
  transferSkin,
} from '../src/head-sculpt';
import type { Sphere } from '../src/mh-head';
import type { Vec3 } from '../src/smooth-mesh';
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

/** A UV sphere (poles on y), wound outward. */
function uvSphere(r: number, segments: number, rings: number) {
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
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * segments + i;
      const b = j * segments + ((i + 1) % segments);
      indices.push(a, a + segments, b, b, a + segments, b + segments);
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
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

  it('fits a base head: its outline onto the target, its face kept, its neck trimmed', () => {
    // A unit sphere as the base head, eyes on its front; the target is a sphere of radius 2.
    const base = uvSphere(1, 24, 16);
    const head = {
      ...base,
      eyes: [
        { center: [-0.3, 0.2, 0.85], r: 0.1 },
        { center: [0.3, 0.2, 0.85], r: 0.1 },
      ] as [Sphere, Sphere],
    };
    const target = {
      project: (p: Vec3) => {
        const l = Math.hypot(...p) || 1;
        return p.map((v) => (v / l) * 2) as Vec3;
      },
      normal: (p: Vec3) => {
        const l = Math.hypot(...p) || 1;
        return p.map((v) => v / l) as Vec3;
      },
    };
    const isFace = (p: Vec3) => p[2] > 0.6 && Math.abs(p[1]) < 0.5;
    // The frame (eyes, ears, crown, back) is twice the base head's: the fit scales it up first.
    const frame = { eyes: [0, 0.4, 1.9] as Vec3, halfWidth: 2, top: 2, back: -2 };
    const fitted = fitBaseHead(
      { head, warps: [], fitWeight: (p) => (isFace(p) ? 0 : 1) },
      target,
      frame,
      -1.6,
      { ...DEFAULT_SCULPT, passes: [60, 10] },
    );
    let outline = 0;
    let n = 0;
    for (let i = 0; i < fitted.positions.length / 3; i++) {
      const p = [0, 1, 2].map((a) => fitted.positions[i * 3 + a]!) as Vec3;
      const b = [0, 1, 2].map((a) => fitted.basePositions[i * 3 + a]!) as Vec3;
      // The neck is trimmed: nothing far below the cut.
      expect(p[1]).toBeGreaterThan(-2.4);
      if (!isFace(b) && b[2] < 0) {
        outline += Math.abs(Math.hypot(...p) - 2);
        n++;
      }
    }
    // The back of the head lands on the target...
    expect(outline / n).toBeLessThan(0.05);
    // ...and the eyes move and scale with the head.
    expect(fitted.eyes[0]!.center[2]).toBeGreaterThan(1.5);
    expect(fitted.eyes[0]!.radii[0]).toBeCloseTo(0.2, 5);
    // Carrying a base-head point agrees with where the fit put the eye.
    const carried = fitted.carry([-0.3, 0.2, 0.85]);
    expect(carried[2]).toBeCloseTo(fitted.eyes[0]!.center[2], 5);
  });

  it('scales frames per axis, pulled toward uniform by stiffness', () => {
    const from = { eyes: [0, 0, 1] as Vec3, halfWidth: 1, top: 1, back: -1 };
    const to = { eyes: [0, 0, 2] as Vec3, halfWidth: 2, top: 4, back: -2 };
    expect(frameScale(from, to, 0)).toEqual([2, 4, 2]);
    const uniform = frameScale(from, to, 1);
    for (const v of uniform) expect(v).toBeCloseTo(Math.cbrt(16), 5);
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

  it('lays brow cards on the surface, feathered: fading at the edges and ends', () => {
    const { grid, field: f } = field();
    const path: [number, number, number][] = [
      [-0.5, 0.5, 1],
      [0, 0.6, 1],
      [0.5, 0.5, 1],
    ];
    const card = browCard(fieldSurface(f, grid), path, () => 0.2, 0.01);
    // Five rows across (edge, half, centre, half, edge), so the feather fades smoothly.
    expect(card.positions.length / 3).toBe(path.length * 5);
    expect(card.indices.length / 3).toBe((path.length - 1) * 8);
    // On the cube's front face (z = 1), just outside it.
    for (let i = 2; i < card.positions.length; i += 3)
      expect(card.positions[i]!).toBeCloseTo(1.01, 1);
    const layer = (i: number) => card.uvs1![i * 2]!;
    // Middle sample (vertices 5–9): centre row below the half rows, below the edges; end
    // samples: no lower than the middle centre.
    expect(layer(7)).toBeLessThan(layer(6));
    expect(layer(6)).toBeLessThan(layer(5));
    expect(layer(7)).toBeLessThan(layer(9));
    expect(layer(2)).toBeGreaterThanOrEqual(layer(7));
  });
});

describe('relaxNeck', () => {
  it('evens out ridges below the jaw without thinning the neck, and leaves the face alone', () => {
    const tube = uvSphere(1, 32, 16);
    const rest = Float32Array.from(tube.positions);
    // Rest heights: the lower half is "neck" (below `from`), the upper half "face".
    const opts = { from: -0.2, to: 0.0, iterations: 10 };
    const ridged = Float32Array.from(tube.positions);
    for (let i = 0; i < ridged.length / 3; i++) {
      const bump = i % 2 ? 1.08 : 0.92;
      ridged[i * 3] = ridged[i * 3]! * bump;
      ridged[i * 3 + 2] = ridged[i * 3 + 2]! * bump;
    }
    const face = ridged.slice();
    relaxNeck(ridged, tube.indices, rest, opts);
    const radius = (a: Float32Array, i: number) => Math.hypot(a[i * 3]!, a[i * 3 + 2]!);
    const ring = (j: number) => Array.from({ length: 32 }, (_, i) => j * 32 + i);
    // A ring low on the sphere: ridges smaller, mean radius kept.
    const low = ring(12);
    const spread = (a: Float32Array) =>
      Math.max(...low.map((i) => radius(a, i))) - Math.min(...low.map((i) => radius(a, i)));
    expect(spread(ridged)).toBeLessThan(spread(face) * 0.5);
    const mean = (a: Float32Array) => low.reduce((s, i) => s + radius(a, i), 0) / low.length;
    expect(mean(ridged)).toBeGreaterThan(mean(face) * 0.93);
    // A ring high on the sphere (face): untouched.
    for (const i of ring(3)) expect(ridged[i * 3]).toBe(face[i * 3]);
  });
});
