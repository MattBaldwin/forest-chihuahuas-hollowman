/**
 * The chihuahua's body (#63): one sculpt every type shares. Metres, y up, facing +z, 23 cm at the
 * withers. Proportions are a real apple-head chihuahua's; the attitude (low brows, enormous ears,
 * chest out, tail up) comes from the art direction: fierce, not fluffy.
 *
 * The mouth is sculpted open by `JAW_OPEN`, so its inside is real; the clips close it.
 */
import { cut, egg, join, limb, type Vec3, type Volume } from './field';

/** How far the jaw hangs open in the bind pose (radians). */
export const JAW_OPEN = 0.42;
export const WITHERS = 0.23;

/** Bones: name, parent, joint position in the bind pose. Every bind rotation is identity. */
const side = (s: 1 | -1, p: Vec3): Vec3 => [s * p[0], p[1], p[2]];
const LEFT_RIGHT = [
  ['L', 1],
  ['R', -1],
] as const;
export interface Bone {
  name: string;
  parent: string | null;
  at: Vec3;
}
const pairs: [string, string, Vec3][] = [
  ['Lid', 'Head', [0.0225, 0.2955, 0.146]],
  ['Ear', 'Head', [0.03, 0.318, 0.112]],
  ['EarTip', 'Ear', [0.052, 0.362, 0.108]],
  ['Shoulder', 'Chest', [0.024, 0.203, 0.062]],
  ['UpperArm', 'Shoulder', [0.032, 0.157, 0.088]],
  ['Forearm', 'UpperArm', [0.033, 0.12, 0.054]],
  ['Paw', 'Forearm', [0.031, 0.053, 0.064]],
  ['Thigh', 'Hips', [0.025, 0.182, -0.092]],
  ['Shin', 'Thigh', [0.036, 0.122, -0.062]],
  ['Hock', 'Shin', [0.033, 0.063, -0.121]],
];
const PAIRED = new Set(pairs.map((p) => p[0]));
export const SKELETON: readonly Bone[] = [
  { name: 'Root', parent: null, at: [0, 0, 0] },
  { name: 'Hips', parent: 'Root', at: [0, 0.195, -0.08] },
  { name: 'Spine', parent: 'Hips', at: [0, 0.2, -0.02] },
  { name: 'Chest', parent: 'Spine', at: [0, 0.2, 0.035] },
  { name: 'Neck', parent: 'Chest', at: [0, 0.213, 0.08] },
  { name: 'Head', parent: 'Neck', at: [0, 0.272, 0.107] },
  { name: 'Jaw', parent: 'Head', at: [0, 0.277, 0.128] },
  { name: 'Tail1', parent: 'Hips', at: [0, 0.207, -0.12] },
  { name: 'Tail2', parent: 'Tail1', at: [0, 0.236, -0.147] },
  { name: 'Tail3', parent: 'Tail2', at: [0, 0.272, -0.157] },
  { name: 'Tail4', parent: 'Tail3', at: [0, 0.304, -0.146] },
  ...pairs.flatMap(([name, parent, at]) =>
    LEFT_RIGHT.map(([tag, s]) => ({
      name: `${name}.${tag}`,
      parent: PAIRED.has(parent) ? `${parent}.${tag}` : parent,
      at: side(s, at),
    })),
  ),
];
export const joint = (name: string): Vec3 => SKELETON.find((b) => b.name === name)!.at;

/** What a part of the surface is, for the paint. */
export type Part = 'body' | 'leg' | 'paw' | 'head' | 'muzzle' | 'jaw' | 'ear' | 'tail' | 'brow';
export interface Piece extends Volume {
  part: Part;
}

/** Turn a point about the jaw's hinge, to sculpt the open jaw from its closed shape. */
const hinge = joint('Jaw');
export function openJaw(p: Vec3, angle = JAW_OPEN): Vec3 {
  const [dy, dz] = [p[1] - hinge[1], p[2] - hinge[2]];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [p[0], hinge[1] + dy * c - dz * s, hinge[2] + dy * s + dz * c];
}

/** The ears: 10 cm, broad at the base, cupped forward, flared like an alert bat's. */
export const EAR = {
  base: [0.0265, 0.312, 0.111] as Vec3,
  tip: [0.082, 0.409, 0.1] as Vec3,
  /** Which way the opening looks. */
  faces: [0.34, 0.02, 1] as Vec3,
  width: 0.0335,
  thick: 0.0019,
  cup: 0.02,
};
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const earLength = Math.hypot(...EAR.tip.map((v, k) => v - EAR.base[k]!));
const earUp = unit(EAR.tip.map((v, k) => v - EAR.base[k]!) as unknown as Vec3);
const earSide = unit(cross(earUp, EAR.faces));
const earFront = unit(cross(earSide, earUp));
/** Half width along the ear: full low down, a long leaf-shaped taper to a soft point. */
const earHalf = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return (
    EAR.width *
    Math.pow(1 - Math.pow(u, 1.9), 0.8) *
    (0.72 + 0.36 * Math.sin((Math.PI / 2) * Math.min(1, u * 3.4)))
  );
};
/** A point in the ear's own frame: across, along (0 base to 1 tip), out of the opening. */
export function earFrame(x: number, y: number, z: number): Vec3 {
  const p: Vec3 = [Math.abs(x) - EAR.base[0], y - EAR.base[1], z - EAR.base[2]];
  const dot = (a: Vec3) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2];
  return [dot(earSide), dot(earUp) / earLength, dot(earFront)];
}
function ear(s: 1 | -1): Volume['d'] {
  return (x, y, z) => {
    if (s * x < -0.01) return 0.05;
    const [w, t, n] = earFrame(s * x, y, z);
    const h = earHalf(t);
    const q = w / EAR.width;
    // Edges curl forward; the tip leans back a little.
    const curve = EAR.cup * q * q * (1 - 0.45 * t) - 0.006 * t * t + 0.001;
    const slope = Math.hypot(1, (2 * EAR.cup * q * (1 - 0.45 * t)) / EAR.width);
    // A rounded rim all the way round: the distance to the sheet, less its thickness.
    const thick = EAR.thick * (1.35 - 0.5 * t);
    const out = Math.max(Math.abs(w) - h, (t - 1) * earLength, -(t + 0.12) * earLength) + thick;
    return (Math.hypot((n - curve) / slope, Math.max(out, 0)) - thick) * 0.8;
  };
}

/** The eyes: big, forward, set under the brow. */
export const EYE = { at: [0.0222, 0.2955, 0.1445] as Vec3, r: 0.0116, look: unit([0.42, 0.02, 1]) };

const mid = (bone: string, part: Part, soft: number, d: Volume['d']): Piece => ({
  bone,
  part,
  soft,
  d,
});
const both = (bone: string, part: Part, soft: number, make: (s: 1 | -1) => Volume['d']) =>
  LEFT_RIGHT.map(([tag, s]) => mid(`${bone}.${tag}`, part, soft, make(s)));
const legs = (
  bone: string,
  part: Part,
  soft: number,
  a: Vec3,
  b: Vec3,
  ra: number,
  rb: number,
  flat = 1,
) => both(bone, part, soft, (s) => limb(side(s, a), side(s, b), ra, rb, flat));
const paw = (bone: string, x: number, z: number): Piece[] => [
  ...both(bone, 'paw', 0.005, (s) => egg([s * x, 0.0115, z], [0.0112, 0.0108, 0.0165], 0.1)),
  ...[-0.0108, -0.0038, 0.0038, 0.0108].flatMap((o) =>
    both(bone, 'paw', 0.0014, (s) =>
      egg([s * x + o, 0.0082, z + 0.0135 - Math.abs(o) * 0.42], [0.0044, 0.0074, 0.0092], -0.15),
    ),
  ),
];
/** The tail as a chain of short limbs along a smooth curve through its joints. */
function tail(): Piece[] {
  const pts: Vec3[] = [
    [0, 0.187, -0.1],
    joint('Tail1'),
    joint('Tail2'),
    joint('Tail3'),
    joint('Tail4'),
    [0, 0.332, -0.118],
    [0, 0.35, -0.08],
  ];
  const at = (u: number): Vec3 => {
    const i = Math.min(3, Math.floor(u));
    const f = u - i;
    const [a, b, c, d] = pts.slice(i, i + 4) as [Vec3, Vec3, Vec3, Vec3];
    return [1, 2].reduce<[number, number, number]>(
      (o, k) => {
        o[k] =
          0.5 *
          (2 * b[k]! +
            (c[k]! - a[k]!) * f +
            (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * f * f +
            (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * f * f * f);
        return o;
      },
      [0, 0, 0],
    );
  };
  const radius = (u: number) => 0.0125 - 0.0021 * u - 0.0068 * Math.max(0, u / 4) ** 5;
  const n = 16;
  return Array.from({ length: n }, (_, i) => {
    const [u0, u1] = [(i * 4) / n, ((i + 1) * 4) / n];
    const soft = i === 0 ? 0.012 : 0;
    return mid(
      `Tail${Math.floor(u0) + 1}`,
      'tail',
      soft,
      limb(at(u0), at(u1), radius(u0), radius(u1)),
    );
  });
}
const jawEgg = (c: Vec3, r: Vec3) => egg(openJaw(c), r, -JAW_OPEN);

export const PIECES: readonly Piece[] = [
  // Trunk: a deep chest pushed forward, a tight tuck-up, a small hard rump.
  mid('Chest', 'body', 0, egg([0, 0.179, 0.044], [0.0395, 0.05, 0.066], 0.1)),
  mid('Chest', 'body', 0.018, egg([0, 0.176, 0.083], [0.031, 0.041, 0.031], 0.25)),
  mid('Chest', 'body', 0.026, limb([0, 0.209, 0.056], [0, 0.198, -0.05], 0.0205, 0.018)),
  mid('Spine', 'body', 0.034, egg([0, 0.186, -0.03], [0.0315, 0.0325, 0.062], 0.1)),
  mid('Hips', 'body', 0.034, egg([0, 0.186, -0.086], [0.034, 0.0345, 0.041], -0.15)),
  // Neck: arched, held high.
  mid('Neck', 'body', 0.022, limb([0, 0.203, 0.07], [0, 0.262, 0.1], 0.0315, 0.0235, 0.95)),
  mid('Neck', 'body', 0.016, limb([0, 0.196, 0.094], [0, 0.254, 0.114], 0.0225, 0.0165)),
  // Forelegs.
  ...legs('Shoulder', 'leg', 0.014, [0.022, 0.2, 0.062], [0.03, 0.158, 0.086], 0.02, 0.0165),
  ...legs('UpperArm', 'leg', 0.012, [0.03, 0.158, 0.086], [0.0325, 0.122, 0.055], 0.0165, 0.0112),
  ...legs('Forearm', 'leg', 0.0035, [0.0325, 0.122, 0.055], [0.031, 0.054, 0.064], 0.0108, 0.0072),
  ...legs('Paw', 'leg', 0.0012, [0.031, 0.054, 0.064], [0.031, 0.02, 0.072], 0.0073, 0.0071),
  ...paw('Paw', 0.031, 0.081),
  // Hind legs: a round muscled thigh, a clear stifle and a sharp hock.
  ...both('Thigh', 'leg', 0.014, (s) =>
    egg([s * 0.026, 0.168, -0.088], [0.0185, 0.037, 0.033], -0.35),
  ),
  ...legs('Thigh', 'leg', 0.012, [0.026, 0.175, -0.088], [0.034, 0.126, -0.07], 0.024, 0.0148),
  ...legs('Shin', 'leg', 0.005, [0.034, 0.126, -0.07], [0.033, 0.066, -0.117], 0.0135, 0.0066),
  ...legs('Hock', 'leg', 0.0015, [0.033, 0.065, -0.1185], [0.033, 0.02, -0.106], 0.0073, 0.007),
  ...paw('Hock', 0.033, -0.097),
  // Tail: a sickle carried high.
  ...tail(),
  // Head: the apple dome, a hard stop, a short sharp muzzle.
  mid('Head', 'head', 0.012, egg([0, 0.3, 0.113], [0.0415, 0.0375, 0.044])),
  mid('Head', 'head', 0.012, egg([0, 0.287, 0.123], [0.0375, 0.026, 0.034])),
  ...LEFT_RIGHT.map(([, s]) =>
    mid('Head', 'head', 0.01, egg([s * 0.0235, 0.28, 0.131], [0.0165, 0.0155, 0.0215])),
  ),
  mid('Head', 'muzzle', 0.009, limb([0, 0.2855, 0.142], [0, 0.2822, 0.1765], 0.0178, 0.0088)),
  ...LEFT_RIGHT.map(([, s]) =>
    mid('Head', 'muzzle', 0.005, egg([s * 0.0058, 0.2778, 0.1705], [0.0086, 0.0082, 0.0155], 0.05)),
  ),
  // The brow: a ridge over each eye that drops toward the nose. This is the scowl.
  ...LEFT_RIGHT.map(([, s]) =>
    mid(
      'Head',
      'brow',
      0.009,
      limb([s * 0.008, 0.303, 0.1505], [s * 0.031, 0.3125, 0.1325], 0.0066, 0.0052),
    ),
  ),
  ...both('Ear', 'ear', 0.007, ear),
  // The jaw, hung open.
  mid('Jaw', 'jaw', 0.004, jawEgg([0, 0.2685, 0.14], [0.0185, 0.0095, 0.022])),
  mid(
    'Jaw',
    'jaw',
    0.005,
    limb(openJaw([0, 0.2665, 0.148]), openJaw([0, 0.2675, 0.1755]), 0.0098, 0.0066, 1.15),
  ),
];

/** Around an eye: outward, up, and along its look, from the middle of the ball. */
export const eyeSide = unit(cross([0, 1, 0], EYE.look));
export const eyeUp = cross(EYE.look, eyeSide);
export function eyeFrame(x: number, y: number, z: number): Vec3 {
  const p = [Math.abs(x) - EYE.at[0], y - EYE.at[1], z - EYE.at[2]];
  const dot = (a: Vec3) => a[0] * p[0]! + a[1] * p[1]! + a[2] * p[2]!;
  return [dot(eyeSide), dot(eyeUp), dot(EYE.look)];
}
/** The lid lines in the eye's frame: height against distance outward. */
export const lidTop = (u: number) => 0.0052 + 0.34 * u - 18 * u * u;
export const lidBottom = (u: number) => -0.0084 + 0.12 * u + 46 * u * u;
/** The opening between the lids: flat on top and slanted down toward the nose, a glare. */
function eyeOpening(x: number, y: number, z: number): number {
  const [u, v, w] = eyeFrame(x, y, z);
  const lids = -join(lidTop(u) - v, v - lidBottom(u), 0.002);
  return Math.max(lids, 0.002 - w) * 0.85;
}
const lids = LEFT_RIGHT.map(([, s]) =>
  egg([s * EYE.at[0], EYE.at[1], EYE.at[2]], [EYE.r + 0.0022, EYE.r + 0.0022, EYE.r + 0.0022]),
);
const sockets = LEFT_RIGHT.map(([, s]) =>
  egg([s * EYE.at[0], EYE.at[1], EYE.at[2]], [EYE.r + 0.0002, EYE.r + 0.0002, EYE.r + 0.0002]),
);
const throat = egg([0, 0.2695, 0.153], [0.0118, 0.0068, 0.024], 0.21 * -1);

/** The whole coat's surface. */
export function body(x: number, y: number, z: number): number {
  let d = 1;
  for (const p of PIECES) d = d === 1 ? p.d(x, y, z) : join(d, p.d(x, y, z), p.soft);
  if (z > 0.12 && y > 0.22) {
    d = cut(d, throat(x, y, z), 0.002);
    for (const l of lids) d = join(d, l(x, y, z), 0.005);
    d = cut(d, eyeOpening(x, y, z), 0.0012);
    for (const s of sockets) d = cut(d, s(x, y, z), 0.0004);
  }
  return d;
}
export const BOX: readonly [Vec3, Vec3] = [
  [-0.115, -0.006, -0.19],
  [0.115, 0.43, 0.215],
];
