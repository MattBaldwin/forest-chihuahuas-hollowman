/**
 * Sculpts the look trial's player (#315) and writes `src/scenes/look-trial/body.bin`:
 *   pnpm --filter @fch/client exec tsx scripts/look-trial/build-body.ts
 *
 * Every shape is ours, made here. Only the skeleton (joint positions) and the skin weights come
 * from the game's own player body (`player-female.glb`, CC0, see ASSETS.md), so every clip the game
 * plays works on it unchanged.
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  box,
  clamp,
  ellipsoid,
  limb,
  mesh,
  mirror,
  mix,
  type P,
  type Sdf,
  smax,
  smin,
  smooth,
  type Solid,
  union,
} from './sdf';

const tools = createRequire(
  new URL('../../../../tools/optimize-assets/package.json', import.meta.url),
);
const { NodeIO } = await import(tools.resolve('@gltf-transform/core'));
const { ALL_EXTENSIONS } = await import(tools.resolve('@gltf-transform/extensions'));
const { MeshoptDecoder, MeshoptSimplifier } = await import(tools.resolve('meshoptimizer'));
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;

// --- The game's body: joints and skin weights ----------------------------------------------------
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(
  new URL('../../public/assets/core/models/player-female.glb', import.meta.url).pathname,
);
interface Source {
  at: P;
  joints: string[];
  weights: number[];
}
const source: Source[] = [];
for (const node of doc.getRoot().listNodes()) {
  const skin = node.getSkin();
  if (!skin) continue;
  const joints = skin.listJoints();
  // Skinned vertices sit where the bind pose puts them: joint world × inverse bind × position.
  const inverse = skin.getInverseBindMatrices()!;
  const mats = joints.map((j: { getWorldMatrix(): number[] }, i: number) => {
    const a = j.getWorldMatrix();
    const b = inverse.getElement(i, []) as number[];
    const o = new Array<number>(16).fill(0);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++)
        for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
    return o;
  });
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const ji = prim.getAttribute('JOINTS_0');
    const wi = prim.getAttribute('WEIGHTS_0');
    for (let i = 0; i < pos.getCount(); i++) {
      const p = pos.getElement(i, []) as number[];
      const j = ji.getElement(i, []) as number[];
      const w = wi.getElement(i, []) as number[];
      const at: P = [0, 0, 0];
      j.forEach((q, k) => {
        const m = mats[q]!;
        for (let r = 0; r < 3; r++)
          at[r]! += w[k]! * (m[r]! * p[0]! + m[4 + r]! * p[1]! + m[8 + r]! * p[2]! + m[12 + r]!);
      });
      source.push({ at, joints: j.map((q) => joints[q].getName()), weights: w });
    }
  }
}
const lo = source.reduce((a, s) => Math.min(a, s.at[1]), 9);
const hi = source.reduce((a, s) => Math.max(a, s.at[1]), -9);
console.log('source body', source.length, 'vertices, y', lo.toFixed(3), hi.toFixed(3));

// --- Shapes ---------------------------------------------------------------------------------------
type Rgb = P;
const hex = (h: string): Rgb => {
  const n = Number.parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
};
const lerp = (a: Rgb, b: Rgb, t: number): Rgb =>
  [0, 1, 2].map((i) => mix(a[i]!, b[i]!, clamp(t))) as Rgb;
const gauss = (v: number, s: number) => Math.exp(-((v / s) ** 2));

/** A body of ellipse sections: y, half width, half depth, centre z. */
const column =
  (rows: readonly (readonly [number, number, number, number])[]): Sdf =>
  (x, y, z) => {
    let i = 0;
    while (i < rows.length - 2 && y > rows[i + 1]![0]) i++;
    const [a, b] = [rows[i]!, rows[i + 1]!];
    const t = smooth(0, 1, clamp((y - a[0]) / (b[0] - a[0])));
    const [w, d, c] = [mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)];
    const [u, v] = [x / w, (z - c) / d];
    const k0 = Math.hypot(u, v);
    const side = k0 < 1e-4 ? -Math.min(w, d) : (k0 * (k0 - 1)) / Math.hypot(u / w, v / d);
    return smax(side, Math.max(rows[0]![0] - y, y - rows[rows.length - 1]![0]), 0.03);
  };
const TORSO = [
  [0.78, 0.16, 0.115, 0.055],
  [0.88, 0.158, 0.114, 0.055],
  [0.98, 0.142, 0.103, 0.052],
  [1.08, 0.13, 0.097, 0.047],
  [1.18, 0.145, 0.105, 0.045],
  [1.28, 0.167, 0.115, 0.045],
  [1.37, 0.18, 0.106, 0.048],
  [1.43, 0.134, 0.08, 0.046],
  [1.49, 0.062, 0.058, 0.046],
] as const;
const torso = column(TORSO);

interface Part {
  name: string;
  kind: number; // 0 plain, 1 plaid, 2 canvas
  sdf: Sdf;
  lo: P;
  hi: P;
  h: number;
  error: number;
  color: (p: P, n: P) => Rgb;
  /** Fixed bones, or from the game's body (optionally only these). */
  bones?: Record<string, number>;
  allow?: RegExp;
}
const parts: Part[] = [];

// Head: a grown, slightly weary face: square jaw, strong brow and nose, heavy lids. Drawn at life
// size, then scaled: a head much over 1/7 of the height reads as a child's from behind.
const HEAD_SCALE = 0.955;
const PIVOT: P = [0, 1.55, 0.045];
const DROP = 0.008;
const inHead = ([x, y, z]: P): P => [
  x / HEAD_SCALE,
  (y + DROP - PIVOT[1]) / HEAD_SCALE + PIVOT[1],
  (z - PIVOT[2]) / HEAD_SCALE + PIVOT[2],
];
const fromHead = ([x, y, z]: P): P => [
  x * HEAD_SCALE,
  (y - PIVOT[1]) * HEAD_SCALE + PIVOT[1] - DROP,
  (z - PIVOT[2]) * HEAD_SCALE + PIVOT[2],
];
const headSpace =
  (s: Sdf): Sdf =>
  (x, y, z) => {
    const [a, b, c] = inHead([x, y, z]);
    return s(a, b, c) * HEAD_SCALE;
  };
const eye: P = [0.0365, 1.662, 0.1215];
const EYE_R = 0.0255;
const skull = ellipsoid([0, 1.717, 0.043], [0.094, 0.106, 0.106]);
const face = ellipsoid([0, 1.632, 0.07], [0.071, 0.094, 0.08]);
const chin = ellipsoid([0, 1.55, 0.115], [0.033, 0.026, 0.028]);
const jaw = mirror(ellipsoid([0.053, 1.587, 0.06], [0.025, 0.033, 0.042]));
const cheek = mirror(ellipsoid([0.052, 1.637, 0.097], [0.028, 0.02, 0.028]));
const bridge = limb([0, 1.682, 0.141], [0, 1.637, 0.163], 0.0085, 0.0112);
const tip = ellipsoid([0, 1.629, 0.165], [0.0142, 0.0115, 0.0125]);
const nostril = mirror(ellipsoid([0.0118, 1.626, 0.155], [0.0085, 0.0072, 0.0095]));
const lidLine = (ax: number, y: number): number => {
  const [dx, dy] = [ax - eye[0], y - eye[1]];
  return dy + dx * 0.05 - (0.0092 - 19 * dx * dx);
};
const lowLine = (ax: number, y: number): number => {
  const [dx, dy] = [ax - eye[0], y - eye[1]];
  return -(dy + dx * 0.05 + 0.0102 - 17 * dx * dx);
};
const lids: Sdf = (x, y, z) => {
  const ax = Math.abs(x);
  const r = Math.hypot(ax - eye[0], y - eye[1], z - eye[2]);
  const open = Math.max(lidLine(ax, y), lowLine(ax, y));
  return smax(r - EYE_R - 0.0042, z > eye[2] ? -open : -1, 0.0025);
};
const ball = mirror(ellipsoid(eye, [EYE_R - 0.0008, EYE_R - 0.0008, EYE_R - 0.0008]));
// The mouth is drawn on the surface: a closed, slightly smiling line between two soft lips.
const smile = (x: number): number => 1.5915 - 2.5 * x * x - 0.001 * gauss(x, 0.006);
const ridge = mirror(limb([0.014, 1.689, 0.138], [0.056, 1.69, 0.119], 0.011, 0.009));
/** The crease from the wing of the nose to the corner of the mouth. */
const crease = (x: number, y: number): number => {
  const t = clamp((1.625 - y) / 0.03);
  return (
    gauss(Math.abs(x) - mix(0.021, 0.034, t), 0.0032) *
    smooth(1.632, 1.62, y) *
    smooth(1.59, 0.0 + 1.6, y)
  );
};
const mouthAt = (x: number, y: number) => {
  const w = smooth(0.029, 0.01, Math.abs(x));
  const u = y - smile(x);
  return {
    line: gauss(u, 0.0017) * smooth(0.03, 0.022, Math.abs(x)),
    upper: w * gauss(u - 0.0048, 0.0036),
    lower: w * gauss(u + 0.0062, 0.0046),
  };
};
const ear = mirror((x, y, z) => {
  const o = ellipsoid([0.094, 1.652, 0.04], [0.013, 0.031, 0.021])(x, y, z);
  return smax(o, -ellipsoid([0.104, 1.654, 0.045], [0.009, 0.02, 0.012])(x, y, z), 0.006);
});
const headOnly: Sdf = (x, y, z) => {
  let d = smin(skull(x, y, z), face(x, y, z), 0.05);
  d = smin(d, chin(x, y, z), 0.045);
  d = smin(d, jaw(x, y, z), 0.045);
  d = smin(d, cheek(x, y, z), 0.035);
  d = smin(d, ridge(x, y, z), 0.024);
  d = smin(d, bridge(x, y, z), 0.018);
  d = smin(d, tip(x, y, z), 0.01);
  d = smin(d, nostril(x, y, z), 0.006);
  if (z > 0.09) {
    const m = mouthAt(x, y);
    d += 0.002 * m.line - 0.0024 * m.upper - 0.0036 * m.lower + 0.0014 * crease(x, y);
  }
  d = smin(d, lids(x, y, z), 0.011);
  const ax = Math.abs(x);
  const open = Math.max(lidLine(ax, y), lowLine(ax, y));
  if (z > eye[2]) d = smax(d, -Math.max(ball(x, y, z), open), 0.002);
  return smin(d, ear(x, y, z), 0.008);
};
const neck = limb([0, 1.4, 0.036], [0, 1.57, 0.042], 0.056, 0.05);
const headScaled = headSpace(headOnly);
const head: Sdf = (x, y, z) => smin(headScaled(x, y, z), neck(x, y, z), 0.026);
const SKIN = hex('#cf9169');
const FLUSH = hex('#cf6a4e');
const LIP = hex('#b5564a');
const LASH = hex('#2b1a14');
parts.push({
  name: 'head',
  kind: 0,
  sdf: head,
  lo: [-0.13, 1.42, -0.09],
  hi: [0.13, 1.87, 0.2],
  h: 0.0033,
  error: 0.0007,
  allow: /Head|Neck|Chest/,
  color: (q, n) => {
    const [x, y, z] = inHead(q);
    const ax = Math.abs(x);
    let c = lerp(
      SKIN,
      FLUSH,
      0.14 * gauss(Math.hypot(ax - 0.053, y - 1.623), 0.024) * smooth(0.06, 0.12, z),
    );
    c = lerp(c, FLUSH, 0.2 * gauss(Math.hypot(x, y - 1.63), 0.014) * smooth(0.14, 0.155, z));
    c = lerp(c, FLUSH, 0.45 * smooth(0.09, 0.1, ax) * gauss(y - 1.652, 0.04));
    // Tired: shadow under the eyes, and the creases of a face that has been about a while.
    if (z > 0.08) {
      const under = gauss(ax - 0.035, 0.018) * gauss(y - 1.643, 0.0065);
      c = lerp(c, hex('#8a5148'), 0.42 * under + 0.3 * crease(x, y));
    }
    if (z > 0.09) {
      const m = mouthAt(x, y);
      c = lerp(c, LIP, 0.5 * Math.max(m.upper, m.lower));
      c = lerp(c, LASH, 0.85 * m.line);
    }
    // A dark line along the upper lid: it is what makes the eyes read at arm's length.
    if (z > eye[2] && Math.hypot(ax - eye[0], y - eye[1]) < 0.036 && lids(x, y, z) < 0.004)
      c = lerp(c, LASH, 0.95 * gauss(lidLine(ax, y) - 0.0014, 0.003));
    return lerp(c, FLUSH, 0.14 * smooth(0, -0.7, n[1]));
  },
});

// Hair: layered tapering locks swept from the crown, a side parting, ends flicking over the collar.
const HC: P = [0, 1.712, 0.04];
const h1 = (i: number): number => {
  const v = Math.sin(i * 127.1 + 31.7) * 43758.5453;
  return v - Math.floor(v);
};
interface Lock {
  sdf: Sdf;
  tone: number;
  lo: P;
  hi: P;
}
const lock = (
  phi: number,
  end: number,
  r: number,
  lift: number,
  flick: number,
  from: number,
  swirl: number,
  tone: number,
): Lock => {
  const N = 9;
  const pts: { p: P; r: number }[] = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const th = mix(from, end, t);
    const ph = phi + swirl * t * t;
    const out =
      1 + lift * Math.sin(Math.PI * Math.min(1, t * 1.1)) + flick * smooth(0.55, 1, t) ** 1.5;
    const s = Math.sin(Math.min(th, 1.75));
    pts.push({
      p: [
        HC[0] + 0.014 * (1 - t) + Math.sin(ph) * s * 0.097 * out,
        HC[1] + Math.cos(th) * 0.11 * (th < 1.57 ? out : 1.12),
        HC[2] + Math.cos(ph) * s * 0.108 * out,
      ],
      r: Math.max(0.0022, r * smooth(-0.35, 0.4, t) * (1 - smooth(0.45, 1.04, t))),
    });
  }
  const segs = pts.slice(1).map((q, i) => limb(pts[i]!.p, q.p, pts[i]!.r, q.r));
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((q) => q.p[k]! - q.r))) as P;
  const hi = [0, 1, 2].map((k) => Math.max(...pts.map((q) => q.p[k]! + q.r))) as P;
  return {
    tone,
    lo,
    hi,
    sdf: (x, y, z) => {
      let d = 9;
      for (const s of segs) d = smin(d, s(x, y, z), 0.008);
      return d;
    },
  };
};
const locks: Lock[] = [];
for (let i = 0; i < 17; i++) {
  const phi = (i / 17) * 6.283 + 0.1 + (h1(i) - 0.5) * 0.12;
  const front = Math.max(0, Math.cos(phi));
  const back = Math.max(0, -Math.cos(phi));
  if (front < 0.5)
    locks.push(
      lock(
        phi,
        1.95 + 0.48 * back + 0.16 * h1(i + 40),
        0.024,
        0.07,
        0.12 + 0.12 * h1(i + 9),
        0.7,
        0.3 * (h1(i + 3) - 0.3),
        0.15 + 0.4 * h1(i + 70),
      ),
    );
}
for (let i = 0; i < 15; i++) {
  const phi = (i / 15) * 6.283 + 0.3 + (h1(i + 90) - 0.5) * 0.16;
  const back = Math.max(0, -Math.cos(phi));
  const front = Math.max(0, Math.cos(phi));
  if (front < 0.8)
    locks.push(
      lock(
        phi,
        1.42 + 0.5 * back + 0.3 * h1(i + 17),
        0.0265,
        0.15,
        0.09 + 0.14 * h1(i + 5),
        0.12,
        0.45 + 0.3 * h1(i + 8),
        0.3 + 0.6 * h1(i + 21),
      ),
    );
}
for (let i = 0; i < 9; i++) {
  const phi = (i / 9) * 6.283 + 0.9;
  locks.push(
    lock(
      phi,
      0.95 + 0.35 * h1(i + 61),
      0.022,
      0.24,
      0.05 + 0.1 * h1(i + 33),
      0.05,
      0.7,
      0.55 + 0.45 * h1(i + 13),
    ),
  );
}
// The fringe, combed across the brow from the parting.
for (const [phi, end, r, sw] of [
  [0.62, 1.3, 0.021, -0.5],
  [0.45, 1.36, 0.024, -0.85],
  [0.3, 1.34, 0.024, -1.2],
  [0.12, 1.42, 0.022, -1.45],
  [0.78, 1.56, 0.02, 0.35],
  [-0.9, 1.62, 0.021, -0.25],
] as const)
  locks.push(lock(phi, end, r, 0.2, 0.08, 0.3, sw, 0.5 + 0.4 * h1(end * 50)));
const cap = ellipsoid([0, 1.717, 0.036], [0.101, 0.113, 0.111]);
const hairCap: Sdf = (x, y, z) =>
  smax(cap(x, y, z), mix(1.612 + 0.3 * Math.max(0, z), 1.775, smooth(0.02, 0.1, z)) - y, 0.02);
let tone = 0;
const hair: Sdf = (x, y, z) => {
  let d = hairCap(x, y, z);
  let near = d + 0.004;
  tone = 0;
  for (const s of locks) {
    const out = Math.max(
      s.lo[0] - x,
      x - s.hi[0],
      s.lo[1] - y,
      y - s.hi[1],
      s.lo[2] - z,
      z - s.hi[2],
    );
    if (out > 0.012 && out > d) continue;
    const l = s.sdf(x, y, z);
    if (l < near) {
      near = l;
      tone = s.tone;
    }
    d = smin(d, l, 0.012);
  }
  // Fine combing along the locks.
  const a = Math.atan2(x - 0.01, z - HC[2]);
  return d + 0.0006 * Math.sin(a * 44 + y * 30);
};
const HAIR = hex('#5f3822');
const HAIR_TIP = hex('#b8743f');
const HAIR_DEEP = hex('#3f2417');
parts.push({
  name: 'hair',
  kind: 0,
  sdf: headSpace(hair),
  lo: [-0.2, 1.5, -0.17],
  hi: [0.2, 1.93, 0.23],
  h: 0.0046,
  error: 0.0024,
  bones: { Head: 1 },
  color: (q) => {
    const [x, y, z] = inHead(q);
    hair(x, y, z);
    const t = tone;
    const r = Math.hypot((x - HC[0]) / 0.1, (y - HC[1]) / 0.112, (z - HC[2]) / 0.11);
    const c = lerp(HAIR_DEEP, HAIR, smooth(1.0, 1.14, r));
    return lerp(c, HAIR_TIP, 0.55 * t * smooth(1.05, 1.25, r) + 0.25 * smooth(1.2, 1.4, r));
  },
});
// Brows lie on the face, whatever shape the bone under them takes.
const brow: Sdf = (x, y, z) => {
  const ax = Math.abs(x);
  const t = clamp((ax - 0.013) / 0.047);
  const line = 1.6865 + 0.0065 * Math.sin(Math.PI * Math.min(1, t * 1.05)) - 0.003 * t;
  const thick = mix(0.0056, 0.0018, t ** 1.4);
  const flat = Math.hypot(Math.max(0.013 - ax, ax - 0.06, 0), y - line) - thick;
  return z < 0.08 ? 0.05 : smax(headOnly(x, y, z) - 0.0028, flat, 0.0015);
};
parts.push({
  name: 'brows',
  kind: 0,
  sdf: headSpace(brow),
  lo: [-0.085, 1.66, 0.11],
  hi: [0.085, 1.72, 0.18],
  h: 0.0021,
  error: 0.0007,
  bones: { Head: 1 },
  color: () => HAIR_DEEP,
});

// Hands and forearms.
const J: Record<string, P[]> = {
  Index: [
    [0.82, 1.422, 0.106],
    [0.843, 1.426, 0.108],
    [0.865, 1.429, 0.109],
    [0.886, 1.43, 0.11],
  ],
  Middle: [
    [0.822, 1.43, 0.084],
    [0.851, 1.433, 0.085],
    [0.882, 1.434, 0.085],
    [0.902, 1.434, 0.085],
  ],
  Ring: [
    [0.821, 1.426, 0.063],
    [0.843, 1.428, 0.059],
    [0.868, 1.432, 0.056],
    [0.888, 1.432, 0.055],
  ],
  Pinky: [
    [0.813, 1.426, 0.047],
    [0.828, 1.428, 0.041],
    [0.849, 1.43, 0.034],
    [0.866, 1.43, 0.029],
  ],
  Thumb: [
    [0.742, 1.418, 0.103],
    [0.764, 1.404, 0.125],
    [0.783, 1.395, 0.141],
    [0.797, 1.389, 0.152],
  ],
};
const digits = Object.entries(J).map(([name, p]) => {
  const r = name === 'Thumb' ? 0.0128 : name === 'Pinky' ? 0.0092 : 0.0108;
  return union(
    0.004,
    limb(p[0]!, p[1]!, r * 1.06, r),
    limb(p[1]!, p[2]!, r, r * 0.96),
    limb(p[2]!, p[3]!, r * 0.96, r * 0.82),
  );
});
const palm = union(
  0.022,
  box([0.777, 1.427, 0.078], [0.05, 0.0165, 0.041], 0.0155),
  ellipsoid([0.757, 1.417, 0.103], [0.03, 0.017, 0.02]),
);
const fore = union(
  0.03,
  limb([0.47, 1.427, 0.057], [0.6, 1.428, 0.066], 0.041, 0.036),
  limb([0.6, 1.428, 0.066], [0.73, 1.428, 0.084], 0.036, 0.0255),
);
const hand = mirror((x, y, z) => {
  let d = smin(palm(x, y, z), fore(x, y, z), 0.03);
  for (const f of digits) d = smin(d, f(x, y, z), 0.0055);
  return Math.max(d, 0.49 - x);
});
parts.push({
  name: 'hands',
  kind: 0,
  sdf: hand,
  lo: [-0.92, 1.36, 0],
  hi: [0.92, 1.48, 0.17],
  h: 0.0044,
  error: 0.0017,
  color: ([x, y, z]) =>
    lerp(
      SKIN,
      FLUSH,
      0.34 * smooth(0.8, 0.89, Math.abs(x)) +
        0.2 * gauss(Math.abs(x) - 0.822, 0.008) * smooth(1.43, 1.44, y) +
        0 * z,
    ),
});

// T-shirt, seen at the neck, down the open front and under the hem.
const tee: Sdf = (x, y, z) => {
  const d = torso(x, y, z) - 0.004;
  const collar =
    Math.hypot(Math.hypot(x / 1.05, z - 0.05) - 0.064, y - 1.44 - (0.06 - z) * 0.35) - 0.0105;
  const folds = 0.004 * Math.sin(y * 95 + x * 38 + 3 * Math.sin(x * 21)) * gauss(y - 1.06, 0.06);
  return smin(
    smax(smax(d - folds, y - 1.44 - (0.06 - z) * 0.35, 0.006), 0.97 - y, 0.004),
    collar,
    0.006,
  );
};
const CREAM = hex('#e6d6b4');
parts.push({
  name: 'tee',
  kind: 2,
  sdf: tee,
  lo: [-0.19, 0.82, -0.09],
  hi: [0.19, 1.5, 0.19],
  h: 0.0085,
  error: 0.003,
  allow: /Hips|Abdomen|Torso|Chest|Neck|Shoulder/,
  color: ([, y]) => lerp(CREAM, hex('#c3a982'), smooth(1.0, 0.85, y)),
});

// The overshirt: an open shell with a hem that kicks out, creased where the arms and waist bend.
const sleeveFold = (x: number, y: number, z: number): number => {
  const a = Math.atan2(y - 1.426, z - 0.058);
  return (
    0.0075 * Math.sin((x - 0.455) * 125 + 1.6 * Math.sin(a * 2 + 0.6)) * gauss(x - 0.45, 0.075) +
    0.005 * Math.sin((x - 0.27) * 85 + 2 * Math.sin(a + 1)) * gauss(x - 0.28, 0.09)
  );
};
const sleeve = union(
  0.03,
  limb([0.135, 1.402, 0.055], [0.205, 1.42, 0.057], 0.071, 0.0725),
  limb([0.205, 1.42, 0.057], [0.46, 1.426, 0.056], 0.0725, 0.0575),
  limb([0.46, 1.426, 0.056], [0.55, 1.427, 0.062], 0.0565, 0.054),
);
const ringX =
  (cx: number, w: number, r: number): Sdf =>
  (x, y, z) => {
    const q = Math.hypot(y - 1.4275, z - 0.0615) - r;
    return (
      Math.hypot(Math.max(Math.abs(x - cx) - w, 0), Math.max(Math.abs(q) - 0.0065, 0)) - 0.0065
    );
  };
const cuff = union(0.002, ringX(0.548, 0.019, 0.0535), ringX(0.532, 0.014, 0.0605));
const shirtOuter: Sdf = (x, y, z) => {
  const ax = Math.abs(x);
  const flare = 0.015 + 0.024 * smooth(1.0, 0.8, y);
  const drape =
    0.007 * Math.sin(Math.atan2(x, z - 0.05) * 9 + 2 * Math.sin(y * 14)) * smooth(1.06, 0.84, y) +
    0.006 * Math.sin(y * 78 + 2.2 * Math.sin(x * 17 + z * 12)) * gauss(y - 1.06, 0.075);
  return smin(torso(x, y, z) - flare - drape, sleeve(ax, y, z) - sleeveFold(ax, y, z), 0.055);
};
const shirt: Sdf = (x, y, z) => {
  const ax = Math.abs(x);
  const outer = shirtOuter(x, y, z);
  let d = smax(outer, -(outer + 0.0165), 0.004);
  // Open down the front, wider at the hem, and hollow at the neck.
  const gap = 0.036 + 0.034 * smooth(1.35, 0.85, y) + 0.004 * Math.sin(y * 26);
  if (z > 0.05) d = smax(d, gap - ax, 0.007);
  d = smax(d, -limb([0, 1.38, 0.055], [0, 1.6, 0.05], 0.066, 0.075)(x, y, z), 0.008);
  const hem = y - (0.868 + 0.016 * Math.cos(Math.atan2(x, z) * 2));
  d = smax(d, -hem, 0.006);
  // Every cut edge is turned over and stitched: a round bead, so it stays clean at any detail.
  const mid = outer + 0.008;
  let bead = Math.hypot(mid, hem) - 0.0085;
  if (z > 0.05) {
    bead = Math.max(bead, gap - ax - 0.006);
    if (y < 1.41) bead = Math.min(bead, Math.max(Math.hypot(mid, ax - gap) - 0.0085, -hem - 0.006));
  }
  return smax(smin(d, bead, 0.003), ax - 0.556, 0.004);
};
const collar: Sdf = (x, y, z) => {
  // A turned-down collar: a leaning band round the neck, longer at its two points.
  const a = Math.atan2(x, z - 0.045);
  const front = smooth(1.9, 0.5, Math.abs(a));
  const r = Math.hypot(x / 1.12, z - 0.043);
  const top = 1.499 - 0.04 * front;
  const t = clamp((top - y) / 0.06);
  const want = 0.069 + 0.031 * t ** 1.2 + 0.01 * front;
  const d = smax(
    Math.abs(r - want) - 0.007,
    Math.max(y - top, top - 0.054 - 0.022 * front - y),
    0.004,
  );
  return (z > 0.05 ? smax(d, 0.03 - Math.abs(x), 0.006) : d) - 0.0025;
};
const FLANNEL = hex('#c4472c');
parts.push({
  name: 'shirt',
  kind: 1,
  sdf: shirt,
  lo: [-0.58, 0.77, -0.13],
  hi: [0.58, 1.52, 0.23],
  h: 0.0076,
  error: 0.0032,
  allow: /Hips|Abdomen|Torso|Chest|Shoulder|UpperArm|LowerArm/,
  color: () => FLANNEL,
});
parts.push({
  name: 'collar',
  kind: 1,
  sdf: collar,
  lo: [-0.14, 1.38, -0.1],
  hi: [0.14, 1.52, 0.18],
  h: 0.005,
  error: 0.0024,
  bones: { Chest: 0.75, Neck: 0.25 },
  color: () => FLANNEL,
});
parts.push({
  name: 'cuffs',
  kind: 1,
  sdf: mirror(cuff),
  lo: [-0.59, 1.34, -0.03],
  hi: [0.59, 1.51, 0.15],
  h: 0.0058,
  error: 0.0028,
  allow: /LowerArm/,
  color: () => lerp(FLANNEL, hex('#e2a070'), 0.18),
});

// Cargo trousers: loose, broken at the knee, bunched over the boots.
const legFold = (x: number, y: number, z: number): number => {
  const a = Math.atan2(x - 0.095, z - 0.07);
  return (
    0.0085 * Math.sin(y * 92 + 2 * Math.sin(a + 0.8)) * gauss(y - 0.5, 0.075) +
    0.012 * Math.max(0, Math.sin(y * 105 + 2.2 * Math.sin(a * 2))) * gauss(y - 0.25, 0.05) +
    0.006 * Math.sin(y * 58 + 2.6 * Math.sin(a - 0.5)) * gauss(y - 0.76, 0.09)
  );
};
const leg = union(
  0.05,
  limb([0.093, 0.86, 0.052], [0.098, 0.7, 0.055], 0.087, 0.08),
  limb([0.098, 0.7, 0.055], [0.094, 0.5, 0.075], 0.08, 0.066),
  limb([0.094, 0.5, 0.075], [0.093, 0.34, 0.066], 0.066, 0.061),
  limb([0.093, 0.34, 0.066], [0.093, 0.225, 0.058], 0.061, 0.063),
);
const pocket = (x: number, y: number, z: number): number => {
  const d = box([0.177, 0.665, 0.052], [0.017, 0.072, 0.056], 0.012)(x, y, z);
  const flap = box([0.181, 0.722, 0.052], [0.019, 0.024, 0.062], 0.009)(x, y, z);
  return Math.min(d, flap);
};
const trousers: Sdf = (x, y, z) => {
  const ax = Math.abs(x);
  const seat = column([
    [0.79, 0.16, 0.112, 0.055],
    [0.9, 0.162, 0.115, 0.055],
    [1.0, 0.142, 0.104, 0.052],
    [1.03, 0.138, 0.1, 0.05],
  ])(x, y, z);
  let d = leg(ax, y, z) - legFold(ax, y, z);
  d = smax(d, 0.004 - ax + 0.0, 0.012);
  d = smin(d, seat, 0.045);
  d = Math.min(d, pocket(ax, y, z));
  return smax(d, 0.222 - y, 0.012);
};
const KHAKI = hex('#77714c');
parts.push({
  name: 'trousers',
  kind: 2,
  sdf: trousers,
  lo: [-0.22, 0.17, -0.09],
  hi: [0.22, 1.04, 0.19],
  h: 0.0088,
  error: 0.004,
  allow: /Hips|Abdomen|UpperLeg|LowerLeg/,
  color: ([x, y, z]) => {
    const seam = gauss(Math.abs(x) - 0.177, 0.006) * gauss(z - 0.052, 0.004) * (y < 0.58 ? 0.4 : 0);
    const k = lerp(KHAKI, hex('#5a5238'), 0.7 * smooth(0.42, 0.22, y) + seam);
    return lerp(k, hex('#93895c'), 0.55 * gauss(y - 0.52, 0.07) * smooth(0.1, 0.14, z));
  },
});
const beltShell = column([
  [0.955, 0.156, 0.115, 0.053],
  [0.995, 0.15, 0.111, 0.052],
]);
const belt: Sdf = (x, y, z) =>
  Math.min(beltShell(x, y, z), box([0, 0.975, 0.168], [0.026, 0.021, 0.008], 0.004)(x, y, z));
parts.push({
  name: 'belt',
  kind: 0,
  sdf: belt,
  lo: [-0.18, 0.93, -0.08],
  hi: [0.18, 1.02, 0.2],
  h: 0.0066,
  error: 0.003,
  allow: /Hips|Abdomen/,
  color: ([x, , z]) => (Math.abs(x) < 0.027 && z > 0.16 ? hex('#d3b26a') : hex('#5c3821')),
});

// Boots: round toe, thick lugged sole, padded collar, a turned-down sock.
const upper: Sdf = (x, y, z) => {
  let d = ellipsoid([0.094, 0.082, 0.165], [0.054, 0.056, 0.078])(x, y, z);
  d = smin(d, limb([0.093, 0.085, 0.05], [0.094, 0.082, 0.15], 0.05, 0.046)(x, y, z), 0.04);
  d = smin(d, limb([0.093, 0.09, 0.045], [0.093, 0.2, 0.05], 0.05, 0.054)(x, y, z), 0.035);
  d = smax(d, y - 0.215, 0.01);
  return smax(d, 0.022 - y, 0.004);
};
const sole: Sdf = (x, y, z) => {
  const [dx, dz] = [x - 0.094, z - 0.1];
  const waist = 0.0495 + 0.011 * smooth(-0.02, 0.07, dz) - 0.005 * gauss(dz + 0.01, 0.03);
  const plan =
    Math.hypot(dx, Math.max(0, Math.abs(dz) - 0.088)) -
    waist -
    0.0025 * Math.sin(y * 420) * smooth(0.02, 0.026, y);
  const lift = 0.013 * smooth(0.07, 0.14, dz);
  const arch = 0.012 * gauss(dz + 0.012, 0.022);
  return smax(plan, Math.max(y - 0.033 - lift, lift + arch * 0.6 - y), 0.005);
};
const pad: Sdf = (x, y, z) =>
  Math.hypot(Math.hypot(x - 0.093, z - 0.05) - 0.051, (y - 0.202) * 0.8) - 0.0125;
const laces: Sdf = (x, y, z) => {
  let d = 9;
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const [cy, cz] = [mix(0.128, 0.185, t), mix(0.148, 0.103, t ** 0.7)];
    d = Math.min(
      d,
      limb([0.07, cy - 0.004, cz - 0.004], [0.118, cy + 0.005, cz - 0.004], 0.0048)(x, y, z),
    );
  }
  return d;
};
const boot = mirror((x, y, z) =>
  Math.min(smin(upper(x, y, z), pad(x, y, z), 0.006), sole(x, y, z), laces(x, y, z)),
);
const LEATHER = hex('#a5673a');
parts.push({
  name: 'boots',
  kind: 0,
  sdf: boot,
  lo: [-0.18, -0.01, -0.06],
  hi: [0.18, 0.24, 0.27],
  h: 0.0062,
  error: 0.003,
  allow: /Foot|LowerLeg/,
  color: ([x, y, z]) => {
    const ax = Math.abs(x);
    if (sole(ax, y, z) < 0.0015)
      return lerp(
        hex('#1f1915'),
        hex('#6b4a2e'),
        0.8 * smooth(0.025, 0.03, y - 0.013 * smooth(0.07, 0.14, z - 0.1)),
      );
    if (laces(ax, y, z) < 0.0015) return hex('#e8c65c');
    if (pad(ax, y, z) < 0.003) return hex('#5c3a26');
    return lerp(
      LEATHER,
      hex('#6e4126'),
      0.75 * smooth(0.19, 0.225, z) + 0.6 * smooth(0.03, 0.0, z),
    );
  },
});
const sock = mirror(
  (x, y, z) =>
    Math.hypot(
      Math.max(Math.abs(Math.hypot(x - 0.093, z - 0.052) - 0.049) - 0.003, 0),
      Math.max(Math.abs(y - 0.214) - 0.008, 0),
    ) -
    0.007 -
    0.0008 * Math.sin(Math.atan2(x - 0.093, z - 0.052) * 12),
);
parts.push({
  name: 'socks',
  kind: 0,
  sdf: sock,
  lo: [-0.18, 0.19, -0.03],
  hi: [0.18, 0.26, 0.14],
  h: 0.005,
  error: 0.0016,
  allow: /Foot|LowerLeg/,
  color: () => hex('#d9c9a4'),
});

// A small rucksack: soft canvas, a buckled flap, a blanket rolled under it.
const bagBody = (x: number, y: number, z: number): number => {
  const belly = 0.012 * gauss(y - 1.13, 0.1);
  return (
    box([0, 1.175, -0.118], [0.118, 0.145, 0.06], 0.045)(x, y, z) -
    belly -
    0.004 * Math.sin(y * 62 + 2 * Math.sin(x * 24)) * smooth(1.3, 1.1, y)
  );
};
const flap = (x: number, y: number, z: number): number => {
  const d = Math.abs(bagBody(x, y, z) - 0.006) - 0.006;
  return smax(d, 1.215 + 0.028 * smooth(0.1, 0, Math.abs(x)) * -1 + 0.012 - y, 0.006);
};
const front2 = (x: number, y: number, z: number): number =>
  box([0, 1.1, -0.19], [0.068, 0.052, 0.024], 0.018)(x, y, z);
const bag: Sdf = (x, y, z) =>
  Math.min(bagBody(x, y, z), flap(x, y, z), smin(front2(x, y, z), 9, 0.01));
const strapBack = mirror(
  union(
    0.004,
    limb([0.06, 1.33, -0.17], [0.06, 1.2, -0.199], 0.0085),
    limb([0.06, 1.2, -0.199], [0.06, 1.145, -0.205], 0.0085),
  ),
);
const strap: Sdf = (x, y, z) => {
  // Over the shoulder, down the chest and back under the arm: flat bands riding the shirt.
  const ax = Math.abs(x);
  const over = Math.max(Math.abs(ax - 0.126 + 0.006 * smooth(1.35, 1.1, y)) - 0.019, 1.075 - y);
  const under =
    z < 0.13 ? Math.max(Math.abs(y - 1.09 - 0.1 * (0.1 - z) * 0.2) - 0.0125, 0.09 - ax) : 9;
  if (z < -0.045 && y < 1.33 && over < under) return Math.max(over, 0.01);
  return Math.max(Math.abs(shirtOuter(x, y, z) - 0.002) - 0.006, Math.min(over, under)) - 0.002;
};
const roll: Sdf = (x, y, z) => {
  const q = Math.hypot(y - 1.005, z + 0.128);
  const spiral = 0.003 * Math.sin(q * 480 + Math.atan2(y - 1.005, z + 0.128));
  return smax(
    q - 0.05 + 0.004 * gauss(Math.abs(x) - 0.085, 0.012) - spiral * smooth(0.14, 0.15, Math.abs(x)),
    Math.abs(x) - 0.152,
    0.012,
  );
};
const rollStrap = mirror(
  (x, y, z) =>
    Math.max(
      Math.abs(Math.hypot(y - 1.005, z + 0.128) - 0.05) - 0.005,
      Math.abs(x - 0.085) - 0.011,
    ) - 0.0015,
);
const CANVAS = hex('#b88a3c');
const STRAP = hex('#6b4226');
const PACK_BONES = { Chest: 0.55, Torso: 0.45 };
parts.push({
  name: 'pack',
  kind: 2,
  sdf: bag,
  lo: [-0.15, 1.0, -0.24],
  hi: [0.15, 1.35, -0.03],
  h: 0.0074,
  error: 0.0034,
  bones: PACK_BONES,
  color: ([x, y, z]) =>
    lerp(
      flap(x, y, z) < 0.002 ? lerp(CANVAS, hex('#d8ab56'), 0.35) : CANVAS,
      hex('#7a5626'),
      0.55 * smooth(1.12, 1.02, y),
    ),
});
parts.push({
  name: 'straps',
  kind: 0,
  sdf: union(0, strapBack, strap, rollStrap),
  lo: [-0.2, 0.93, -0.23],
  hi: [0.2, 1.49, 0.21],
  h: 0.0062,
  error: 0.0036,
  allow: /Abdomen|Torso|Chest/,
  color: () => STRAP,
});
parts.push({
  name: 'roll',
  kind: 2,
  sdf: roll,
  lo: [-0.17, 0.93, -0.2],
  hi: [0.17, 1.08, -0.05],
  h: 0.0066,
  error: 0.003,
  bones: { Abdomen: 0.35, Torso: 0.65 },
  color: ([x]) =>
    Math.abs(x) > 0.146
      ? hex('#8fb0a5')
      : gauss(Math.abs(x) - 0.125, 0.007) > 0.4
        ? hex('#e6d3a0')
        : hex('#3f7a78'),
});

// --- Mesh, light and bind -------------------------------------------------------------------------
const whole: { s: Sdf; lo: P; hi: P }[] = parts.map((p) => ({ s: p.sdf, lo: p.lo, hi: p.hi }));
const scene = (x: number, y: number, z: number): number => {
  let d = 1;
  for (const w of whole) {
    const out = Math.max(
      w.lo[0] - x,
      x - w.hi[0],
      w.lo[1] - y,
      y - w.hi[1],
      w.lo[2] - z,
      z - w.hi[2],
    );
    if (out < d) d = Math.min(d, out > 0 ? Math.max(out, 0.01) + 0.02 : w.s(x, y, z));
  }
  return d;
};
const REACH = [0.006, 0.014, 0.03, 0.06];
const names: string[] = [];
const joint = (n: string): number => (names.includes(n) ? names.indexOf(n) : names.push(n) - 1);

const out = {
  position: [] as number[],
  normal: [] as number[],
  color: [] as number[],
  kind: [] as number[],
  joints: [] as number[],
  weights: [] as number[],
  index: [] as number[],
};
function add(
  solid: Solid,
  part: Pick<Part, 'kind' | 'color' | 'bones' | 'allow'>,
  ao = true,
): void {
  const base = out.position.length / 3;
  const pool = part.allow
    ? source
        .map((s) => ({
          at: s.at,
          w: s.joints
            .map((j, k) => [j, s.weights[k]!] as const)
            .filter(([j, w]) => w > 0 && part.allow!.test(j)),
        }))
        .filter((s) => s.w.length)
    : [];
  const from = part.allow
    ? pool
    : source.map((s) => ({
        at: s.at,
        w: s.joints.map((j, k) => [j, s.weights[k]!] as const).filter(([, w]) => w > 0),
      }));
  for (let i = 0; i < solid.position.length; i += 3) {
    const p = solid.position.slice(i, i + 3) as P;
    const n = solid.normal.slice(i, i + 3) as P;
    let shade = 1;
    if (ao) {
      let hide = 0;
      for (const r of REACH)
        hide += clamp((r - scene(p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r)) / r);
      shade = 1 - 0.62 * (hide / REACH.length);
    }
    const c = part.color(p, n);
    out.position.push(...p);
    out.normal.push(...n);
    // Shade falls to a warm dark, not to grey.
    out.color.push(c[0] * shade, c[1] * shade ** 1.25, c[2] * shade ** 1.3);
    out.kind.push(part.kind);
    const w = new Map<string, number>();
    if (part.bones) for (const [k, v] of Object.entries(part.bones)) w.set(k, v);
    else {
      const best: { d: number; s: (typeof from)[number] }[] = [];
      for (const s of from) {
        const d = (s.at[0] - p[0]) ** 2 + (s.at[1] - p[1]) ** 2 + (s.at[2] - p[2]) ** 2;
        if (best.length < 8 || d < best[7]!.d) {
          best.push({ d, s });
          best.sort((a, b) => a.d - b.d);
          best.length = Math.min(best.length, 8);
        }
      }
      for (const b of best)
        for (const [j, v] of b.s.w) w.set(j, (w.get(j) ?? 0) + v / (b.d + 4e-5));
    }
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, [, v]) => a + v, 0);
    for (let k = 0; k < 4; k++) {
      out.joints.push(top[k] ? joint(top[k]![0]) : 0);
      out.weights.push(top[k] ? top[k]![1] / sum : 0);
    }
  }
  for (const i of solid.index) out.index.push(base + i);
}
for (const p of parts) {
  const raw = mesh(p.sdf, p.lo, p.hi, p.h);
  const position = Float32Array.from(raw.position);
  const size = Math.max(...[0, 1, 2].map((i) => p.hi[i]! - p.lo[i]!));
  const [index] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(raw.index),
    position,
    3,
    Float32Array.from(raw.normal),
    3,
    [0.25, 0.25, 0.25],
    null,
    0,
    p.error / size,
    [],
  ) as [Uint32Array];
  const remap = new Map<number, number>();
  const s: Solid = { position: [], normal: [], index: [] };
  for (const i of index) {
    let id = remap.get(i);
    if (id === undefined) {
      id = remap.size;
      remap.set(i, id);
      s.position.push(...raw.position.slice(i * 3, i * 3 + 3));
      s.normal.push(...raw.normal.slice(i * 3, i * 3 + 3));
    }
    s.index.push(id);
  }
  add(s, p);
  console.log(p.name.padEnd(9), raw.index.length / 3, '->', s.index.length / 3);
}
// Eyes: rings of colour on a ball that looks ahead, so the iris edge stays sharp.
for (const side of [-1, 1]) {
  const s: Solid = { position: [], normal: [], index: [] };
  const colors: Rgb[] = [];
  const RINGS: [number, Rgb][] = [
    [0, hex('#120b09')],
    [0.27, hex('#120b09')],
    [0.27, hex('#9c6a2c')],
    [0.45, hex('#633a18')],
    [0.53, hex('#24140c')],
    [0.57, hex('#efe8dc')],
    [1.0, hex('#e3d6c6')],
    [1.75, hex('#a98c7a')],
  ];
  const seg = 20;
  RINGS.forEach(([th, c], r) => {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * 6.2832;
      const n: P = [Math.sin(th) * Math.cos(a), Math.sin(th) * Math.sin(a), Math.cos(th)];
      s.position.push(
        ...fromHead([side * eye[0] + n[0] * EYE_R, eye[1] + n[1] * EYE_R, eye[2] + n[2] * EYE_R]),
      );
      s.normal.push(...n);
      colors.push(c);
      if (r && i < seg) {
        const o = r * (seg + 1) + i;
        const q = o - seg - 1;
        s.index.push(q, o, o + 1, q, o + 1, q + 1);
      }
    }
  });
  // A painted catchlight, up and to the same side in both eyes.
  const g: P = [eye[0] * side + 0.0065, eye[1] + 0.0062, eye[2] + EYE_R - 0.0008];
  const base = s.position.length / 3;
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * 6.2832;
    s.position.push(
      ...fromHead([
        g[0] + (i ? Math.cos(a) * 0.0034 : 0),
        g[1] + (i ? Math.sin(a) * 0.0034 : 0),
        g[2],
      ]),
    );
    s.normal.push(0, 0, 1);
    colors.push([2.2, 2.2, 2.1]);
    if (i > 1) s.index.push(base, base + i - 1, base + i);
  }
  s.index.push(base, base + 10, base + 1);
  let k = 0;
  add(s, { kind: 0, color: () => colors[k++]!, bones: { Head: 1 } }, false);
}

const count = out.position.length / 3;
// The same vertices in far fewer triangles, for shadow maps, where only the outline shows.
const [coarse] = MeshoptSimplifier.simplify(
  Uint32Array.from(out.index),
  Float32Array.from(out.position),
  3,
  15000,
  0.02,
  [],
) as [Uint32Array];
const full = out.index.length;
for (const i of coarse) out.index.push(i);
const header = { vertices: count, indices: out.index.length, full, joints: names };
const head8 = new TextEncoder().encode(
  JSON.stringify(header).padEnd(Math.ceil(JSON.stringify(header).length / 4) * 4, ' '),
);
// Interleaving buys nothing here; plain blocks, quantized: 16-bit positions over a 2.4 m cube.
const buf = new ArrayBuffer(4 + head8.length + count * 24 + out.index.length * 2 + 8);
const view = new DataView(buf);
view.setUint32(0, head8.length, true);
new Uint8Array(buf, 4).set(head8);
let o = 4 + head8.length;
const i16 = (v: number) => {
  view.setInt16(o, Math.round(clamp(v, -1, 1) * 32767), true);
  o += 2;
};
for (const v of out.position) i16(v / 2);
for (const v of out.normal) i16(v);
if (count % 2) o += 0;
for (let i = 0; i < count; i++)
  for (let k = 0; k < 3; k++)
    view.setUint8(o++, Math.round(Math.sqrt(clamp(out.color[i * 3 + k]! / 2.2)) * 255));
for (const v of out.kind) view.setUint8(o++, v);
for (const v of out.joints) view.setUint8(o++, v);
for (const v of out.weights) view.setUint8(o++, Math.round(v * 255));
if (count > 65535) throw new Error('too many vertices for 16-bit indices');
for (const v of out.index) {
  view.setUint16(o, v, true);
  o += 2;
}
const file = new URL('../../src/scenes/look-trial/body.bin', import.meta.url);
writeFileSync(file, new Uint8Array(buf, 0, o));
console.log(
  `${count} vertices, ${full / 3} triangles (${coarse.length / 3} in shadows), ${(o / 1024).toFixed(0)} KB`,
);
