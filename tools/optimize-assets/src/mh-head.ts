/**
 * The base head for the player faces (issue #151): the head of MakeHuman's `hm08` base mesh
 * (CC0, `pnpm assets:fetch` puts it in `assets-src/.sources/makehuman/base.obj`). It has the
 * facial anatomy the Quaternius heads lack: lips with corners and a closed mouth line, a nose
 * with a bridge, tip and nostrils, eyelids that wrap the eyeballs, a smooth jaw, real ears.
 *
 * This module only reads and prepares it, in MakeHuman's own units (decimetres, y up, z forward):
 *
 * - `parseObj` reads vertices and the faces of each group.
 * - `loadBaseHead` keeps the body's faces above the neck, triangulated, and the two eye helpers
 *   (spheres, so the eyeballs sit exactly in the lids). Faces nobody can see are dropped: the
 *   mouth bag and throat, the nasal cavity, the socket behind the eyeballs.
 *
 * `head-sculpt.ts` fits the result onto each body's own head (see `fitBaseHead`).
 */
import type { Vec3 } from './smooth-mesh';

export interface ObjMesh {
  positions: Float32Array;
  /** Faces (vertex indices, any arity) of each `g` group, in file order. */
  groups: Map<string, number[][]>;
}

export function parseObj(text: string): ObjMesh {
  const positions: number[] = [];
  const groups = new Map<string, number[][]>();
  let group = '';
  for (const line of text.split('\n')) {
    if (line.startsWith('v ')) {
      const [, x, y, z] = line.trim().split(/\s+/);
      positions.push(Number(x), Number(y), Number(z));
    } else if (line.startsWith('g ')) {
      group = line.slice(2).trim();
    } else if (line.startsWith('f ')) {
      const face = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((t) => Number(t.split('/')[0]) - 1);
      const list = groups.get(group) ?? [];
      list.push(face);
      groups.set(group, list);
    }
  }
  return { positions: Float32Array.from(positions), groups };
}

/** A sphere (an eyeball). */
export interface Sphere {
  center: Vec3;
  r: number;
}

export interface BaseHead {
  positions: Float32Array;
  indices: Uint32Array;
  /** Right (x < 0) eye first, then left: the order `head-sculpt.ts` uses. */
  eyes: [Sphere, Sphere];
}

/**
 * Landmarks of the hm08 head (MakeHuman units), read off the mesh: where the neck is cut, the
 * face (the part whose shape is kept as it is), the ears (kept too: thin, so a fit would fold
 * them), the mouth, the cheeks and the brows.
 */
export const HM08 = {
  /**
   * The neck is cut here, above the shoulders, and its open ring extruded straight down in
   * `neckRings` steps of `neckStep`: a clean column that the fit wraps onto the body's own neck
   * and runs down into the collar (the head-sculpt trims it there).
   */
  neckCut: 6.05,
  neckRings: 5,
  neckStep: 0.12,
  /** `inner`: how deep the inside of the lips reaches (z) before the mouth bag. */
  mouth: { center: [0, 6.625, 1.5] as Vec3, halfWidth: 0.25, inner: 1.3 },
  /** Cheekbone centres (left; mirrored). */
  cheek: [0.42, 6.95, 1.25] as Vec3,
  /** Brow path (left; mirrored), inner end first, on the brow ridge. */
  brow: [
    [0.07, 7.47, 1.47],
    [0.19, 7.52, 1.46],
    [0.32, 7.55, 1.41],
    [0.45, 7.54, 1.31],
    [0.57, 7.49, 1.17],
  ] as Vec3[],
} as const;

/**
 * A soft local deformation, like a sculpting brush: inside `radius` of `center`, points scale
 * away from it by `scale` and shift by `move`, fading out smoothly to nothing at the radius.
 */
export interface Warp {
  center: Vec3;
  radius: number;
  scale: number;
  move?: Vec3;
}

export function applyWarps(p: Vec3, warps: readonly Warp[]): Vec3 {
  let q = p;
  for (const w of warps) {
    const d = len(sub(q, w.center)) / w.radius;
    if (d >= 1) continue;
    const f = (1 - d * d) ** 2;
    q = add(q, scale(add(scale(sub(q, w.center), w.scale - 1), w.move ?? [0, 0, 0]), f));
  }
  return q;
}

/**
 * The stylization (agent's choice, toward the art direction's modern stylized look rather than
 * a realistic scan): larger eyes, a slightly smaller nose, and a shorter mid-face (the mouth and
 * chin lifted toward the nose). Mirrored warps for the eyes.
 */
export const HM08_STYLE: readonly Warp[] = [
  ...[-1, 1].map((side) => ({
    center: [0.3078 * side, 7.284, 1.245] as Vec3,
    radius: 0.42,
    scale: 1.16,
  })),
  { center: [0, 6.95, 1.6], radius: 0.3, scale: 0.9 },
  { center: [0, 6.45, 1.35], radius: 0.6, scale: 1, move: [0, 0.05, 0] },
];

/** Both sides of a warp centred off the middle (`center` on the left, x > 0). */
const mirrored = (w: Warp): Warp[] =>
  [-1, 1].map((side) => ({
    ...w,
    center: [w.center[0] * side, w.center[1], w.center[2]] as Vec3,
    move: w.move && ([w.move[0] * side, w.move[1], w.move[2]] as Vec3),
  }));

/**
 * The body frames' faces (agent's choice; MakeHuman's own gender targets are not in its source
 * repository): on top of the shared stylization, a heavier brow ridge, nose, jaw and chin for the
 * masculine frame; larger eyes, fuller lips and a smaller nose, jaw and chin for the feminine one.
 * Each source head's own skull and jaw line still shape it further in the fit.
 */
export const HM08_FRAMES = {
  masculine: [
    { center: [0, 7.5, 1.4], radius: 0.55, scale: 1, move: [0, 0, 0.035] },
    { center: [0, 6.95, 1.6], radius: 0.3, scale: 1.08 },
    ...mirrored({ center: [0.45, 6.3, 0.95], radius: 0.42, scale: 1, move: [0.04, -0.015, 0] }),
    { center: [0, 6.18, 1.35], radius: 0.32, scale: 1.04, move: [0, -0.02, 0.025] },
  ],
  feminine: [
    ...[-1, 1].map((side) => ({
      center: [0.3078 * side, 7.284, 1.245] as Vec3,
      radius: 0.38,
      scale: 1.06,
    })),
    { center: [0, 6.95, 1.6], radius: 0.28, scale: 0.94 },
    { center: [0, 6.63, 1.45], radius: 0.22, scale: 1.08, move: [0, 0, 0.01] },
    ...mirrored({ center: [0.45, 6.3, 0.95], radius: 0.45, scale: 1, move: [-0.06, 0.02, 0] }),
    { center: [0, 6.2, 1.35], radius: 0.3, scale: 0.88 },
  ],
} satisfies Record<string, Warp[]>;

export type FaceFrame = keyof typeof HM08_FRAMES;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a: Vec3): Vec3 => scale(a, 1 / (len(a) || 1));
const at = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];

/** A sphere through a helper's vertices: their centroid, and their mean distance from it. */
function sphereOf(positions: Float32Array, faces: readonly number[][]): Sphere {
  const ids = [...new Set(faces.flat())];
  const c = scale(
    ids.reduce<Vec3>((s, i) => add(s, at(positions, i)), [0, 0, 0]),
    1 / ids.length,
  );
  const r = ids.reduce((s, i) => s + len(sub(at(positions, i), c)), 0) / ids.length;
  return { center: c, r };
}

/** Faces to triangles (fans), keeping only those `keep` accepts, with compacted vertices. */
function triangulate(
  positions: Float32Array,
  faces: readonly number[][],
  keep: (face: readonly number[]) => boolean,
): { positions: Float32Array; indices: Uint32Array } {
  const remap = new Map<number, number>();
  const out: number[] = [];
  const indices: number[] = [];
  const id = (v: number) => {
    let i = remap.get(v);
    if (i === undefined) {
      i = out.length / 3;
      remap.set(v, i);
      out.push(...at(positions, v));
    }
    return i;
  };
  for (const f of faces) {
    if (!keep(f)) continue;
    for (let k = 1; k + 1 < f.length; k++) indices.push(id(f[0]!), id(f[k]!), id(f[k + 1]!));
  }
  return { positions: Float32Array.from(out), indices: Uint32Array.from(indices) };
}

/** Fixed ray directions around +z: the pole, then rings at 30° and 60°. */
const HEMISPHERE: Vec3[] = (() => {
  const dirs: Vec3[] = [[0, 0, 1]];
  for (const [tilt, count] of [
    [Math.PI / 6, 6],
    [Math.PI / 3, 10],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      dirs.push([Math.sin(tilt) * Math.cos(a), Math.sin(tilt) * Math.sin(a), Math.cos(tilt)]);
    }
  }
  return dirs;
})();

/**
 * Drop the triangles no camera can see: a triangle stays if any ray from it, over the
 * hemisphere around its normal, leaves the head without hitting the surface or an occluder
 * (the eyeballs). Rays march an occupancy grid of `cell`-sized voxels.
 */
export function cullHidden(
  soup: { positions: Float32Array; indices: Uint32Array },
  occluders: readonly Sphere[],
  cell: number,
  /** Triangles (by centroid) kept whatever the rays say. */
  always: (centroid: Vec3) => boolean = () => false,
): Uint32Array {
  const { positions, indices } = soup;
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, positions[i + a]! - 2 * cell);
      hi[a] = Math.max(hi[a]!, positions[i + a]! + 2 * cell);
    }
  }
  const dims = [0, 1, 2].map((a) => Math.ceil((hi[a]! - lo[a]!) / cell) + 1) as Vec3;
  const occ = new Uint8Array(dims[0] * dims[1] * dims[2]);
  const cellOf = (p: Vec3) => [0, 1, 2].map((a) => Math.floor((p[a]! - lo[a]!) / cell)) as Vec3;
  const inside = (c: Vec3) => c.every((v, a) => v >= 0 && v < dims[a]!);
  const key = (c: Vec3) => c[0] + dims[0] * (c[1] + dims[1] * c[2]);
  // Rasterize each triangle by sampling it at half-cell spacing.
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(positions, indices[t + k]!)) as [Vec3, Vec3, Vec3];
    const steps = Math.ceil(Math.max(len(sub(b, a)), len(sub(c, a)), len(sub(c, b))) / (cell / 2));
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        const p = add(a, add(scale(sub(b, a), i / steps), scale(sub(c, a), j / steps)));
        occ[key(cellOf(p))] = 1;
      }
    }
  }
  for (const { center, r } of occluders) {
    const c0 = cellOf(sub(center, [r, r, r]));
    const c1 = cellOf(add(center, [r, r, r]));
    for (let k = c0[2]; k <= c1[2]; k++) {
      for (let j = c0[1]; j <= c1[1]; j++) {
        for (let i = c0[0]; i <= c1[0]; i++) {
          const p: Vec3 = [
            lo[0] + (i + 0.5) * cell,
            lo[1] + (j + 0.5) * cell,
            lo[2] + (k + 0.5) * cell,
          ];
          if (len(sub(p, center)) <= r && inside([i, j, k])) occ[key([i, j, k])] = 1;
        }
      }
    }
  }
  const escapes = (from: Vec3, dir: Vec3) => {
    const start = cellOf(from);
    for (let s = 0; ; s++) {
      const p = add(from, scale(dir, s * cell * 0.5));
      const c = cellOf(p);
      if (!inside(c)) return true;
      // The triangle's own cells (and their immediate neighbours) never block it.
      if (Math.max(...c.map((v, a) => Math.abs(v - start[a]!))) <= 1) continue;
      if (occ[key(c)]) return false;
    }
  };
  const kept: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(positions, indices[t + k]!)) as [Vec3, Vec3, Vec3];
    const n = norm(cross(sub(b, a), sub(c, a)));
    const centroid = scale(add(a, add(b, c)), 1 / 3);
    if (always(centroid)) {
      kept.push(indices[t]!, indices[t + 1]!, indices[t + 2]!);
      continue;
    }
    // A frame around the normal for the hemisphere directions.
    const u = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n));
    const v = cross(n, u);
    const from = add(centroid, scale(n, cell * 0.5));
    const seen = HEMISPHERE.some((d) =>
      escapes(from, norm(add(add(scale(u, d[0]), scale(v, d[1])), scale(n, d[2])))),
    );
    if (seen) kept.push(indices[t]!, indices[t + 1]!, indices[t + 2]!);
  }
  return Uint32Array.from(kept);
}

/** Merge vertices closer than `eps` (the OBJ has none, but culling can leave strays unused). */
function compactSoup(positions: Float32Array, indices: Uint32Array) {
  const remap = new Map<number, number>();
  const out: number[] = [];
  const idx = new Uint32Array(indices.length);
  indices.forEach((v, i) => {
    let id = remap.get(v);
    if (id === undefined) {
      id = out.length / 3;
      remap.set(v, id);
      out.push(...at(positions, v));
    }
    idx[i] = id;
  });
  return { positions: Float32Array.from(out), indices: idx };
}

/**
 * Extrude a mesh's open edges straight down (−y) in `rings` steps of `step`. Each new quad faces
 * the same way as the triangle above it.
 */
export function extrudeNeck(
  soup: { positions: Float32Array; indices: Uint32Array },
  rings: number,
  step: number,
): { positions: Float32Array; indices: Uint32Array } {
  const uses = new Map<string, number>();
  const directed: [number, number][] = [];
  const { indices } = soup;
  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[t + k]!;
      const b = indices[t + ((k + 1) % 3)]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
      directed.push([a, b]);
    }
  }
  const open = directed.filter(([a, b]) => uses.get(a < b ? `${a},${b}` : `${b},${a}`) === 1);
  const positions = Array.from(soup.positions);
  const out = Array.from(indices);
  // ring[r] maps an original rim vertex to its copy r steps down (r = 0: itself).
  const ring = new Map<number, number>();
  const copy = (v: number, r: number) => {
    if (r === 0) return v;
    const key = v * (rings + 1) + r;
    let id = ring.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      ring.set(key, id);
      positions.push(
        soup.positions[v * 3]!,
        soup.positions[v * 3 + 1]! - r * step,
        soup.positions[v * 3 + 2]!,
      );
    }
    return id;
  };
  for (const [a, b] of open) {
    for (let r = 0; r < rings; r++) {
      const [a0, b0, a1, b1] = [copy(a, r), copy(b, r), copy(a, r + 1), copy(b, r + 1)];
      out.push(b0, a0, a1, b0, a1, b1);
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(out) };
}

/** Just inside the lips, around the mouth line. */
const inMouthLine = ([x, y, z]: Vec3) =>
  Math.abs(x) < HM08.mouth.halfWidth * 1.15 &&
  Math.abs(y - HM08.mouth.center[1]) < 0.07 &&
  z > HM08.mouth.inner;

/** The hm08 head, ready to fit (see the module comment). */
export function loadBaseHead(obj: ObjMesh): BaseHead {
  const body = obj.groups.get('body');
  const right = obj.groups.get('helper-r-eye');
  const left = obj.groups.get('helper-l-eye');
  if (!body || !right || !left) throw new Error('Not an hm08 base mesh');
  const y = (v: number) => obj.positions[v * 3 + 1]!;
  const head = extrudeNeck(
    triangulate(obj.positions, body, (f) => f.every((v) => y(v) > HM08.neckCut)),
    HM08.neckRings,
    HM08.neckStep,
  );
  const eyes: [Sphere, Sphere] = [sphereOf(obj.positions, right), sphereOf(obj.positions, left)];
  // The lips' inner faces stay, wherever the lips don't quite touch: the mouth line is then the
  // dark inside of the mouth (see FACE_TINTS.mouth), never a hole.
  const visible = cullHidden(head, eyes, 0.02, inMouthLine);
  return { ...compactSoup(head.positions, visible), eyes };
}

/** How a base head is fitted and painted (`head-sculpt.ts` applies it). Base-head units. */
export interface FaceSpec {
  head: BaseHead;
  /** Stylization applied to the base head before it is fitted (masks still use its rest shape). */
  warps: readonly Warp[];
  /** Where the source head's shape applies (1) or the base head keeps its own (0). */
  fitWeight(p: Vec3): number;
  /**
   * Where the base head's detail must keep its exact shape (1), or may be relaxed and
   * tessellated into a smooth outline (0): eyelids around the eyeballs, the lips, the nose and
   * the ears keep theirs; the jaw, cheeks, chin, cranium and neck are rounded off.
   */
  keepDetail(p: Vec3): number;
  /** Linear colour multiplier for the skin at a base-head point (lips, cheeks, lash line). */
  tint(p: Vec3): Vec3;
  /** The left brow's path (x > 0; mirrored for the right), inner end first. */
  brow: readonly Vec3[];
  /** Brow width along its path (0 = inner end). */
  browWidth(t: number): number;
  mouth: { center: Vec3; halfWidth: number };
  /** The middle of the upper lip, where a mustache sits. */
  upperLip: Vec3;
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const mul3 = (a: Vec3, b: Vec3): Vec3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

/**
 * Skin tints (agent's choice, tuned on the face sheets of every skin tone). Multipliers on the
 * linear skin colour, so each tone keeps its own hue: lips deeper and redder, cheeks, nose tip
 * and ears a little warmer (blood close under thin skin), a soft dark lash line along the upper
 * lid that frames the eye.
 */
export const FACE_TINTS = {
  lips: [0.78, 0.5, 0.5] as Vec3,
  flush: [1, 0.86, 0.84] as Vec3,
  lashes: [0.35, 0.3, 0.3] as Vec3,
  lowerLid: [0.85, 0.78, 0.78] as Vec3,
  mouth: [0.3, 0.14, 0.14] as Vec3,
};

/** The hm08 face for a body frame: warps, fit weights, tints and brows from its landmarks. */
export function hm08Face(head: BaseHead, frame: FaceFrame): FaceSpec {
  const { mouth } = HM08;
  return {
    head,
    warps: [...HM08_STYLE, ...HM08_FRAMES[frame]],
    fitWeight([x, y, z]) {
      // The face: in front, from the brows down to under the chin, inside the ears. The jaw line
      // is the base head's own (smooth); the source head's square-cut jaw would show corners. The
      // neck (further back) does fit, onto the body's own neck, so no seam shows there.
      const face =
        (1 - smoothstep(0.45, 0.85, Math.abs(x))) *
        smoothstep(5.95, 6.1, y) *
        (1 - smoothstep(7.72, 7.92, y)) *
        smoothstep(0.8, 1.05, z);
      // The ears: thin, folded; they ride along with the side of the head.
      const ear =
        smoothstep(0.62, 0.7, Math.abs(x)) *
        smoothstep(6.68, 6.8, y) *
        (1 - smoothstep(7.74, 7.86, y));
      return (1 - face) * (1 - ear);
    },
    keepDetail(p) {
      const [x, y, z] = p;
      const ax = Math.abs(x);
      // Eyelids: a shell around each eyeball (they wrap it; smoothing would open a gap).
      let eye = 0;
      for (const e of head.eyes) {
        eye = Math.max(eye, 1 - smoothstep(e.r * 0.35, e.r * 0.9, len(sub(p, e.center)) - e.r));
      }
      // Lips and the mouth line: inside the mouth's width, around its height, in front.
      const lips =
        (1 - smoothstep(mouth.halfWidth * 1.15, mouth.halfWidth * 1.6, ax)) *
        (1 - smoothstep(0.14, 0.24, Math.abs(y - mouth.center[1]))) *
        smoothstep(1.15, 1.3, z);
      // The nose: bridge, tip and nostrils.
      const nose =
        (1 - smoothstep(0.16, 0.26, ax)) *
        smoothstep(6.72, 6.8, y) *
        (1 - smoothstep(7.35, 7.5, y)) *
        smoothstep(1.35, 1.48, z);
      // The ears (as in fitWeight, a little wider).
      const ear =
        smoothstep(0.6, 0.68, ax) * smoothstep(6.64, 6.76, y) * (1 - smoothstep(7.76, 7.9, y));
      return Math.max(eye, lips, nose, ear);
    },
    tint(p) {
      const [x, y, z] = p;
      let c: Vec3 = [1, 1, 1];
      // Lips: the vermilion above and below the mouth line, narrowing to the corners.
      const u = Math.abs(x) / mouth.halfWidth;
      if (u < 1.2 && z > 1.25) {
        const shape = Math.max(0, 1 - u ** 2.4) ** 0.55;
        // A slight dip at the centre of the upper lip (the cupid's bow).
        const upper = 0.088 * shape - 0.012 * Math.exp(-((x / 0.035) ** 2));
        const lower = 0.1 * shape;
        const dy = y - mouth.center[1];
        const edge = 0.014;
        const inLip =
          dy >= 0
            ? 1 - smoothstep(upper - edge, upper + edge, dy)
            : 1 - smoothstep(lower - edge, lower + edge, -dy);
        c = mix3(c, FACE_TINTS.lips, inLip * (1 - smoothstep(0.85, 1.05, u)));
        // Inside the lips: darker the deeper it goes.
        const inside = smoothstep(1.49, 1.43, z) * (1 - smoothstep(0.03, 0.06, Math.abs(dy)));
        c = mix3(c, FACE_TINTS.mouth, inside * (1 - smoothstep(0.95, 1.15, u)));
      }
      // Flush: cheekbones, nose tip and ears.
      const ax = Math.abs(x);
      const cheek = Math.exp(
        -(((ax - HM08.cheek[0]) / 0.17) ** 2 + ((y - HM08.cheek[1]) / 0.14) ** 2),
      );
      const nose =
        Math.exp(-((x / 0.09) ** 2 + ((y - 6.9) / 0.08) ** 2)) * smoothstep(1.55, 1.68, z);
      const ear =
        smoothstep(0.7, 0.8, ax) * smoothstep(6.75, 6.85, y) * (1 - smoothstep(7.4, 7.5, y));
      c = mul3(
        c,
        mix3([1, 1, 1], FACE_TINTS.flush, Math.min(1, cheek * 0.8 + nose * 0.7 + ear * 0.6)),
      );
      // Lid margins: the skin that meets the eyeball.
      for (const eye of head.eyes) {
        const d = len(sub(p, eye.center)) - eye.r;
        const margin = 1 - smoothstep(0.004, 0.03, d);
        if (margin <= 0) continue;
        const up = y > eye.center[1] - eye.r * 0.1;
        c = mul3(c, mix3([1, 1, 1], up ? FACE_TINTS.lashes : FACE_TINTS.lowerLid, margin));
      }
      return c;
    },
    brow: HM08.brow,
    browWidth: (t) => 0.13 * (1 - 0.45 * t) * Math.min(1, 0.55 + t * 4),
    mouth: { center: mouth.center, halfWidth: mouth.halfWidth },
    upperLip: [0, mouth.center[1] + 0.15, 1.63],
  };
}
