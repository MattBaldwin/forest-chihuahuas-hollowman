/**
 * pnpm assets:chihuahua — the shared chihuahua (#63): sculpt → mesh → skin → clips → GLB.
 *
 * Original to this project: every shape, key and colour mask is generated here, from no outside
 * source. Three materials, whatever the type: `Coat` (vertex colours are masks: R light points,
 * G dark points, B bare skin, A how open to the sky; the client paints each type's coat from
 * them), `Trim` (nose, claws, teeth, tongue, lid rims, pupils and the collar, in their own
 * colours) and `Eyes`, which glow.
 *
 * Output: `assets-src/core/models/chihuahua.glb`; and `core/textures/fur-detail.png`; then `pnpm assets:optimize`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join as path } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { PNG } from 'pngjs';
import { createIO } from '../optimize';
import { furDetail } from './fur';
import { CLIPS } from './clips';
import { cut, egg, join, limb, mesh, type GridMesh, type Vec3 } from './field';
import { add, solve, STAND } from './rig';
import {
  BOX,
  EAR,
  EYE,
  PIECES,
  SKELETON,
  body,
  earFrame,
  eyeFrame,
  eyeSide,
  eyeUp,
  joint,
  lidBottom,
  lidTop,
  openJaw,
  type Piece,
} from './sculpt';

const BONE = new Map(SKELETON.map((b, i) => [b.name, i]));
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Triangles in the finished coat (the whole animal's budget is 3–5k). */
export const COAT_TRIANGLES = 3560;
export const FRAME_RATE = 30;
export const GAIT_KEYS = 24;

export interface Part {
  points: Vec3[];
  normals: Vec3[];
  indices: number[];
  /** Four bones and weights per vertex. */
  joints: number[];
  weights: number[];
  colors?: number[];
}

/** Bone weights: nearby volumes share a vertex, then the shares are smoothed over the surface. */
function skin(m: GridMesh): Pick<Part, 'joints' | 'weights'> {
  const bones = SKELETON.length;
  const count = m.points.length;
  let w = new Float32Array(count * bones);
  m.points.forEach((p, i) => {
    const ds = PIECES.map((q) => Math.max(0, q.d(...p)));
    const best = Math.min(...ds);
    const local = PIECES[ds.indexOf(best)]!;
    // The head's parts move against each other only at the jaw and ears: keep those crisp.
    const crisp = local.bone === 'Jaw' || local.part === 'muzzle' || local.part === 'head';
    const spread = crisp ? 0.0016 : 0.006;
    const near = new Map<string, number>();
    PIECES.forEach((q, k) => {
      const v = Math.exp(-(ds[k]! - best) / spread);
      if (v > 0.02) near.set(q.bone, Math.max(near.get(q.bone) ?? 0, v));
    });
    // Ear tips fold: hand the outer half to the tip bone.
    for (const tag of ['L', 'R']) {
      const e = near.get(`Ear.${tag}`);
      if (e) {
        const t = step(0.3, 0.7, earFrame(...p)[1]);
        near.set(`Ear.${tag}`, e * (1 - t));
        near.set(`EarTip.${tag}`, e * t);
      }
    }
    let sum = 0;
    for (const v of near.values()) sum += v;
    for (const [b, v] of near) w[i * bones + BONE.get(b)!] = v / sum;
  });
  const next: number[][] = Array.from({ length: count }, () => []);
  for (let k = 0; k < m.indices.length; k += 3)
    for (let e = 0; e < 3; e++) next[m.indices[k + e]!]!.push(m.indices[k + ((e + 1) % 3)]!);
  for (let pass = 0; pass < 9; pass++) {
    const out = new Float32Array(w.length);
    for (let i = 0; i < count; i++) {
      const n = next[i]!;
      for (let b = 0; b < bones; b++) {
        let s = w[i * bones + b]!;
        for (const j of n) s += w[j * bones + b]!;
        out[i * bones + b] = s / (n.length + 1);
      }
    }
    w = out;
  }
  const joints: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i < count; i++) {
    const top = Array.from({ length: bones }, (_, b) => [w[i * bones + b]!, b] as const)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 4);
    const sum = top.reduce((s, t) => s + t[0], 0) || 1;
    for (const [v, b] of top) {
      joints.push(v > 0 ? b : 0);
      weights.push(v / sum);
    }
  }
  return { joints, weights };
}

function nearest(p: Vec3): Piece {
  let best = PIECES[0]!;
  let d = Infinity;
  for (const q of PIECES) {
    const v = q.d(...p);
    if (v < d) [d, best] = [v, q];
  }
  return best;
}

/** The coat's masks at a point: light points, dark points, bare skin, openness. */
function paint(p: Vec3, n: Vec3): [number, number, number, number] {
  const [x, y, z] = p;
  const ax = Math.abs(x);
  const part = nearest(p).part;
  let light: number;
  let dark = 0;
  let bare = 0;
  if (part === 'body') {
    // Cream underneath, up the front of the chest and throat.
    light = Math.max(
      step(-0.35, -0.8, n[1]),
      step(0.25, 0.75, n[2]) * step(0.236, 0.2, y) * step(0.03, 0.016, ax),
      step(0.2, 0.7, n[2]) * step(0.021, 0.012, ax) * 0.9 * step(0.05, 0.08, z),
    );
    // A smoky saddle down the back.
    dark = 0.72 * step(0.3, 0.9, n[1]) * step(0.1, 0.02, z);
  } else if (part === 'leg') {
    light = Math.max(step(0.085, 0.045, y), step(0.3, 0.85, -n[0] * Math.sign(x)) * 0.8);
  } else if (part === 'paw') light = 1;
  else if (part === 'tail') {
    dark = 0.35 * step(0.2, 0.8, n[2]) + 0.8 * step(0.315, 0.335, y);
    light = 0.7 * step(0.1, 0.7, -n[2]) * step(0.32, 0.29, y);
  } else if (part === 'ear') {
    const [w, t, f] = earFrame(ax, y, z);
    const inner = step(-0.1, 0.45, facing(n, x));
    const rim = step(0.55, 0.85, Math.abs(w) / (EAR.width * (1.05 - t * 0.75)));
    bare = inner * (1 - rim) * step(1, 0.75, t) * step(-0.12, 0.05, t);
    dark = (1 - inner) * (0.45 + 0.3 * t) + inner * rim * 0.25 + 0.5 * step(0.8, 1, t);
    light = inner * rim * 0.35 * step(0.6, 0.1, t);
    void f;
  } else {
    // The face: pale muzzle, cheeks and brow spots; dark round the eyes and along the lips.
    const muzzle = step(0.15, 0.168, z) * step(0.295, 0.281, y);
    const cheek = step(0.286, 0.272, y) * step(0.1, 0.125, z);
    const spot =
      step(0.0095, 0.002, Math.hypot(ax - 0.0165, (y - 0.3125) * 1.25)) * step(0.13, 0.145, z);
    light = Math.max(muzzle, cheek * 0.9, spot * 0.85);
    const [u, v, l] = eyeFrame(ax, y, z);
    const ring = Math.hypot(u, v);
    dark = Math.max(
      l > 0 ? 0.9 * step(0.0145, 0.0112, ring) : 0,
      // The bridge of the nose and a smudge up the forehead.
      0.5 * step(0.008, 0.002, ax) * step(0.28, 0.287, y) * step(0.14, 0.16, z),
      0.3 * step(0.014, 0.002, ax) * step(0.305, 0.325, y) * step(0.1, 0.14, z),
    );
    light *= 1 - dark;
    // Inside the mouth.
    const inside = part === 'jaw' ? step(0.3, 0.75, n[1]) : step(-0.6, -0.92, n[1]);
    if (z > 0.135 && y < 0.281 && ax < 0.0125) bare = inside;
    // Black lips where the mouth's edge rolls over.
    const lip = part === 'jaw' ? step(0, 0.35, n[1]) : step(-0.35, -0.7, n[1]);
    const mouth = step(0.142, 0.152, z) * step(0.283, 0.279, y);
    dark = Math.max(dark, lip * mouth * (1 - bare));
    light *= (1 - bare) * (1 - lip * mouth);
  }
  // Openness: how quickly the surface around falls away.
  let open = 1;
  for (const h of [0.004, 0.01, 0.022]) {
    const d = body(x + n[0] * h, y + n[1] * h, z + n[2] * h);
    open = Math.min(open, 0.3 + 0.7 * clamp(d / (h * 0.8)));
  }
  return [clamp(light), clamp(dark), clamp(bare), open];
}
/** How far an ear's surface looks out of the opening. */
function facing(n: Vec3, x: number): number {
  const s = Math.sign(x) || 1;
  const e = 0.001;
  const at = (k: number) =>
    earFrame(s * n[0] * k + EAR.base[0], n[1] * k + EAR.base[1], n[2] * k + EAR.base[2]);
  return (at(e)[2] - at(0)[2]) / e;
}

/** Fewer triangles, spending more of them on the face. */
async function reduce(part: Part, triangles: number, face = 1): Promise<Part> {
  await MeshoptSimplifier.ready;
  const n = part.points.length;
  const c: Vec3 = [0, 0.29, 0.13];
  const pos = new Float32Array(
    part.points.flatMap((p) => {
      const near = step(0.22, 0.26, p[1]) * step(0.03, 0.07, p[2]);
      const k = 1 + (face - 1) * near;
      return p.map((v, a) => c[a]! + (v - c[a]!) * k);
    }),
  );
  const colors = part.colors;
  const stride = colors ? 7 : 3;
  const att = new Float32Array(n * stride);
  for (let i = 0; i < n; i++) {
    att.set(part.normals[i]!, i * stride);
    if (colors) att.set(colors.slice(i * 4, i * 4 + 4), i * stride + 3);
  }
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(part.indices),
    pos,
    3,
    att,
    stride,
    colors ? [0.5, 0.5, 0.5, 0.22, 0.3, 0.22, 0.03] : [0.3, 0.3, 0.3],
    null,
    triangles * 3,
    1,
    ['Prune'],
  );
  return pick(part, [...kept]);
}
/** Keep only the vertices some triangle uses. */
function pick(part: Part, indices: number[]): Part {
  const to = new Map<number, number>();
  const out: Part = { points: [], normals: [], indices: [], joints: [], weights: [] };
  if (part.colors) out.colors = [];
  for (const i of indices) {
    let j = to.get(i);
    if (j === undefined) {
      j = out.points.push(part.points[i]!) - 1;
      to.set(i, j);
      out.normals.push(part.normals[i]!);
      out.joints.push(...part.joints.slice(i * 4, i * 4 + 4));
      out.weights.push(...part.weights.slice(i * 4, i * 4 + 4));
      if (part.colors) out.colors!.push(...part.colors.slice(i * 4, i * 4 + 4));
    }
    out.indices.push(j);
  }
  return out;
}
function merge(parts: readonly Part[]): Part {
  const out: Part = { points: [], normals: [], indices: [], joints: [], weights: [], colors: [] };
  for (const p of parts) {
    const base = out.points.length;
    // One push per item: a spread of a large mesh overflows the stack.
    for (const v of p.points) out.points.push(v);
    for (const v of p.normals) out.normals.push(v);
    for (const v of p.indices) out.indices.push(v + base);
    for (const v of p.joints) out.joints.push(v);
    for (const v of p.weights) out.weights.push(v);
    for (const v of p.colors!) out.colors!.push(v);
  }
  return out;
}

/** Trim colours, linear. */
const C = {
  nose: [0.016, 0.012, 0.012],
  rim: [0.012, 0.009, 0.008],
  pupil: [0.004, 0.003, 0.003],
  claw: [0.03, 0.024, 0.02],
  tooth: [0.72, 0.66, 0.52],
  tongue: [0.42, 0.12, 0.11],
  strap: [0.085, 0.036, 0.016],
  edge: [0.03, 0.014, 0.008],
  metal: [0.46, 0.33, 0.15],
} as const satisfies Record<string, Vec3>;
type Shape = { points: Vec3[]; normals: Vec3[]; indices: number[] };
function rigid(s: Shape, bone: string, color: Vec3 | ((i: number) => Vec3)): Part {
  const n = s.points.length;
  return {
    ...s,
    joints: Array.from({ length: n }, () => [BONE.get(bone)!, 0, 0, 0]).flat(),
    weights: Array.from({ length: n }, () => [1, 0, 0, 0]).flat(),
    colors: Array.from({ length: n }, (_, i) => [
      ...(typeof color === 'function' ? color(i) : color),
      1,
    ]).flat(),
  };
}
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const mirror = (s: Shape): Shape => ({
  points: s.points.map((p) => [-p[0], p[1], p[2]]),
  normals: s.normals.map((p) => [-p[0], p[1], p[2]]),
  indices: s.indices.map((_, i) => s.indices[i - (i % 3) + [0, 2, 1][i % 3]!]!),
});
/** A round bar through points, closed or tapering to its last point. */
function tube(
  line: readonly Vec3[],
  r: (i: number) => number,
  sides: number,
  closed = false,
): Shape {
  const out: Shape = { points: [], normals: [], indices: [] };
  const n = line.length;
  for (let i = 0; i < n; i++) {
    const a = line[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!;
    const b = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
    const t = unit(add(b, a, -1));
    const u = unit(cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t));
    const v = cross(t, u);
    for (let k = 0; k < sides; k++) {
      const g = (k / sides) * Math.PI * 2;
      const d = add([u[0] * Math.cos(g), u[1] * Math.cos(g), u[2] * Math.cos(g)], v, Math.sin(g));
      out.points.push(add(line[i]!, d, r(i)));
      out.normals.push(d);
    }
  }
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let k = 0; k < sides; k++) {
      const [a, b] = [i * sides + k, i * sides + ((k + 1) % sides)];
      const [c, d] = [((i + 1) % n) * sides + k, ((i + 1) % n) * sides + ((k + 1) % sides)];
      out.indices.push(a, b, c, b, d, c);
    }
  return out;
}
/** Part of a ball: from its pole out to `angle`, `rings` by `sides`. */
function cap(c: Vec3, pole: Vec3, r: number, angle: number, rings: number, sides: number): Shape {
  const u = unit(cross(Math.abs(pole[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], pole));
  const v = cross(pole, u);
  const out: Shape = { points: [add(c, pole, r)], normals: [pole], indices: [] };
  for (let i = 1; i <= rings; i++)
    for (let k = 0; k < sides; k++) {
      const [a, g] = [(i / rings) * angle, (k / sides) * Math.PI * 2];
      const s = Math.sin(a);
      const d: Vec3 = add(
        add(
          [pole[0] * Math.cos(a), pole[1] * Math.cos(a), pole[2] * Math.cos(a)],
          u,
          s * Math.cos(g),
        ),
        v,
        s * Math.sin(g),
      );
      out.points.push(add(c, d, r));
      out.normals.push(d);
    }
  for (let k = 0; k < sides; k++) out.indices.push(0, 1 + k, 1 + ((k + 1) % sides));
  for (let i = 0; i + 1 < rings; i++)
    for (let k = 0; k < sides; k++) {
      const [a, b] = [1 + i * sides + k, 1 + i * sides + ((k + 1) % sides)];
      out.indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  return out;
}
const eyeAt = (u: number, v: number, r: number): Vec3 => {
  const l = Math.sqrt(Math.max(0, r * r - u * u - v * v));
  return add(add(add(EYE.at, eyeSide, u), eyeUp, v), EYE.look, l);
};
/** The corners of the eye: where the two lid lines meet. */
export function eyeCorners(): [number, number] {
  const gap = (u: number) => lidTop(u) - lidBottom(u);
  const find = (s: 1 | -1) => {
    let u = 0;
    while (gap(u) > 0 && Math.abs(u) < EYE.r) u += s * 0.00005;
    return u;
  };
  return [find(-1), find(1)];
}
function trim(): Part[] {
  const parts: Part[] = [];
  const both = (s: Shape, bone: string, color: Vec3) => {
    parts.push(rigid(s, `${bone}.L`, color), rigid(mirror(s), `${bone}.R`, color));
  };
  const head = (s: Shape, color: Vec3) =>
    parts.push(rigid(s, 'Head', color), rigid(mirror(s), 'Head', color));
  // Lid rims: a dark line along the opening, which also hides the coat's cut edge.
  const [u0, u1] = eyeCorners();
  const n = 8;
  const loop: Vec3[] = [];
  const rimR = EYE.r + 0.0016;
  for (let i = 0; i < n; i++) {
    const u = u0 + ((u1 - u0) * (1 - Math.cos((i / (n - 1)) * Math.PI))) / 2;
    loop.push(eyeAt(u, lidTop(u), rimR));
  }
  for (let i = n - 2; i > 0; i--) {
    const u = u0 + ((u1 - u0) * (1 - Math.cos((i / (n - 1)) * Math.PI))) / 2;
    loop.push(eyeAt(u, lidBottom(u), rimR));
  }
  head(
    tube(loop, () => 0.00125, 4, true),
    C.rim,
  );
  // Pupils ride just over the glow.
  const look = unit(add(EYE.look, eyeUp, -0.08));
  head(cap(EYE.at, look, EYE.r + 0.00025, 0.36, 1, 12), C.pupil);
  // Nose leather.
  const nose = (x: number, y: number, z: number) => {
    let d = join(
      egg([0, 0.2845, 0.1835], [0.0072, 0.0052, 0.0052])(x, y, z),
      egg([0, 0.2805, 0.1845], [0.0034, 0.0042, 0.0036])(x, y, z),
      0.003,
    );
    const ax = Math.abs(x);
    d = cut(
      d,
      limb([0.0032, 0.2832, 0.1895], [0.0068, 0.283, 0.1855], 0.0013, 0.0011)(ax, y, z),
      0.001,
    );
    return d;
  };
  const g = mesh(nose, [-0.01, 0.273, 0.176], [0.01, 0.293, 0.192], 0.0007);
  noses.push(rigid(g, 'Head', C.nose));
  // Teeth: long canines, a row of small ones between and behind.
  const tooth = (at: Vec3, to: Vec3, r: number) =>
    tube([at, add(at, add(to, at, -1), 0.55), to], (i) => [r, r * 0.72, 0][i]!, 4);
  const up = (x: number, z: number, l: number, r: number) =>
    head(tooth([x, 0.2745, z], [x * 1.04, 0.2745 - l, z + l * 0.12], r), C.tooth);
  up(0.0072, 0.1775, 0.0088, 0.0018);
  up(0.0026, 0.1815, 0.0034, 0.0011);
  up(0.0098, 0.169, 0.0036, 0.0013);
  up(0.0108, 0.162, 0.0042, 0.0016);
  const down = (x: number, z: number, l: number, r: number) => {
    const a = openJaw([x, 0.2712, z]);
    const b = openJaw([x * 1.03, 0.2712 + l, z + l * 0.1]);
    for (const s of [tooth(a, b, r)])
      parts.push(rigid(s, 'Jaw', C.tooth), rigid(mirror(s), 'Jaw', C.tooth));
  };
  down(0.0056, 0.1765, 0.0074, 0.0016);
  down(0.002, 0.179, 0.003, 0.001);
  down(0.0072, 0.166, 0.0034, 0.0014);
  // The tongue lies in the jaw.
  const lick = cap(openJaw([0, 0.2695, 0.158]), [0, 1, 0], 1, Math.PI * 0.55, 3, 8);
  const c = openJaw([0, 0.27, 0.159]);
  const flat: Shape = {
    points: lick.normals.map((d) => {
      const q: Vec3 = [d[0] * 0.0066, d[1] * 0.0036, d[2] * 0.0165];
      const r = openJaw(add(joint('Jaw'), q));
      return add(add(c, r), joint('Jaw'), -1);
    }),
    normals: lick.normals,
    indices: lick.indices,
  };
  parts.push(rigid(flat, 'Jaw', C.tongue));
  // Claws.
  for (const [bone, foot] of [
    ['Paw', STAND.FL],
    ['Hock', STAND.HL],
  ] as const) {
    const z = bone === 'Paw' ? 0.081 : -0.097;
    for (const o of [-0.0108, -0.0038, 0.0038, 0.0108]) {
      const tip = z + 0.0135 - Math.abs(o) * 0.42 + 0.0078;
      both(
        tube(
          [
            [foot[0] + o, 0.0078, tip - 0.002],
            [foot[0] + o, 0.0062, tip + 0.0026],
            [foot[0] + o, 0.0022, tip + 0.0042],
          ],
          (i) => [0.0016, 0.0013, 0.0002][i]!,
          3,
        ),
        bone,
        C.claw,
      );
    }
  }
  return parts;
}
const noses: Part[] = [];

/** The collar: a strap laid on the neck all the way round, stitched edges and a brass tag. */
function collar(): Part[] {
  const mid: Vec3 = [0, 0.2405, 0.094];
  const axis = unit([0, 0.86, 0.5]);
  const front = unit(cross([1, 0, 0], axis));
  const right: Vec3 = [1, 0, 0];
  const around = 22;
  const half = 0.0052;
  // Across the strap: tucked edge, stitched border, face, border, tucked edge.
  const profile: [number, number, Vec3][] = [
    [-half, -0.0012, C.edge],
    [-half, 0.0018, C.edge],
    [-half * 0.72, 0.0027, C.strap],
    [half * 0.72, 0.0027, C.strap],
    [half, 0.0018, C.edge],
    [half, -0.0012, C.edge],
  ];
  const out: Shape = { points: [], normals: [], indices: [] };
  const colors: Vec3[] = [];
  let low: Vec3 = mid;
  for (let i = 0; i < around; i++) {
    const g = (i / around) * Math.PI * 2;
    const d = add([right[0] * Math.sin(g), 0, 0], front, Math.cos(g));
    // Out from inside the neck until the coat's surface (the strap bridges any dip).
    let r = 0.012;
    for (const lift of [-half * 0.6, 0, half * 0.6]) {
      let q = 0.012;
      for (let k = 0; k < 40; k++) {
        const v = body(...add(add(mid, axis, lift), d, q));
        if (v > -0.00005) break;
        q -= v * 0.9;
      }
      r = Math.max(r, q);
    }
    if (i === 0) low = add(add(mid, d, r + 0.0032), axis, -half * 0.5);
    for (const [a, h, c] of profile) {
      out.points.push(add(add(mid, axis, a), d, r + h));
      out.normals.push(unit(add(d, axis, (a / half) * 0.7)));
      colors.push(c);
    }
  }
  const m = profile.length;
  for (let i = 0; i < around; i++)
    for (let k = 0; k + 1 < m; k++) {
      const [a, b] = [i * m + k, ((i + 1) % around) * m + k];
      out.indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const strap = rigid(out, 'Neck', (i) => colors[i]!);
  const down = unit([0, -1, 0.12]);
  const ringAt = add(low, down, 0.0036);
  const ring = tube(
    Array.from({ length: 8 }, (_, i): Vec3 => {
      const g = (i / 8) * Math.PI * 2;
      return add(add(ringAt, down, Math.cos(g) * 0.0036), [1, 0, 0], Math.sin(g) * 0.0036);
    }),
    () => 0.0008,
    3,
    true,
  );
  const tagAt = add(ringAt, down, 0.0085);
  const tag = coin(tagAt, unit([0, 0.12, 1]), 0.0058, 0.0009);
  return [strap, rigid(ring, 'Neck', C.metal), rigid(tag, 'Neck', C.metal)];
}
/** A disc with a rounded edge, both faces. */
function coin(c: Vec3, face: Vec3, r: number, h: number): Shape {
  const u: Vec3 = [1, 0, 0];
  const v = cross(face, u);
  const out: Shape = { points: [], normals: [], indices: [] };
  const sides = 14;
  for (const s of [1, -1]) {
    const base = out.points.length;
    const n: Vec3 = [face[0] * s, face[1] * s, face[2] * s];
    out.points.push(add(c, n, h));
    out.normals.push(n);
    for (const [q, k] of [
      [0.82, 1],
      [1, 0],
    ] as const)
      for (let i = 0; i < sides; i++) {
        const g = (i / sides) * Math.PI * 2;
        const d = add([u[0] * Math.cos(g), 0, 0], v, Math.sin(g));
        out.points.push(add(add(c, d, r * q), n, h * k));
        out.normals.push(unit(add(d, n, k * 2)));
      }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const tri = (a: number, b: number, e: number) =>
        out.indices.push(base + a, base + (s > 0 ? b : e), base + (s > 0 ? e : b));
      tri(0, 1 + i, 1 + j);
      tri(1 + i, 1 + sides + i, 1 + j);
      tri(1 + j, 1 + sides + i, 1 + sides + j);
    }
  }
  return out;
}
/** Upper lids: a shell inside the socket's rim, rolled up out of sight until the eye shuts. */
function lids(): Part[] {
  const back = 0.98;
  // Its pole looks up and back; turning about the eye's side axis brings it over the front.
  const pole = unit(
    add(
      [eyeUp[0] * Math.sin(1.55), eyeUp[1] * Math.sin(1.55), eyeUp[2] * Math.sin(1.55)],
      EYE.look,
      Math.cos(1.55),
    ),
  );
  const s = cap(EYE.at, pole, EYE.r + 0.0007, back, 3, 12);
  const masks: Vec3 = [0.1, 0.18, 0];
  return [rigid(s, 'Lid.L', masks), rigid(mirror(s), 'Lid.R', masks)];
}

export interface Chihuahua {
  coat: Part;
  trim: Part;
  eyes: Part;
}
export async function sculpt(cell = 0.0015): Promise<Chihuahua> {
  const m = mesh(body, ...BOX, cell);
  const colors = m.points.flatMap((p, i) => paint(p, m.normals[i]!));
  const coat = await reduce({ ...m, ...skin(m), colors }, COAT_TRIANGLES, 1.7);
  noses.length = 0;
  const small = trim();
  const nose = await reduce(noses[0]!, 130);
  const ball = cap(EYE.at, EYE.look, EYE.r, 1.25, 3, 14);
  return {
    coat: merge([coat, ...lids()]),
    trim: merge([...small, nose, ...collar()]),
    eyes: merge([rigid(ball, 'Head', [1, 1, 1]), rigid(mirror(ball), 'Head', [1, 1, 1])]),
  };
}

/** The finished animal as a glTF document. */
export async function chihuahuaDocument(parts: Chihuahua): Promise<Document> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const nodes = SKELETON.map((b) => {
    const p = b.parent ? joint(b.parent) : ([0, 0, 0] as Vec3);
    return doc.createNode(b.name).setTranslation(add(b.at, p, -1) as [number, number, number]);
  });
  SKELETON.forEach((b, i) => b.parent && nodes[BONE.get(b.parent)!]!.addChild(nodes[i]!));
  const ibm = SKELETON.flatMap((b) => [
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    -b.at[0],
    -b.at[1],
    -b.at[2],
    1,
  ]);
  const rig = doc
    .createSkin('Chihuahua')
    .setSkeleton(nodes[0]!)
    .setInverseBindMatrices(
      doc.createAccessor().setType('MAT4').setArray(new Float32Array(ibm)).setBuffer(buffer),
    );
  for (const n of nodes) rig.addJoint(n);
  const top = doc.createNode('Chihuahua').addChild(nodes[0]!);
  const looks = { coat: 0.72, trim: 0.32, eyes: 0.12 };
  for (const [key, part] of Object.entries(parts) as [keyof Chihuahua, Part][]) {
    const name = key[0]!.toUpperCase() + key.slice(1);
    const acc = (
      type: 'VEC3' | 'VEC4' | 'SCALAR',
      array: Float32Array | Uint8Array | Uint16Array,
      norm = false,
    ) => doc.createAccessor().setType(type).setArray(array).setNormalized(norm).setBuffer(buffer);
    const prim = doc
      .createPrimitive()
      .setMaterial(doc.createMaterial(name).setRoughnessFactor(looks[key]).setMetallicFactor(0))
      .setIndices(acc('SCALAR', new Uint16Array(part.indices)))
      .setAttribute('POSITION', acc('VEC3', new Float32Array(part.points.flat())))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(part.normals.flat())))
      .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(part.joints)))
      .setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(part.weights)));
    if (key !== 'eyes')
      prim.setAttribute(
        'COLOR_0',
        acc('VEC4', new Uint16Array(part.colors!.map((c) => Math.round(clamp(c) * 65535))), true),
      );
    top.addChild(
      doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setSkin(rig),
    );
  }
  for (const clip of CLIPS) {
    // A stride is over in a few frames: gaits get enough keys to keep their feet on the ground.
    const frames = Math.max(clip.speed ? GAIT_KEYS : 0, Math.round(clip.seconds * FRAME_RATE));
    const times = Float32Array.from({ length: frames + 1 }, (_, i) => (i / frames) * clip.seconds);
    const solved = Array.from(times, (t) => solve(clip.at(t)));
    const anim = doc.createAnimation(clip.name);
    const input = doc.createAccessor().setType('SCALAR').setArray(times).setBuffer(buffer);
    const track = (
      bone: string,
      kind: 'rotation' | 'translation',
      type: 'VEC4' | 'VEC3',
      values: number[],
    ) => {
      const sampler = doc
        .createAnimationSampler()
        .setInput(input)
        .setOutput(
          doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer),
        );
      anim
        .addSampler(sampler)
        .addChannel(
          doc
            .createAnimationChannel()
            .setTargetNode(nodes[BONE.get(bone)!]!)
            .setTargetPath(kind)
            .setSampler(sampler),
        );
    };
    for (const b of SKELETON) {
      let last = [0, 0, 0, 1];
      const values = solved.flatMap((f) => {
        let v = [...f.rotations.get(b.name)!];
        // The short way round between keys.
        if (v.reduce((s, x, i) => s + x * last[i]!, 0) < 0) v = v.map((x) => -x);
        last = v;
        return v;
      });
      track(b.name, 'rotation', 'VEC4', values);
    }
    track(
      'Root',
      'translation',
      'VEC3',
      solved.flatMap((f) => [...f.root]),
    );
    track(
      'Hips',
      'translation',
      'VEC3',
      solved.flatMap((f) => [...f.hips]),
    );
  }
  doc.getRoot().setDefaultScene(doc.createScene('Chihuahua').addChild(top));
  return doc;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const parts = await sculpt();
  for (const [k, p] of Object.entries(parts) as [string, Part][])
    console.log(`${k.padEnd(5)} ${p.indices.length / 3} triangles, ${p.points.length} vertices`);
  const out = fileURLToPath(new URL('../../../../assets-src/core/models/', import.meta.url));
  await mkdir(out, { recursive: true });
  const io = await createIO();
  await writeFile(path(out, 'chihuahua.glb'), await io.writeBinary(await chihuahuaDocument(parts)));
  const fur = furDetail();
  const png = new PNG({ width: fur.width, height: fur.height });
  png.data = Buffer.from(fur.data);
  await mkdir(path(out, '../textures'), { recursive: true });
  await writeFile(path(out, '../textures/fur-detail.png'), PNG.sync.write(png));
  console.log(
    'Now run: pnpm assets:optimize --only chihuahua, --only fur-detail, and the client assets:manifest',
  );
}
