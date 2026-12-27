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

/**
 * A flat stone worn round by water, half a metre high and 1 m from the middle to the side: smooth
 * all over, layered, mossy on its shoulders and dark underneath, where the next one bears it.
 */
export function slab(seed: string, plain = false): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const [sides, rows] = plain ? [10, 5] : [24, 14];
  const turns = [2, 3, 5].map((n) => ({
    n,
    by: rng.float(0, 6.28),
    much: rng.float(0.5, 1.2) * (0.34 / n),
  }));
  const tilt = rng.float(0, 6.28);
  const base = new Color('#6f7577').lerp(new Color('#91867a'), rng.next());
  base.multiplyScalar(rng.float(0.56, 0.78));
  const [vein, moss] = [new Color('#98907f'), new Color('#5d7a30')];
  const beds = rng.float(16, 24);
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= sides; i++) {
      const [a, e] = [(i / sides) * 6.2832, Math.PI * (j / rows - 0.5)];
      // Flat above and below, with a full round edge.
      const out = Math.max(0, Math.cos(e)) ** 0.55;
      const up = Math.sign(e) * Math.abs(Math.sin(e)) ** 0.85;
      let r = 1;
      for (const t of turns) r += t.much * Math.sin(a * t.n + t.by + up * 0.7);
      const [x, z] = [Math.cos(a) * out * r, Math.sin(a) * out * r];
      const y = 0.5 * up * (1 + 0.16 * Math.sin(a + tilt) * out) + 0.03 * Math.sin(x * 5 + tilt);
      const layer = 0.5 + 0.5 * Math.sin((y + 0.05 * Math.sin(a * 2 + tilt)) * beds);
      const color = base
        .clone()
        .multiplyScalar(0.26 + 0.8 * Math.min(1, Math.max(0, up + 0.8) / 1.1))
        .lerp(vein, 0.55 * layer ** 5);
      const grown = Math.sin(a * 1.5 + tilt * 3) * 0.6 + Math.sin(x * 4 - z * 5 + tilt) * 0.5;
      if (up > 0.1)
        color.lerp(
          moss,
          0.85 * Math.min(1, Math.max(0, (grown - 0.1) * 5)) * Math.min(1, up * 1.6),
        );
      b.vertex(V(x, y, z), V(0, 1, 0), color, 0.5, 0.5);
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < sides; i++) {
      const o = j * (sides + 1) + i;
      b.quad(o, o + sides + 1, o + sides + 2, o + 1);
    }
  b.smoothNormals();
  // The seam's two columns are made one.
  for (let j = 0; j <= rows; j++) {
    const p = j * (sides + 1) * 3;
    const q = p + sides * 3;
    const n = V(
      b.normal[p]! + b.normal[q]!,
      b.normal[p + 1]! + b.normal[q + 1]!,
      b.normal[p + 2]! + b.normal[q + 2]!,
    ).normalize();
    for (const o of [p, q]) [b.normal[o], b.normal[o + 1], b.normal[o + 2]] = [n.x, n.y, n.z];
  }
  return b.geometry();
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
