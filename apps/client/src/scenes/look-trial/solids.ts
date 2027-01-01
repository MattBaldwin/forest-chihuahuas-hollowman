import type { WorldStamp } from '@fch/worldgen';
import { type BufferAttribute, type BufferGeometry, Vector3 } from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { PEG_UV } from './material';

/** What stands somewhere, as it is drawn: its shapes, each place, and how deep it is set in (× size). */
export interface Standing {
  shapes: readonly BufferGeometry[];
  /** `lean`: where its top points when it lies with the slope, as x and z of a unit direction. */
  at: readonly {
    x: number;
    z: number;
    yaw: number;
    size: number;
    lean?: { x: number; z: number };
  }[];
  sink?: number;
  /** Its convex pieces, where they are known: nothing is taken from the shapes then. */
  pieces?: readonly (readonly number[])[];
}

/** Higher than this (m) nothing stops anyone: a head goes under it. */
const HEAD = 1.8;
/** A cord, a peg or a twig, no thicker than this (m), stops nobody. */
const THIN = 0.05;
/** What lies flatter than this (m) is stepped on without a thought. */
const FLAT = 0.1;
/** How far under the ground it goes on (m): on a slope no gap opens. */
const SUNK = 0.5;
/** A foot gets this high up in one go (m). */
const STEP = 0.3;
/** What is no wider than this (m) is no way up: nobody balances along it. */
const POLE = 0.25;
/** Squares it is looked at in, from above (m). */
const CELL = 0.05;
/**
 * Two pieces count as one where that fills little with nothing: a share of what both of them are,
 * and as much again up to so many m³. Nobody gets in between a tent's two sides or a chair's legs.
 */
const AIR = 0.012;
const MORE = 0.12;
/** What is placed in this few places may be looked at more closely than a stone in hundreds. */
const ROUND = 100;

const isCloth = (u: number) => u >= PEG_UV && u < PEG_UV + 30;

/** Triangles, nine numbers each. `canvas`: hung or stretched cloth, which bears nobody. */
type Loose = number[] & { canvas?: boolean };
/** Loose pieces of some shapes. */
function pieces(shapes: readonly BufferGeometry[]): Loose[] {
  const out: Loose[] = [];
  for (const g of shapes) {
    const p = g.getAttribute('position').array;
    const uv = g.getAttribute('uv') as BufferAttribute | undefined;
    const index = g.getIndex()?.array;
    const n = index ? index.length : p.length / 3;
    // Corners that fall together belong together, whatever their normals and colours.
    const ids = new Map<string, number>();
    const own: number[] = [];
    const root = (i: number): number => {
      while (own[i] !== i) i = own[i] = own[own[i]!]!;
      return i;
    };
    const corner: number[] = [];
    for (let i = 0; i < n; i++) {
      const o = 3 * (index ? index[i]! : i);
      const key = [p[o]!, p[o + 1]!, p[o + 2]!].map((v) => Math.round(v * 1000)).join();
      let id = ids.get(key);
      if (id === undefined) {
        ids.set(key, (id = own.length));
        own.push(id);
      }
      corner.push(id);
    }
    for (let i = 0; i < n; i += 3) {
      const a = root(corner[i]!);
      own[root(corner[i + 1]!)] = a;
      own[root(corner[i + 2]!)] = a;
    }
    const by = new Map<number, Loose>();
    for (let i = 0; i < n; i++) {
      const r = root(corner[i]!);
      let list = by.get(r);
      if (!list) by.set(r, (list = []));
      const v = index ? index[i]! : i;
      list.push(p[3 * v]!, p[3 * v + 1]!, p[3 * v + 2]!);
      if (uv && isCloth(uv.getX(v))) list.canvas = true;
    }
    out.push(...by.values());
  }
  return out;
}

/** Cut off at head height: what is left of each triangle. */
function below(tris: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < tris.length; i += 9) {
    const t = [0, 3, 6].map((k) => tris.slice(i + k, i + k + 3)) as [number, number, number][];
    const poly: [number, number, number][] = [];
    t.forEach((a, k) => {
      const b = t[(k + 1) % 3]!;
      if (a[1] <= HEAD) poly.push(a);
      if (a[1] <= HEAD !== b[1] <= HEAD) {
        const f = (HEAD - a[1]) / (b[1] - a[1]);
        poly.push([a[0] + (b[0] - a[0]) * f, HEAD, a[2] + (b[2] - a[2]) * f]);
      }
    });
    for (let k = 1; k < poly.length - 1; k++) out.push(...poly[0]!, ...poly[k]!, ...poly[k + 1]!);
  }
  return out;
}

/** How wide it is across its second-widest way (m): next to nothing for a cord, however it hangs. */
function breadth(tris: readonly number[]): number {
  const at: Vector3[] = [];
  for (let i = 0; i < tris.length; i += 3) at.push(new Vector3(tris[i], tris[i + 1], tris[i + 2]));
  const far = (from: Vector3) =>
    at.reduce((a, b) => (b.distanceToSquared(from) > a.distanceToSquared(from) ? b : a));
  const a = far(at[0]!);
  const b = far(a);
  const along = b.clone().sub(a).normalize();
  let most = 0;
  const side = new Vector3();
  for (const p of at) {
    side.subVectors(p, a);
    most = Math.max(most, side.addScaledVector(along, -side.dot(along)).length());
  }
  return most;
}

/** How high something stands over each square of the ground. */
type Tops = Map<number, number>;
const square = (x: number, z: number) =>
  (Math.round(x / CELL) + 0x8000) * 0x10000 + Math.round(z / CELL) + 0x8000;
function tops(tris: readonly number[], into: Tops = new Map()): Tops {
  for (let i = 0; i < tris.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.slice(i, i + 9) as [
      ...[number, number, number],
      ...[number, number, number],
      ...[number, number, number],
    ];
    const side = Math.max(
      Math.hypot(ax - bx, az - bz),
      Math.hypot(bx - cx, bz - cz),
      Math.hypot(cx - ax, cz - az),
    );
    const m = Math.max(1, Math.ceil((2 * side) / CELL));
    for (let j = 0; j <= m; j++)
      for (let k = 0; k <= m - j; k++) {
        const [u, v] = [j / m, k / m];
        const w = 1 - u - v;
        const key = square(ax * w + bx * u + cx * v, az * w + bz * u + cz * v);
        const y = ay * w + by * u + cy * v;
        if (y > (into.get(key) ?? 0)) into.set(key, y);
      }
  }
  return into;
}
const amount = (t: Tops) => [...t.values()].reduce((a, b) => a + b, 0) * CELL * CELL;

/** The corners of the convex shape round some points, and its faces as triangles. */
function hull(points: readonly Vector3[]): { corners: Vector3[]; tris: number[] } {
  const h = new ConvexHull().setFromPoints([...points]);
  const corners = new Set<Vector3>();
  const tris: number[] = [];
  for (const f of h.faces) {
    let e = f.edge;
    do {
      const p = e.head().point;
      corners.add(p);
      tris.push(p.x, p.y, p.z);
      e = e.next;
    } while (e !== f.edge);
  }
  return { corners: [...corners], tris };
}

interface Piece {
  corners: Vector3[];
  /** How high it stands, as it is drawn and as the convex shape round it. */
  drawn: Tops;
  solid: Tops;
}
/** Whether all of `b` lies within `a`, or sticks out no further than a cord is thick. */
function within(a: Piece, b: Tops): boolean {
  for (const [k, y] of b) if (y > (a.solid.get(k) ?? -1) + THIN) return false;
  return true;
}
/** Narrower than this (m), seen from above, it is a sheet on edge: no shape to stand against. */
const SHEET = 0.03;
/** With the ground under it filled in: under what reaches no head height nobody goes. */
function filled(corners: readonly Vector3[]): Vector3[] {
  return corners.flatMap((p) => [p, new Vector3(p.x, Math.min(0, p.y), p.z)]);
}
/**
 * Canvas bears nobody, nor does a pole that leans, so its slope is no ramp: where it is higher
 * than a step it stands straight up, as high as it gets. Feet go over the hem that lies outside of that.
 */
function upright(over: Tops, at: readonly Vector3[]): Vector3[] {
  const top = Math.max(...at.map((p) => p.y));
  const out: Vector3[] = [];
  if (top > 2 * STEP)
    for (const [k, y] of over)
      if (y > STEP) {
        const x = (Math.floor(k / 0x10000) - 0x8000) * CELL;
        const z = ((k % 0x10000) - 0x8000) * CELL;
        out.push(new Vector3(x, top, z), new Vector3(x, 0, z));
      }
  return out.length ? out : filled(at);
}
function joined(a: Piece, b: Piece): Piece | null {
  const drawn = new Map(a.drawn);
  for (const [k, y] of b.drawn) if (y > (drawn.get(k) ?? 0)) drawn.set(k, y);
  const { corners, tris } = hull([...a.corners, ...b.corners]);
  const had = amount(drawn);
  const solid = tops(tris);
  return amount(solid) - had > Math.min(AIR, MORE * had) + MORE * had
    ? null
    : { corners, drawn, solid };
}

/** Ways to look for what stands out: the corners found are enough to tell the shape by. */
const WAYS = [new Vector3(0, 1, 0)];
for (const up of [0, 0.45, 1, 2.2])
  for (let i = 0; i < 12; i++) {
    const a = ((i + (up === 0.45 || up === 2.2 ? 0.5 : 0)) * Math.PI) / 6;
    WAYS.push(new Vector3(Math.cos(a), up, Math.sin(a)).normalize());
  }

/** What of some shapes is big enough to stop anyone, piece by piece as triangles: no cords or pegs. */
export function bodies(shapes: readonly BufferGeometry[], sink = 0, most = 1): Loose[] {
  return pieces(shapes)
    .map((t): Loose => {
      const cut = below(sink ? t.map((v, i) => (i % 3 === 1 ? v - sink : v)) : t);
      return t.canvas ? Object.assign(cut, { canvas: true }) : cut;
    })
    .filter((t) => t.some((v, i) => i % 3 === 1 && v > 0))
    .filter((t) => breadth(t) * most > THIN);
}

/** What of some shapes stops a body or bears a foot: convex pieces, as `WorldStamp.models` has them. */
export function solidsOf(shapes: readonly BufferGeometry[], sink = 0, most = 1): number[][] {
  let parts: Piece[] = [];
  const all = bodies(shapes, sink, most)
    .map((t) => ({ t, drawn: tops(t) }))
    .sort((a, b) => b.drawn.size - a.drawn.size);
  for (const { t, drawn } of all) {
    const at: Vector3[] = [];
    for (let i = 0; i < t.length; i += 3) at.push(new Vector3(t[i], t[i + 1], t[i + 2]));
    if (parts.some((p) => within(p, drawn))) continue;
    const { corners, tris } = hull(t.canvas || narrow(at) < POLE ? upright(drawn, at) : filled(at));
    const one = { corners, drawn, solid: tops(tris) };
    let found = false;
    for (let i = 0; i < parts.length && !found; i++) {
      const both = joined(parts[i]!, one);
      if (both) [parts[i], found] = [both, true];
    }
    if (!found) parts.push(one);
  }
  // What grew together may now fit with what it did not fit with before.
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < parts.length && !again; i++)
      for (let k = i + 1; k < parts.length && !again; k++) {
        const both = joined(parts[i]!, parts[k]!);
        if (!both) continue;
        parts = [...parts.filter((_, n) => n !== i && n !== k), both];
        again = true;
      }
  }
  return parts
    .filter((p) => !parts.some((o) => o !== p && within(o, p.solid) && !within(p, o.solid)))
    .filter(({ corners }) => narrow(corners) > SHEET)
    .filter(({ corners }) => Math.max(...corners.map((p) => p.y)) * most > FLAT)
    .map(({ corners }) => {
      const kept = new Set(
        WAYS.map((w) => corners.reduce((a, b) => (b.dot(w) > a.dot(w) ? b : a))),
      );
      const out = new Set<string>();
      for (const p of kept) out.add([p.x, p.y, p.z].map(cm).join());
      // Straight down from its outline.
      for (const w of WAYS.slice(1, 13)) {
        const p = corners.reduce((a, b) => (b.dot(w) > a.dot(w) ? b : a));
        out.add([cm(p.x), -SUNK, cm(p.z)].join());
      }
      return [...out].flatMap((s) => s.split(',').map(Number));
    });
}
/** The least it measures across, seen from above (m). */
function narrow(corners: readonly Vector3[]): number {
  let least = Infinity;
  for (let i = 0; i < 96; i++) {
    const [x, z] = [Math.cos((i * Math.PI) / 96), Math.sin((i * Math.PI) / 96)];
    const at = corners.map((p) => p.x * x + p.z * z);
    least = Math.min(least, Math.max(...at) - Math.min(...at));
  }
  return least;
}
const cm = (v: number) => Math.round(v * ROUND) / ROUND + 0;

/** All of it for the stamp: each shape once, and where it stands. Small ones come to nothing. */
export function modelsOf(
  standing: readonly Standing[],
  near: (p: { x: number; z: number }) => boolean,
): Required<Pick<WorldStamp, 'models' | 'placed'>> {
  const models: number[][][] = [];
  const placed: NonNullable<WorldStamp['placed']>[number][] = [];
  const mm = (v: number) => Math.round(v * 1000) / 1000 + 0;
  for (const { shapes, at, sink, pieces } of standing) {
    const here = at.filter(near);
    if (!here.length) continue;
    const model = pieces
      ? pieces.map((p) => p.map(cm))
      : solidsOf(shapes, sink, Math.max(...here.map((o) => o.size)));
    if (!model.length) continue;
    const top = Math.max(...model.flat().filter((_, i) => i % 3 === 1));
    for (const o of here) {
      if (top * o.size <= FLAT) continue;
      const [u, v] = [mm(o.lean?.x ?? 0), mm(o.lean?.z ?? 0)];
      // It tips about its own foot, which is `sink` under the ground: on top that moves it aside.
      const deep = (sink ?? 0) * o.size;
      const [x, z] = [mm(o.x + u * deep), mm(o.z + v * deep)];
      const stood = [models.length, x, z, mm(o.yaw), mm(o.size)] as const;
      placed.push(u || v ? [...stood, u, v] : stood);
    }
    models.push(model);
  }
  return { models, placed };
}
