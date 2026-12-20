/**
 * The Hollowman's body (#137, owner review): ONE continuous skinned mesh on ONE skeleton.
 *
 * The torso, neck and limbs are a single signed distance field (tapered segments, a gaunt ribbed
 * chest, knobbed joints) blended with smooth unions, so the shoulders and hips flow into the
 * limbs. Surface nets turn it into one closed surface. Twig fingers, trailing roots, the roots
 * and dead leaves in his hollow chest are added to the same geometry, rooted inside the body and
 * skinned to the same bones, so no part can move on its own or come apart.
 *
 * The face is a split-bark mask: two halves on their own bones (`maskL`, `maskR`), hinged at the
 * brow, with a crack between them that the puppet opens wider on each snap. His chest is a dark
 * hollow (no glow). His small cold eyes are separate points of light parented to the mask.
 *
 * Pure and seeded: the same seed always gives the same mesh (`@fch/shared` RNG, no
 * `Math.random()`). Kept free of WebGL so tests and tools can build it.
 */
import { createRng, type Rng } from '@fch/shared';
import {
  basisFrom,
  ellipsoidLocal,
  Field,
  norm,
  roundCone,
  segmentBounds,
  sphereBounds,
  toLocal,
  valueNoise,
  type Basis,
  type Primitive,
  type V3,
} from '../engine/mesh/sdf';
import { simplify } from '../engine/mesh/simplify';
import { axisSamples, keepLargestPiece, surfaceNets } from '../engine/mesh/surface-nets';

type Hand = 'L' | 'R';
type FingerBone = `finger${Hand}${0 | 1 | 2 | 3}_${0 | 1 | 2}`;
export type BoneName =
  | 'hips'
  | 'spine1'
  | 'spine2'
  | 'spine3'
  | 'neck0'
  | 'neck1'
  | 'neck2'
  | 'head'
  | 'maskL'
  | 'maskR'
  | `${'clavicle' | 'upperArm' | 'forearm' | 'hand' | 'thigh' | 'shin' | 'foot'}${Hand}`
  | FingerBone;

/** Bone names, in skeleton order. Parents always come before children. */
export const BONE_NAMES: readonly BoneName[] = [
  'hips',
  'spine1',
  'spine2',
  'spine3',
  'neck0',
  'neck1',
  'neck2',
  'head',
  'maskL',
  'maskR',
  ...(['L', 'R'] as const).flatMap((s): BoneName[] => [
    `clavicle${s}`,
    `upperArm${s}`,
    `forearm${s}`,
    `hand${s}`,
    ...([0, 1, 2, 3] as const).flatMap((f) =>
      ([0, 1, 2] as const).map((k): BoneName => `finger${s}${f}_${k}`),
    ),
  ]),
  ...(['L', 'R'] as const).flatMap((s): BoneName[] => [`thigh${s}`, `shin${s}`, `foot${s}`]),
];

export const FINGERS_PER_HAND = 4;
/** Finger segment lengths, knuckle to tip (metres): 0.44 m twig fingers. */
export const FINGER_SEGMENTS = [0.17, 0.15, 0.12] as const;

const B = (name: BoneName): number => BONE_NAMES.indexOf(name);

export interface BoneDef {
  readonly name: BoneName;
  readonly parent: number;
  /** Rest (bind) position in body space. Bind rotations are all identity. */
  readonly at: V3;
}

export interface HollowmanBody {
  readonly bones: readonly BoneDef[];
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Linear RGB. */
  readonly colors: Float32Array;
  readonly skinIndex: Uint16Array;
  readonly skinWeight: Float32Array;
  readonly indices: Uint32Array;
  /** Triangles of the continuous body surface (the rest are fingers, roots and leaves). */
  readonly bodyTriangles: number;
  /** Per finger (left hand first), its bone indices from knuckle to tip. */
  readonly fingers: readonly (readonly number[])[];
  /** The eyes: where each sits in body space and which mask bone carries it. */
  readonly eyes: readonly { readonly at: V3; readonly bone: number }[];
  /** Where his breath leaves the split in his mask (body space). */
  readonly mouth: V3;
}

// ---------------------------------------------------------------------------------------------
// The rest pose (agent's choice of proportions). Body space: feet at y = 0, facing +z. A heavy
// hunch with the hump as his highest point, a long neck jutting forward and down, arms that hang
// past his knees, and bent, digging legs. About 2.9 m tall.

const SIDE = { L: -1, R: 1 } as const;
type Side = keyof typeof SIDE;

const HEAD: V3 = [0, 2.58, 1.1];
/** Head frame: the long face leans forward, looking a little down. */
const HEAD_BASIS: Basis = basisFrom([0, 1, 0.3], [0, -0.1, 1]);
/** A point in the head frame, in body space. */
function headPoint(l: V3): V3 {
  const [r, u, f] = HEAD_BASIS;
  return [
    HEAD[0] + r[0] * l[0] + u[0] * l[1] + f[0] * l[2],
    HEAD[1] + r[1] * l[0] + u[1] * l[1] + f[1] * l[2],
    HEAD[2] + r[2] * l[0] + u[2] * l[1] + f[2] * l[2],
  ];
}

function knuckle(s: Side, f: number): V3 {
  const x = SIDE[s];
  const spread = (f - (FINGERS_PER_HAND - 1) / 2) * 0.026;
  return [x * 0.4 + x * spread * 0.4, 0.9 - Math.abs(spread) * 0.3, 0.8 + spread];
}

/** Direction of each finger at rest: down, splayed, a little forward (a reaching claw). */
function fingerDir(s: Side, f: number): V3 {
  const spread = (f - (FINGERS_PER_HAND - 1) / 2) * 0.32;
  return norm([SIDE[s] * 0.12, -1, 0.28 + spread]);
}

function restJoints(rng: Rng): Record<BoneName, V3> {
  const j: Partial<Record<BoneName, V3>> = {
    hips: [0, 1.8, 0],
    spine1: [0, 2.08, 0.06],
    spine2: [0, 2.36, 0.2],
    spine3: [0, 2.6, 0.42],
    neck0: [0, 2.72, 0.6],
    neck1: [0, 2.74, 0.79],
    neck2: [0, 2.68, 0.96],
    head: HEAD,
    // The mask halves hinge at the brow.
    maskL: headPoint([-0.02, 0.11, 0.07]),
    maskR: headPoint([0.02, 0.11, 0.07]),
  };
  for (const s of ['L', 'R'] as const) {
    const x = SIDE[s];
    j[`clavicle${s}`] = [x * 0.06, 2.6, 0.44];
    j[`upperArm${s}`] = [x * 0.31, 2.6, 0.44];
    j[`forearm${s}`] = [x * 0.46, 1.82, 0.6];
    j[`hand${s}`] = [x * 0.4, 1.02, 0.76];
    for (let f = 0; f < FINGERS_PER_HAND; f++) {
      let p = knuckle(s, f);
      let d = fingerDir(s, f);
      FINGER_SEGMENTS.forEach((len, k) => {
        j[`finger${s}${f}_${k}` as BoneName] = p;
        // Twig-like: each joint kinks a little, so no finger is straight.
        d = norm([d[0] + rng.float(-0.12, 0.12), d[1], d[2] + rng.float(-0.05, 0.18)]);
        p = [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len];
      });
    }
    j[`thigh${s}`] = [x * 0.13, 1.76, 0.02];
    j[`shin${s}`] = [x * 0.25, 0.98, 0.3];
    j[`foot${s}`] = [x * 0.21, 0.1, 0.0];
  }
  return j as Record<BoneName, V3>;
}

// ---------------------------------------------------------------------------------------------
// Colours (sRGB hex → linear). Near-black wood: in the moonlight he is a silhouette, and even
// a flashlight at arm's length finds dark bark rather than a pale shape.

function lin(hex: string): V3 {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255)];
}
const BARK = lin('#080605');
const MASK = lin('#110e0b');
const ROOT = lin('#060504');
const LEAF = lin('#181109');

// ---------------------------------------------------------------------------------------------
// The field.

interface Built {
  readonly prims: Primitive[];
  readonly cavity: (x: number, y: number, z: number) => number;
}

function buildPrimitives(j: Record<BoneName, V3>, rng: Rng): Built {
  const prims: Primitive[] = [];
  const PAD = 0.06;
  const seg = (a: V3, b: V3, ra: number, rb: number, bone: BoneName, k = 0.05, color = BARK) =>
    prims.push({
      d: roundCone(a, b, ra, rb),
      bounds: segmentBounds(a, b, Math.max(ra, rb), PAD + k),
      op: 'union',
      k,
      bone: B(bone),
      color,
    });
  const ball = (c: V3, r: number, bone: BoneName, k = 0.03) =>
    prims.push({
      d: (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r,
      bounds: sphereBounds(c, r + PAD + k),
      op: 'union',
      k,
      bone: B(bone),
      color: BARK,
    });
  const ellipsoid = (
    c: V3,
    basis: Basis,
    r: V3,
    bone: BoneName,
    k: number,
    extra?: (l: V3) => number,
  ) =>
    prims.push({
      d: (x, y, z) => {
        const l = toLocal(basis, c, x, y, z);
        return ellipsoidLocal(l, r) + (extra ? extra(l) : 0);
      },
      bounds: sphereBounds(c, Math.max(...r) + PAD + k),
      op: 'union',
      k,
      bone: B(bone),
      color: BARK,
    });

  // Pelvis and a sunken, gaunt waist.
  ellipsoid([0, 1.8, 0.0], basisFrom([0, 1, 0], [0, 0, 1]), [0.15, 0.12, 0.1], 'hips', 0.06);
  seg(j.hips, j.spine1, 0.085, 0.08, 'spine1', 0.07);

  // The ribcage: long and narrow, every rib standing out of the skin, leaning into the stoop.
  const ribUp = norm([0, j.spine3[1] - j.spine1[1], j.spine3[2] - j.spine1[2]]);
  const ribBasis = basisFrom(ribUp, [0, -0.5, 1]);
  const ribCenter: V3 = [0, 2.3, 0.26];
  ellipsoid(ribCenter, ribBasis, [0.19, 0.27, 0.15], 'spine2', 0.06, (l) => {
    // Rib ridges every 5.5 cm, strongest on the front and sides, fading at the spine.
    const band = Math.cos(((l[1] + 0.3) / 0.055) * Math.PI * 2) * 0.5 + 0.5;
    const front = Math.min(1, Math.max(0, (l[2] + 0.06) / 0.1));
    const span = Math.max(0, 1 - Math.abs(l[1] + 0.02) / 0.24);
    return -0.012 * band ** 3 * front * span + 0.006 * front * span;
  });
  // The heavy hunch: a hump of shoulder mass, broken by snapped branch stubs and splinters
  // instead of paired shoulder blades. They are deliberately lopsided (no two match, and none is
  // a rounded bump), so from below he reads as a broken, jagged crown of wood, never as ears.
  ellipsoid([0, 2.6, 0.32], basisFrom([0, 1, -0.4], [0, 0, 1]), [0.25, 0.19, 0.18], 'spine3', 0.08);
  const crown = rng.fork('crown');
  const stub = (from: V3, dir: V3, length: number, ra: number, rb: number, bone: BoneName) => {
    const d = norm([
      dir[0] + crown.float(-0.12, 0.12),
      dir[1] + crown.float(-0.1, 0.1),
      dir[2] + crown.float(-0.12, 0.12),
    ]);
    const len = length * crown.float(0.85, 1.15);
    const to: V3 = [from[0] + d[0] * len, from[1] + d[1] * len, from[2] + d[2] * len];
    seg(from, to, ra, rb, bone, 0.02);
    return to;
  };
  // Agent's choice: a long splintered stub with a side spur and a short spur on the left, a
  // snapped stump splitting into splinters on the right with a low side spike, and thin spikes
  // raking back off the spine between them.
  const longStub = stub([-0.12, 2.68, 0.3], [-0.45, 1, -0.55], 0.26, 0.05, 0.009, 'spine3');
  stub(longStub, [-0.9, 0.4, -0.2], 0.07, 0.012, 0.004, 'spine3');
  stub([-0.21, 2.62, 0.4], [-1, 0.55, 0.15], 0.12, 0.035, 0.008, 'spine3');
  const stump = stub([0.12, 2.69, 0.36], [0.95, 0.65, 0.35], 0.11, 0.044, 0.016, 'spine3');
  stub(stump, [0.5, 1, -0.3], 0.06, 0.014, 0.003, 'spine3');
  stub(stump, [-0.3, 1, 0.4], 0.045, 0.011, 0.003, 'spine3');
  stub([-0.06, 2.73, 0.27], [-0.1, 1, -0.3], 0.14, 0.024, 0.004, 'spine3');
  stub([0.21, 2.6, 0.42], [1, 0.35, 0.3], 0.1, 0.028, 0.005, 'spine3');
  stub([-0.02, 2.74, 0.34], [0.25, 1, 0.2], 0.08, 0.02, 0.004, 'spine3');
  stub([0.17, 2.66, 0.3], [0.8, 0.7, -0.4], 0.07, 0.022, 0.006, 'spine3');
  stub([0.03, 2.72, 0.2], [0.15, 0.55, -1], 0.22, 0.032, 0.005, 'spine3');
  // The spine column, filling the back between the pelvis, ribcage and hump.
  seg(j.spine1, j.spine2, 0.08, 0.085, 'spine2', 0.06);
  seg(j.spine2, j.spine3, 0.085, 0.1, 'spine3', 0.06);
  // Vertebrae knuckling out along the back of the neck and spine: visible joints.
  const spinal: V3[] = [];
  const chain: BoneName[] = ['spine1', 'spine2', 'spine3', 'neck0', 'neck1', 'neck2'];
  for (let i = 0; i < chain.length - 1; i++) {
    const a = j[chain[i]!];
    const b = j[chain[i + 1]!];
    for (const t of [0.25, 0.75])
      spinal.push([0, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  }
  spinal.forEach((p, i) => {
    const bone = chain[Math.floor(i / 2)]!;
    const back = i < 6 ? [0, 0.03, -0.12] : [0, 0.04, -0.01];
    ball([p[0], p[1] + back[1]!, p[2] + back[2]!], i < 6 ? 0.03 : 0.028, bone, 0.03);
  });

  // The long neck: jutting forward from the hump and dipping to the head.
  seg(j.spine3, j.neck0, 0.075, 0.06, 'neck0', 0.07);
  seg(j.neck0, j.neck1, 0.058, 0.05, 'neck1', 0.04);
  seg(j.neck1, j.neck2, 0.05, 0.045, 'neck2', 0.04);
  seg(j.neck2, HEAD, 0.045, 0.045, 'head', 0.04);

  // The head: a narrow skull behind the mask.
  const hb = HEAD_BASIS;
  const skull = headPoint([0, 0.05, -0.04]);
  ellipsoid(skull, hb, [0.085, 0.14, 0.1], 'head', 0.03);
  // The split-bark mask: two long, cracked halves joined under a heavy brow, parting toward a
  // splintered chin. Each half rides its own bone.
  const crackDirs: { a: V3; b: V3; side: number }[] = [];
  for (const s of ['L', 'R'] as const) {
    const x = SIDE[s];
    const bone = `mask${s}` as BoneName;
    const c = headPoint([x * 0.045, 0.0, 0.035]);
    prims.push({
      d: (px, py, pz) => {
        const l = toLocal(hb, HEAD, px, py, pz);
        // Narrow at the brow, widest at the cheek, tapering to the chin; flat across the front.
        const taper = 1 - (0.35 * Math.max(0, l[1] - 0.04)) / 0.16;
        const e = ellipsoidLocal(
          [(l[0] - x * 0.042) / taper, l[1], l[2] - 0.03],
          [0.058, 0.2, 0.075],
        );
        const flat = l[2] - 0.098;
        // Bark plates: deep vertical grain ridges across the mask.
        const grain = Math.abs(Math.sin(l[0] * 120 + Math.sin(l[1] * 22) * 0.9)) * 0.006;
        return Math.max(e, flat) + grain;
      },
      bounds: sphereBounds(c, 0.3),
      op: 'union',
      k: 0.02,
      bone: B(bone),
      color: MASK,
    });
    // The chin: each half ends in a long splintered point.
    seg(
      headPoint([x * 0.04, -0.08, 0.06]),
      headPoint([x * 0.02, -0.29, 0.03]),
      0.036,
      0.006,
      bone,
      0.03,
      MASK,
    );
    // Cracks across each half (subtracted grooves).
    for (let i = 0; i < 4; i++) {
      const y0 = rng.float(-0.18, 0.06);
      const a: V3 = [x * rng.float(0.012, 0.03), y0, 0.1];
      const b: V3 = [x * rng.float(0.06, 0.09), y0 + rng.float(-0.1, 0.05), 0.075];
      crackDirs.push({ a, b, side: x });
    }
  }
  // The crown: splintered bark shards and snapped twigs raking back off the skull, uneven in
  // number, length and lean (three on the left, two on the right), never a mirrored pair.
  const shards: [V3, V3, number][] = [
    [[-0.02, 0.13, -0.02], [-0.04, 0.31, -0.15], 0.024],
    [[-0.05, 0.11, -0.04], [-0.13, 0.22, -0.16], 0.02],
    [[-0.07, 0.07, -0.06], [-0.16, 0.1, -0.13], 0.014],
    [[0.03, 0.12, -0.03], [0.07, 0.19, -0.09], 0.026],
    [[0.06, 0.09, -0.06], [0.15, 0.2, -0.2], 0.016],
  ];
  for (const [a, b, r] of shards) {
    const jitter = (v: V3): V3 => [
      v[0] + crown.float(-0.015, 0.015),
      v[1] + crown.float(-0.015, 0.015),
      v[2] + crown.float(-0.015, 0.015),
    ];
    seg(headPoint(a), headPoint(jitter(b)), r, 0.004, 'head', 0.02, MASK);
  }
  // A heavy brow, scowling down to the split: the halves meet here and it shades the eyes.
  for (const x of [-1, 1]) {
    seg(
      headPoint([x * 0.085, 0.1, 0.07]),
      headPoint([x * 0.006, 0.065, 0.1]),
      0.022,
      0.024,
      'head',
      0.025,
      MASK,
    );
  }

  // Shoulders and arms: clavicles blend the arms into the hump; elbows and wrists are knobs.
  for (const s of ['L', 'R'] as const) {
    const c = (n: string) => j[`${n}${s}` as BoneName];
    seg(j.spine3, c('upperArm'), 0.07, 0.065, `clavicle${s}`, 0.08);
    ball(c('upperArm'), 0.068, `upperArm${s}`, 0.05);
    seg(c('upperArm'), c('forearm'), 0.058, 0.034, `upperArm${s}`, 0.04);
    ball(c('forearm'), 0.044, `forearm${s}`, 0.025);
    seg(c('forearm'), c('hand'), 0.038, 0.022, `forearm${s}`, 0.03);
    ball(c('hand'), 0.03, `hand${s}`, 0.02);
    // A long, bony palm down to the knuckles.
    const k1 = knuckle(s, 1);
    const k2 = knuckle(s, 2);
    const mid: V3 = [(k1[0] + k2[0]) / 2, (k1[1] + k2[1]) / 2, (k1[2] + k2[2]) / 2];
    seg(c('hand'), mid, 0.03, 0.03, `hand${s}`, 0.03);
    for (let f = 0; f < FINGERS_PER_HAND; f++) ball(knuckle(s, f), 0.017, `hand${s}`, 0.02);
  }

  // Legs: hips blend into long thighs, knobbed knees, thin shins, and splayed root feet.
  for (const s of ['L', 'R'] as const) {
    const c = (n: string) => j[`${n}${s}` as BoneName];
    seg(c('thigh'), c('shin'), 0.09, 0.048, `thigh${s}`, 0.07);
    ball(c('shin'), 0.055, `shin${s}`, 0.03);
    seg(c('shin'), c('foot'), 0.045, 0.026, `shin${s}`, 0.03);
    ball(c('foot'), 0.035, `foot${s}`, 0.02);
    const x = SIDE[s];
    seg(c('foot'), [x * 0.26, 0.025, 0.3], 0.03, 0.016, `foot${s}`, 0.02);
  }

  // The hollow where his heart should be: carved out of the front of the ribcage.
  const cavC: V3 = [0, 2.3, 0.39];
  const cavB = ribBasis;
  const cavR: V3 = [0.095, 0.16, 0.11];
  const cavity = (x: number, y: number, z: number) =>
    ellipsoidLocal(toLocal(cavB, cavC, x, y, z), cavR);
  prims.push({
    d: cavity,
    bounds: sphereBounds(cavC, 0.3),
    op: 'subtract',
    k: 0.03,
    bone: B('spine2'),
    color: BARK,
  });
  // The split down his mask, widening toward the chin and running deep into the head.
  prims.push({
    d: (px, py, pz) => {
      const l = toLocal(hb, HEAD, px, py, pz);
      const open = Math.min(1, Math.max(0, (0.08 - l[1]) / 0.3));
      const gap = 0.003 + 0.016 * open;
      return Math.max(Math.abs(l[0]) - gap, -(l[2] + 0.01), l[1] - 0.085);
    },
    bounds: sphereBounds(headPoint([0, -0.05, 0.06]), 0.32),
    op: 'subtract',
    k: 0.006,
    bone: B('head'),
    color: MASK,
  });
  // Eye sockets, deep under the brow, either side of the split.
  for (const x of [-1, 1]) {
    const c = headPoint([x * 0.034, 0.035, 0.105]);
    prims.push({
      d: (px, py, pz) => Math.hypot(px - c[0], py - c[1], pz - c[2]) - 0.027,
      bounds: sphereBounds(c, 0.05),
      op: 'subtract',
      k: 0.01,
      bone: B(x < 0 ? 'maskL' : 'maskR'),
      color: MASK,
    });
  }
  for (const { a, b, side } of crackDirs) {
    const pa = headPoint(a);
    const pb = headPoint(b);
    prims.push({
      d: roundCone(pa, pb, 0.008, 0.004),
      bounds: segmentBounds(pa, pb, 0.005, 0.02),
      op: 'subtract',
      k: 0.004,
      bone: B(side < 0 ? 'maskL' : 'maskR'),
      color: MASK,
    });
  }
  return { prims, cavity };
}

// ---------------------------------------------------------------------------------------------
// Tubes: fingers and roots share one generator, written straight into the mesh buffers.

interface Buffers {
  pos: number[];
  nrm: number[];
  col: number[];
  si: number[];
  sw: number[];
  idx: number[];
}

/** Bone influences for one vertex: up to four `[bone, weight]` pairs. */
type Influence = readonly (readonly [number, number])[];

function pushInfluence(buf: Buffers, inf: Influence): void {
  const total = inf.reduce((a, [, w]) => a + w, 0) || 1;
  for (let i = 0; i < 4; i++) {
    const e = inf[i];
    buf.si.push(e ? e[0] : 0);
    buf.sw.push(e ? e[1] / total : 0);
  }
}

/**
 * A tapered tube along `path` (closed at the tip), `sides` around. `radius(t)` and `influence(i)`
 * give each ring's radius (t = 0..1 along the path) and skinning.
 */
function tube(
  buf: Buffers,
  path: readonly V3[],
  radius: (t: number) => number,
  sides: number,
  color: (t: number) => V3,
  influence: (ring: number) => Influence,
): void {
  const base = buf.pos.length / 3;
  let prevN: V3 = [1, 0, 0];
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    const q = path[Math.min(path.length - 1, i + 1)]!;
    const o = path[Math.max(0, i - 1)]!;
    const tdir = norm([q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
    // Parallel transport keeps the rings from twisting.
    let n = norm(cross3(cross3(tdir, prevN), tdir));
    if (!Number.isFinite(n[0]) || Math.hypot(...n) < 0.5) n = norm(cross3(tdir, [0, 0, 1]));
    prevN = n;
    const bn = cross3(tdir, n);
    const t = i / (path.length - 1);
    const r = radius(t);
    const c = color(t);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const nx = n[0] * Math.cos(a) + bn[0] * Math.sin(a);
      const ny = n[1] * Math.cos(a) + bn[1] * Math.sin(a);
      const nz = n[2] * Math.cos(a) + bn[2] * Math.sin(a);
      buf.pos.push(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r);
      buf.nrm.push(nx, ny, nz);
      buf.col.push(...c);
      pushInfluence(buf, influence(i));
    }
  }
  for (let i = 0; i < path.length - 1; i++)
    for (let k = 0; k < sides; k++) {
      const a = base + i * sides + k;
      const b = base + i * sides + ((k + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      buf.idx.push(a, b, c, b, d, c);
    }
  // A pointed tip.
  const tip = path[path.length - 1]!;
  const prev = path[path.length - 2]!;
  const dir = norm([tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]]);
  const tipIndex = buf.pos.length / 3;
  const ext = radius(1) * 3;
  buf.pos.push(tip[0] + dir[0] * ext, tip[1] + dir[1] * ext, tip[2] + dir[2] * ext);
  buf.nrm.push(...dir);
  buf.col.push(...color(1));
  pushInfluence(buf, influence(path.length - 1));
  const last = base + (path.length - 1) * sides;
  for (let k = 0; k < sides; k++) buf.idx.push(last + k, last + ((k + 1) % sides), tipIndex);
}

function cross3(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** A drooping root: starts along `dir`, then sags and wanders. */
function rootPath(rng: Rng, start: V3, dir: V3, length: number, steps: number, sag: number): V3[] {
  const out: V3[] = [start];
  let d = norm(dir);
  let p = start;
  const step = length / steps;
  for (let i = 0; i < steps; i++) {
    d = norm([
      d[0] + rng.float(-0.25, 0.25),
      d[1] - sag + rng.float(-0.1, 0.1),
      d[2] + rng.float(-0.25, 0.25),
    ]);
    p = [p[0] + d[0] * step, Math.max(0.01, p[1] + d[1] * step), p[2] + d[2] * step];
    out.push(p);
  }
  return out;
}

/** March from `inside` along `dir` to the surface, and return a point just under it. */
function surfaceAnchor(field: Field, inside: V3, dir: V3, depth = 0.015): V3 {
  const d = norm(dir);
  let t = 0;
  for (
    let i = 0;
    i < 80 && field.at(inside[0] + d[0] * t, inside[1] + d[1] * t, inside[2] + d[2] * t) < 0;
    i++
  )
    t += 0.005;
  t = Math.max(0, t - depth);
  return [inside[0] + d[0] * t, inside[1] + d[1] * t, inside[2] + d[2] * t];
}

// ---------------------------------------------------------------------------------------------

/** Grid spacing (metres): coarse over the body, finer over the head, neck and chest. */
const CELL = 0.022;
const FINE = 0.012;
/** The continuous body's share of the 12–18k triangle budget (art direction → Budgets). */
export const BODY_TRIANGLES = 12_500;

const cache = new Map<string, HollowmanBody>();

/** Build (or reuse) the Hollowman's body for a seed. */
export function buildHollowmanBody(seed = 'hollowman'): HollowmanBody {
  const hit = cache.get(seed);
  if (hit) return hit;
  const body = generate(seed);
  cache.set(seed, body);
  return body;
}

function generate(seed: string): HollowmanBody {
  const rng = createRng(`hollowman-body/${seed}`);
  const joints = restJoints(rng.fork('joints'));
  const { prims, cavity } = buildPrimitives(joints, rng.fork('mask'));
  const noiseSeed = rng.fork('bark').int(0, 0x7fffffff);
  // Bark: long fibrous ridges with knots, as relief on the surface (and its normals).
  const bark = (x: number, y: number, z: number) => {
    const n = valueNoise(x * 26, y * 6, z * 26, noiseSeed);
    const ridge = 1 - Math.abs(2 * n - 1);
    const knot = valueNoise(x * 9, y * 9, z * 9, noiseSeed ^ 0x5bd1e995);
    return 0.0045 * ridge * ridge - 0.004 * Math.max(0, knot - 0.7);
  };
  const field = new Field(prims, bark);
  const [x0, y0, z0, x1, y1, z1] = field.bounds;
  const xs = axisSamples(x0, x1, CELL, FINE, [[-0.14, 0.14]]);
  const ys = axisSamples(Math.max(0, y0), y1, CELL, FINE, [[2.05, 2.9]]);
  const zs = axisSamples(z0, z1, CELL, FINE, [[0.15, 1.45]]);
  const surface = keepLargestPiece(simplify(surfaceNets(field, xs, ys, zs), BODY_TRIANGLES));

  const buf: Buffers = { pos: [], nrm: [], col: [], si: [], sw: [], idx: [] };
  const n = surface.positions.length / 3;
  for (let i = 0; i < n; i++) {
    const x = surface.positions[i * 3]!;
    const y = surface.positions[i * 3 + 1]!;
    const z = surface.positions[i * 3 + 2]!;
    const nn = field.normal(x, y, z);
    buf.pos.push(x, y, z);
    buf.nrm.push(...nn);
    // Skin weights and colour: a soft minimum over the nearby parts, so joints bend smoothly.
    const weights = new Map<number, number>();
    let cr = 0;
    let cg = 0;
    let cb = 0;
    let wsum = 0;
    let best = Infinity;
    const near: [Primitive, number][] = [];
    for (const k of field.candidates(x, y, z)) {
      const p = prims[k]!;
      if (p.op !== 'union') continue;
      const d = p.d(x, y, z);
      near.push([p, d]);
      best = Math.min(best, d);
    }
    for (const [p, d] of near) {
      const w = Math.exp(-(d - best) / 0.018);
      if (w < 1e-3) continue;
      weights.set(p.bone, (weights.get(p.bone) ?? 0) + w);
      cr += p.color[0] * w;
      cg += p.color[1] * w;
      cb += p.color[2] * w;
      wsum += w;
    }
    const top = [...weights.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    pushInfluence(buf, top);
    // Ambient occlusion from the field darkens creases, the split and the chest hollow.
    let occ = 0;
    for (let s = 1; s <= 4; s++) {
      const h = s * 0.018;
      occ += (h - field.at(x + nn[0] * h, y + nn[1] * h, z + nn[2] * h)) / (s * s);
    }
    const ao = Math.min(1, Math.max(0.08, 1 - occ * 9));
    const groove = 0.65 + 0.35 * valueNoise(x * 40, y * 8, z * 40, noiseSeed + 7);
    const hollow = Math.min(1, Math.max(0.05, (cavity(x, y, z) + 0.01) / 0.05));
    const k = (ao * groove * hollow) / (wsum || 1);
    buf.col.push(cr * k, cg * k, cb * k);
  }
  for (const i of surface.indices) buf.idx.push(i);
  const bodyTriangles = surface.indices.length / 3;

  const r = rng.fork('roots');
  const rigid = (bone: BoneName): Influence => [[B(bone), 1]];

  // Twig fingers: knobbed at every joint, tapering to points, with the odd side twig.
  const fingers: number[][] = [];
  for (const s of ['L', 'R'] as const) {
    for (let f = 0; f < FINGERS_PER_HAND; f++) {
      const bones = [0, 1, 2].map((k) => B(`finger${s}${f}_${k}` as BoneName));
      fingers.push(bones);
      const pts: V3[] = [];
      const ringBone: Influence[] = [];
      const start = joints[`hand${s}`];
      const kn = knuckle(s, f);
      // Rooted inside the palm, so the finger grows out of the hand.
      pts.push([
        kn[0] + (start[0] - kn[0]) * 0.15,
        kn[1] + (start[1] - kn[1]) * 0.15,
        kn[2] + (start[2] - kn[2]) * 0.15,
      ]);
      ringBone.push(rigid(`hand${s}`));
      for (let k = 0; k < 3; k++) {
        const a = joints[`finger${s}${f}_${k}` as BoneName];
        const end =
          k < 2
            ? joints[`finger${s}${f}_${k + 1}` as BoneName]
            : (() => {
                const prev = joints[`finger${s}${f}_1` as BoneName];
                const d = norm([a[0] - prev[0], a[1] - prev[1], a[2] - prev[2]]);
                const len = FINGER_SEGMENTS[2];
                return [a[0] + d[0] * len, a[1] + d[1] * len, a[2] + d[2] * len] as V3;
              })();
        const steps = 3;
        for (let i = 0; i < steps; i++) {
          const t = i / steps;
          pts.push([
            a[0] + (end[0] - a[0]) * t,
            a[1] + (end[1] - a[1]) * t,
            a[2] + (end[2] - a[2]) * t,
          ]);
          ringBone.push(
            i === 0
              ? [
                  [bones[k]!, 0.5],
                  [k === 0 ? B(`hand${s}`) : bones[k - 1]!, 0.5],
                ]
              : [[bones[k]!, 1]],
          );
        }
        if (k === 2) {
          pts.push(end);
          ringBone.push([[bones[2]!, 1]]);
        }
      }
      const count = pts.length;
      tube(
        buf,
        pts,
        (t) => {
          // A knuckle bulge at each joint ring.
          const i = Math.round(t * (count - 1));
          const knob = i > 0 && (i - 1) % 3 === 0 ? 1.35 : 1;
          return (0.011 - t * 0.008) * knob;
        },
        5,
        () => BARK,
        (i) => ringBone[i]!,
      );
      // The odd side twig off a middle segment.
      if (r.next() < 0.5) {
        const a = joints[`finger${s}${f}_1` as BoneName];
        const d = fingerDir(s, f);
        const path = rootPath(r, a, [d[0] + SIDE[s] * 0.6, d[1] * 0.3, d[2] + 0.3], 0.05, 2, 0.1);
        tube(
          buf,
          path,
          (t) => 0.004 * (1 - t * 0.7),
          4,
          () => BARK,
          () => [[bones[1]!, 1]],
        );
      }
    }
  }

  // Roots and tendrils trailing from his back, shoulders, arms and legs. Each is rooted inside
  // the body and rides the bone it grows from.
  const sprout = (
    bone: BoneName,
    inside: V3,
    out: V3,
    length: number,
    radius: number,
    sag: number,
  ) => {
    const start = surfaceAnchor(field, inside, out);
    const steps = Math.max(4, Math.round(length / 0.09));
    const path = rootPath(r, start, out, length, steps, sag);
    tube(
      buf,
      path,
      (t) => radius * (1 - t * 0.85),
      5,
      () => ROOT,
      () => rigid(bone),
    );
  };
  // From the hump, down his back: the longest drag toward the ground behind him.
  for (let i = 0; i < 6; i++) {
    const x = r.float(-0.16, 0.16);
    sprout(
      'spine3',
      [x * 0.5, 2.55, 0.34],
      [x * 2, 0.2, -1],
      r.float(0.9, 1.7),
      r.float(0.012, 0.02),
      0.35,
    );
  }
  for (let i = 0; i < 3; i++) {
    const x = r.float(-0.1, 0.1);
    sprout(
      'spine2',
      [x, 2.2, 0.2],
      [x * 3, -0.2, -1],
      r.float(0.6, 1.1),
      r.float(0.01, 0.016),
      0.4,
    );
  }
  for (const s of ['L', 'R'] as const) {
    const x = SIDE[s];
    const c = (n: string) => joints[`${n}${s}` as BoneName];
    // Shoulders and elbows.
    sprout(`upperArm${s}`, c('upperArm'), [x, 0.3, -0.4], r.float(0.4, 0.7), 0.012, 0.45);
    sprout(`upperArm${s}`, c('forearm'), [x * 0.6, -0.2, -1], r.float(0.35, 0.6), 0.01, 0.5);
    const mid: V3 = [
      (c('forearm')[0] + c('hand')[0]) / 2,
      (c('forearm')[1] + c('hand')[1]) / 2,
      (c('forearm')[2] + c('hand')[2]) / 2,
    ];
    sprout(`forearm${s}`, mid, [x, -0.3, -0.5], r.float(0.3, 0.5), 0.008, 0.5);
    // Shins: roots that reach down into the ground around his feet.
    const shin: V3 = [c('shin')[0] * 0.95, 0.55, c('shin')[2] * 0.6];
    sprout(`shin${s}`, shin, [x, -0.6, -0.4], 0.65, 0.012, 0.6);
    sprout(`shin${s}`, [shin[0], 0.35, shin[2] * 0.6], [x * 0.3, -0.5, 0.8], 0.45, 0.01, 0.6);
    sprout(`foot${s}`, c('foot'), [x * 0.6, -0.2, -0.8], 0.35, 0.012, 0.4);
    sprout(`foot${s}`, c('foot'), [x, -0.2, 0.3], 0.35, 0.011, 0.4);
  }

  // The hollow chest: roots threaded through it and dead leaves caught inside. Dark; no light.
  const cav: V3 = [0, 2.3, 0.33];
  for (let i = 0; i < 7; i++) {
    const a: V3 = [
      r.float(-0.08, 0.08),
      cav[1] + r.float(0.08, 0.14),
      cav[2] + r.float(-0.03, 0.03),
    ];
    const path = rootPath(
      r,
      a,
      [r.float(-0.5, 0.5), -1, r.float(-0.2, 0.5)],
      r.float(0.18, 0.3),
      5,
      0.1,
    );
    tube(
      buf,
      path,
      (t) => 0.009 * (1 - t * 0.7),
      5,
      () => ROOT,
      () => rigid('spine2'),
    );
  }
  // Ribs arching across the opening.
  for (const dy of [-0.07, 0.0, 0.07]) {
    const y = cav[1] + dy;
    const path: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const x = -0.11 + 0.22 * t;
      path.push([
        x,
        y - Math.sin(t * Math.PI) * 0.025,
        cav[2] + 0.07 + Math.sin(t * Math.PI) * 0.035,
      ]);
    }
    tube(
      buf,
      path,
      () => 0.008,
      5,
      () => BARK,
      () => rigid('spine2'),
    );
  }
  for (let i = 0; i < 26; i++) {
    const c: V3 = [
      r.float(-0.08, 0.08),
      cav[1] + r.float(-0.15, 0.04),
      cav[2] + r.float(-0.02, 0.06),
    ];
    leaf(buf, r, c, r.float(0.03, 0.05), rigid('spine2'));
  }

  // Everything caught inside the hollow is in its shadow: dark, never lit from within.
  for (let i = n; i < buf.pos.length / 3; i++) {
    const h = cavity(buf.pos[i * 3]!, buf.pos[i * 3 + 1]!, buf.pos[i * 3 + 2]!);
    const k = Math.min(1, Math.max(0.3, (h + 0.03) / 0.06));
    buf.col[i * 3]! *= k;
    buf.col[i * 3 + 1]! *= k;
    buf.col[i * 3 + 2]! *= k;
  }

  const eyes = (['L', 'R'] as const).map((s) => ({
    at: headPoint([SIDE[s] * 0.033, 0.035, 0.083]),
    bone: B(`mask${s}`),
  }));
  return {
    bones: BONE_NAMES.map((name) => ({ name, parent: parentOf(name), at: joints[name] })),
    positions: Float32Array.from(buf.pos),
    normals: Float32Array.from(buf.nrm),
    colors: Float32Array.from(buf.col),
    skinIndex: Uint16Array.from(buf.si),
    skinWeight: Float32Array.from(buf.sw),
    indices: Uint32Array.from(buf.idx),
    bodyTriangles,
    fingers,
    eyes,
    mouth: headPoint([0, -0.12, 0.12]),
  };
}

/** A curled dead leaf: a bent diamond, both faces. */
function leaf(buf: Buffers, rng: Rng, c: V3, size: number, inf: Influence): void {
  const a = rng.float(0, Math.PI * 2);
  const b = rng.float(-1, 1);
  const u = norm([Math.cos(a), b, Math.sin(a)]);
  const v = norm(cross3(u, [rng.float(-1, 1), 1, rng.float(-1, 1)]));
  const n = norm(cross3(u, v));
  const curl = size * 0.3;
  const pts: V3[] = [
    [c[0] - u[0] * size, c[1] - u[1] * size, c[2] - u[2] * size],
    [
      c[0] + v[0] * size * 0.4 + n[0] * curl,
      c[1] + v[1] * size * 0.4 + n[1] * curl,
      c[2] + v[2] * size * 0.4 + n[2] * curl,
    ],
    [c[0] + u[0] * size, c[1] + u[1] * size, c[2] + u[2] * size],
    [
      c[0] - v[0] * size * 0.4 + n[0] * curl,
      c[1] - v[1] * size * 0.4 + n[1] * curl,
      c[2] - v[2] * size * 0.4 + n[2] * curl,
    ],
  ];
  const shade = rng.float(0.5, 1);
  for (const side of [1, -1]) {
    const base = buf.pos.length / 3;
    for (const p of pts) {
      buf.pos.push(...p);
      buf.nrm.push(n[0] * side, n[1] * side, n[2] * side);
      buf.col.push(LEAF[0] * shade, LEAF[1] * shade, LEAF[2] * shade);
      pushInfluence(buf, inf);
    }
    if (side > 0) buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else buf.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
}

function parentOf(name: BoneName): number {
  const m = /^(clavicle|upperArm|forearm|hand|thigh|shin|foot)([LR])$/.exec(name);
  if (m) {
    const [, part, s] = m;
    const prev: Record<string, string> = {
      clavicle: 'spine3',
      upperArm: `clavicle${s}`,
      forearm: `upperArm${s}`,
      hand: `forearm${s}`,
      thigh: 'hips',
      shin: `thigh${s}`,
      foot: `shin${s}`,
    };
    return B(prev[part!]! as BoneName);
  }
  const f = /^finger([LR])(\d)_(\d)$/.exec(name);
  if (f) {
    const [, s, i, k] = f;
    return Number(k) === 0
      ? B(`hand${s}` as BoneName)
      : B(`finger${s}${i}_${Number(k) - 1}` as BoneName);
  }
  const chain: Partial<Record<BoneName, BoneName>> = {
    spine1: 'hips',
    spine2: 'spine1',
    spine3: 'spine2',
    neck0: 'spine3',
    neck1: 'neck0',
    neck2: 'neck1',
    head: 'neck2',
    maskL: 'head',
    maskR: 'head',
  };
  const p = chain[name];
  return p ? B(p) : -1;
}
