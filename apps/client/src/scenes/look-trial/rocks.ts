import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, mound } from './builder';
import type { Detail } from './plants';

/** How far a boulder goes on below its foot, times its size: it never shows an underside. */
export const ROCK_DEPTH = 0.72;
/** How deep it is bedded, times its size: about a quarter of its height. */
export const ROCK_SINK = 0.27;

interface Plane {
  n: Vector3;
  d: number;
}
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/** The face of a convex block that lies on `planes[i]`: its corners, in order round its normal. */
function face(planes: readonly Plane[], i: number): Vector3[] {
  const { n, d } = planes[i]!;
  const x = V(n.y, n.z, n.x).cross(n).normalize();
  const y = V().crossVectors(n, x);
  let poly = [
    [-9, -9],
    [9, -9],
    [9, 9],
    [-9, 9],
  ].map(([a, b]) => V().addScaledVector(n, d).addScaledVector(x, a!).addScaledVector(y, b!));
  planes.forEach((p, k) => {
    if (k === i) return;
    const out: Vector3[] = [];
    poly.forEach((a, j) => {
      const b = poly[(j + 1) % poly.length]!;
      const [da, db] = [p.n.dot(a) - p.d, p.n.dot(b) - p.d];
      if (da <= 0) out.push(a);
      if (da <= 0 !== db <= 0) out.push(a.clone().lerp(b, da / (da - db)));
    });
    poly = out;
  });
  // Corners that fell together make slivers.
  return poly.filter((a, j) => a.distanceTo(poly[(j + 1) % poly.length]!) > 0.012);
}

/**
 * Planes of one block about `at`: steep sides, corners knocked off, and a top that falls away one
 * way (`lean`, as a slope) from a crest, with a short steep face behind it.
 */
function block(
  rng: Rng,
  at: Vector3,
  size: number,
  tall: number,
  chips: number,
  lean = 0.3,
): Plane[] {
  const planes: Plane[] = [{ n: V(0, -1, 0), d: ROCK_DEPTH }];
  const add = (n: Vector3, d: number) => planes.push({ n: n.normalize(), d: d + n.dot(at) });
  const way = rng.float(0, 6.28);
  add(V(Math.cos(way) * lean, 1, Math.sin(way) * lean), tall * (lean > 0.4 ? 0.84 : 1));
  const back = way + 3.14 + rng.float(-0.5, 0.5);
  if (lean > 0.4) {
    add(V(Math.cos(back) * 1.1, 1, Math.sin(back) * 1.1), tall * 0.98);
    // The crest is broken off, or it would come to a point.
    add(V(rng.float(-0.16, 0.16), 1, rng.float(-0.16, 0.16)), tall);
  }
  const sides = rng.int(5, 6);
  const turn = rng.float(0, 6.28);
  for (let i = 0; i < sides; i++) {
    const a = turn + ((i + rng.float(-0.3, 0.3)) / sides) * 6.283;
    add(V(Math.cos(a), rng.float(0.02, 0.24), Math.sin(a)), size * rng.float(0.74, 1));
  }
  for (let i = 0; i < chips; i++) {
    // Each takes the corner that sticks out furthest its way.
    const a = (i / chips) * 6.283 + rng.float(-0.5, 0.5);
    const n = V(Math.cos(a), rng.float(0.25, 1.1), Math.sin(a)).normalize();
    let far = -Infinity;
    planes.forEach((_, k) => face(planes, k).forEach((p) => (far = Math.max(far, p.dot(n)))));
    planes.push({ n, d: far - size * rng.float(0.05, 0.2) });
  }
  return planes;
}

/**
 * A boulder broken along planes (#315): two or three blocks grown into one, so its outline has
 * shoulders and its faces meet in worn edges. About 1 m from the middle to the side; its foot is
 * at 0 and its sides run on down to `ROCK_DEPTH`.
 */
export function boulder(seed: string, detail: Detail): BufferGeometry {
  const rng = createRng(seed);
  // One slanted plane rules it; the others make its shoulders and a ledge.
  const blocks = [block(rng, V(), 0.78, rng.float(0.68, 0.82), 6, rng.float(0.48, 0.72))];
  const turn = rng.float(0, 6.28);
  const more = rng.int(2, 3);
  for (let i = 0; i < more; i++) {
    const a = turn + i * rng.float(1.5, 2.6);
    const out = rng.float(0.42, 0.6);
    const at = V(Math.cos(a) * out, 0, Math.sin(a) * out);
    blocks.push(
      block(rng, at, rng.float(0.34, 0.5), rng.float(0.24, 0.56), 3, rng.float(0.2, 0.55)),
    );
  }
  // Far off the small blocks are under a pixel.
  const g = build(rng, detail === 2 ? blocks.slice(0, 2) : blocks, detail, 1);
  if (detail > 0) return g;
  // Tufts along the crest: with moss on them they break the outline, bare they are chips of stone.
  const k = new Color('#8b8a80');
  const p = g.getAttribute('position');
  const high = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) > 0.42);
  const tufts = Array.from({ length: Math.min(5, high.length) }, () => {
    const at = V().fromBufferAttribute(p, high[rng.int(0, high.length - 1)]!);
    const b = new Builder();
    mound(b, at.multiplyScalar(0.97), rng.float(0.07, 0.13), k, k, 0, 6);
    return b.geometry();
  });
  return mergeGeometries([g, ...tufts])!;
}

/** A stone no bigger than a fist, to the same measures: one block, its edges worn only up close. */
export function pebble(seed: string, detail: Detail): BufferGeometry {
  const rng = createRng(seed);
  return build(rng, [block(rng, V(), 0.86, rng.float(0.6, 0.75), 3)], detail === 0 ? 0 : 2, 1);
}

/** A flat stone, half a metre high and 1 m from the middle to the side at size 1. */
export function slab(seed: string, detail: Detail = 1): BufferGeometry {
  const rng = createRng(seed);
  const planes = block(rng, V(), 0.86, 0.5, 6);
  planes[0]!.d = 0.5;
  planes[1]!.n.set(0, 1, 0);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257 + rng.float(-0.4, 0.4);
    planes.push({ n: V(Math.cos(a), -1, Math.sin(a)).normalize(), d: rng.float(0.72, 0.8) });
  }
  return build(rng, [planes], detail, 0);
}

/** Blocks as faces with worn edges, leaving out the first `hidden` faces of each. */
function build(
  rng: Rng,
  blocks: readonly Plane[][],
  detail: Detail,
  hidden: number,
): BufferGeometry {
  const b = new Builder();
  const [warm, cool] = [new Color('#8b8176'), new Color('#6f7577')];
  for (const planes of blocks) {
    const faces = planes.map((_, i) => face(planes, i));
    /** At a corner, the mean of the faces that meet there: light rolls over the edge. */
    const round = (p: Vector3) => {
      const n = V();
      for (const q of planes) if (Math.abs(q.n.dot(p) - q.d) < 0.02) n.add(q.n);
      return n.normalize();
    };
    faces.forEach((poly, i) => {
      const { n } = planes[i]!;
      const color = cool.clone().lerp(warm, rng.next()).multiplyScalar(rng.float(0.82, 1.16));
      if (i < hidden || poly.length < 3) return;
      const mid = poly.reduce((a, p) => a.add(p), V()).multiplyScalar(1 / poly.length);
      const pale = color.clone().multiplyScalar(1.42);
      const outer = poly.map((p) => {
        const e = round(p);
        return b.vertex(
          detail === 2 ? p : p.clone().addScaledVector(e, -0.022),
          detail === 2 ? n : e,
          detail === 2 ? color : pale,
          p.x,
          p.z,
        );
      });
      const fan = (ring: readonly number[]) => {
        for (let k = 1; k < ring.length - 1; k++) b.index.push(ring[0]!, ring[k]!, ring[k + 1]!);
      };
      if (detail === 2) return fan(outer);
      const inner = poly.map((p) => {
        const to = mid.clone().sub(p);
        const q = p.clone().addScaledVector(to, Math.min(0.5, 0.05 / Math.max(to.length(), 1e-3)));
        return b.vertex(q, n, color, q.x, q.z);
      });
      fan(inner);
      outer.forEach((o, k) => {
        const next = (k + 1) % outer.length;
        b.index.push(o, outer[next]!, inner[next]!, o, inner[next]!, inner[k]!);
      });
    });
  }
  return b.geometry();
}
