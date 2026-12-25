/**
 * Sculpts the look trial's still figures (#315) and writes their `.bin` files beside `body.bin`:
 *   pnpm --filter @fch/client exec tsx scripts/look-trial/build-figures.ts
 *
 * Two of the Hollowed (one standing, one sitting in a camp chair) and a guardian chihuahua. Rough
 * studies of the style, not rigs: they hold one pose. Metres, feet at y = 0, facing +Z.
 */
import { createRequire } from 'node:module';
import { type Raw, writeBody } from './pack';
import {
  clamp,
  ellipsoid,
  limb,
  mesh,
  mix,
  type P,
  type Sdf,
  smax,
  smin,
  smooth,
  union,
} from './sdf';

const { MeshoptSimplifier } = await import(
  createRequire(new URL('../../../../tools/optimize-assets/package.json', import.meta.url)).resolve(
    'meshoptimizer',
  )
);
await MeshoptSimplifier.ready;

type Rgb = P;
const hex = (h: string): Rgb => {
  const n = Number.parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255) ** 2.2) as Rgb;
};
const lerp = (a: Rgb, b: Rgb, t: number): Rgb =>
  [0, 1, 2].map((i) => mix(a[i]!, b[i]!, clamp(t))) as Rgb;
const h1 = (i: number): number => {
  const v = Math.sin(i * 127.1 + 31.7) * 43758.5453;
  return v - Math.floor(v);
};

interface Part {
  sdf: Sdf;
  lo: P;
  hi: P;
  h: number;
  error: number;
  color: (p: P, n: P) => Rgb;
}

/** Meshes the parts, darkens where they crowd each other, and writes them as one body. */
function build(name: string, parts: readonly Part[], shadow: number, coarser = 1): void {
  const out: Raw = {
    position: [],
    normal: [],
    color: [],
    kind: [],
    joints: [],
    weights: [],
    index: [],
  };
  const near = (x: number, y: number, z: number) => {
    let d = 1;
    for (const w of parts) {
      const p = [x, y, z];
      const gap = Math.max(...p.map((v, i) => Math.max(w.lo[i]! - v, v - w.hi[i]!)));
      if (gap < d) d = Math.min(d, gap > 0 ? gap + 0.03 : w.sdf(x, y, z));
    }
    return d;
  };
  for (const part of parts) {
    const raw = mesh(part.sdf, part.lo, part.hi, part.h);
    const size = Math.max(...part.hi.map((v, i) => v - part.lo[i]!));
    const [index] = MeshoptSimplifier.simplifyWithAttributes(
      Uint32Array.from(raw.index),
      Float32Array.from(raw.position),
      3,
      Float32Array.from(raw.normal),
      3,
      [0.2, 0.2, 0.2],
      null,
      0,
      (part.error * coarser) / size,
      [],
    ) as [Uint32Array];
    const ids = new Map<number, number>();
    for (const i of index) {
      let id = ids.get(i);
      if (id === undefined) {
        id = out.position.length / 3;
        ids.set(i, id);
        const p = raw.position.slice(i * 3, i * 3 + 3) as P;
        const n = raw.normal.slice(i * 3, i * 3 + 3) as P;
        const reach = part.h * 6;
        let hide = 0;
        for (const r of [reach * 0.3, reach, reach * 2.2])
          hide += clamp((r - near(p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r)) / r) / 3;
        const shade = 1 - 0.7 * hide;
        const c = part.color(p, n);
        out.position.push(...p);
        out.normal.push(...n);
        out.color.push(c[0] * shade, c[1] * shade ** 1.15, c[2] * shade ** 1.2);
        out.kind.push(0);
        out.joints.push(0, 0, 0, 0);
        out.weights.push(1, 0, 0, 0);
      }
      out.index.push(id);
    }
  }
  writeBody(out, [], name, shadow);
}

// --- The Hollowed: a camper whose inside has gone ------------------------------------------------
interface Pose {
  hips: P;
  chest: P;
  neck: P;
  head: P;
  /** How far the head hangs to its left. */
  tilt: number;
  /** Per side, left (+X) then right: shoulder, elbow, wrist, fingertips. */
  arms: readonly [readonly [P, P, P, P], readonly [P, P, P, P]];
  /** Per side: hip, knee, ankle, toe. */
  legs: readonly [readonly [P, P, P, P], readonly [P, P, P, P]];
}
const STANDING: Pose = {
  hips: [0, 0.96, 0],
  chest: [0.015, 1.31, 0.02],
  neck: [0.035, 1.5, 0.07],
  head: [0.075, 1.63, 0.125],
  tilt: 0.42,
  arms: [
    [
      [0.205, 1.42, 0.03],
      [0.275, 1.1, 0],
      [0.265, 0.79, 0.07],
      [0.25, 0.54, 0.1],
    ],
    [
      [-0.18, 1.455, 0.03],
      [-0.255, 1.13, -0.03],
      [-0.275, 0.83, 0.05],
      [-0.27, 0.57, 0.1],
    ],
  ],
  legs: [
    [
      [0.09, 0.93, 0],
      [0.105, 0.5, 0.04],
      [0.12, 0.09, -0.01],
      [0.15, 0.04, 0.15],
    ],
    [
      [-0.09, 0.93, 0],
      [-0.085, 0.51, 0.07],
      [-0.1, 0.09, 0.05],
      [-0.07, 0.04, 0.21],
    ],
  ],
};
/** In a chair with its seat at 0.45 m: slumped, one arm hanging to the ground. */
const SITTING: Pose = {
  hips: [0, 0.56, -0.1],
  chest: [0.02, 0.92, -0.17],
  neck: [0.05, 1.12, -0.14],
  head: [0.115, 1.24, -0.11],
  tilt: 0.62,
  arms: [
    [
      [0.225, 1.03, -0.17],
      [0.36, 0.72, -0.16],
      [0.385, 0.4, -0.12],
      [0.39, 0.13, -0.1],
    ],
    [
      [-0.175, 1.07, -0.17],
      [-0.3, 0.78, -0.12],
      [-0.27, 0.68, 0.17],
      [-0.24, 0.6, 0.38],
    ],
  ],
  legs: [
    [
      [0.09, 0.55, -0.08],
      [0.12, 0.56, 0.36],
      [0.13, 0.1, 0.38],
      [0.16, 0.04, 0.54],
    ],
    [
      [-0.09, 0.55, -0.08],
      [-0.11, 0.57, 0.35],
      [-0.13, 0.1, 0.42],
      [-0.17, 0.04, 0.57],
    ],
  ],
};

const COAT = hex('#93a09a');
const COAT_LOW = hex('#46504a');
const SKIN = hex('#a7a48c');
const VOID = hex('#050607');
const ROOT = hex('#4a3527');
const DENIM = hex('#6a7883');
const HAIR = hex('#1d1a18');
const BOOT = hex('#38291f');

function hollowed(name: string, pose: Pose): void {
  const { hips, chest, neck, head } = pose;
  const holeAt: P = [chest[0] + 0.015, chest[1] + 0.02, chest[2]];
  const hole: Sdf = (x, y, z) => {
    const [u, v] = [x - holeAt[0], y - holeAt[1]];
    const a = Math.atan2(u, v);
    const r = 0.082 + 0.014 * Math.sin(a * 5 + 1) + 0.009 * Math.sin(a * 11);
    return Math.max(Math.hypot(u * 1.15, v * 0.8) - r, Math.abs(z - holeAt[2]) - 0.4);
  };
  const trunk = union(
    0.08,
    limb(hips, chest, 0.118, 0.135),
    limb(
      [chest[0], chest[1] + 0.05, chest[2]],
      [neck[0], neck[1] - 0.05, neck[2] - 0.02],
      0.12,
      0.062,
    ),
    limb(pose.arms[0][0], pose.arms[1][0], 0.056),
  );
  const coat: Sdf = (x, y, z) => {
    let d = trunk(x, y, z * 1 + 0);
    const skirt = limb(hips, [hips[0], hips[1] - 0.1, hips[2] + 0.01], 0.145, 0.165)(x, y, z);
    d = smin(d, skirt, 0.05);
    for (const [s, e, w] of pose.arms) {
      const cloth = Math.min(limb(s, e, 0.052, 0.046)(x, y, z), 9);
      const t: P = [mix(e[0], w[0], 0.8), mix(e[1], w[1], 0.8), mix(e[2], w[2], 0.8)];
      d = smin(d, smin(cloth, limb(e, t, 0.05, 0.048)(x, y, z), 0.03), 0.045);
    }
    d +=
      0.006 * Math.sin(y * 55 + 3 * Math.sin(x * 14 + z * 9)) + 0.004 * Math.sin(x * 60 + y * 23);
    // A hem in tatters.
    const a = Math.atan2(x - hips[0], z - hips[2]);
    const hem = hips[1] - 0.13 + 0.035 * Math.sin(a * 6) + 0.025 * Math.sin(a * 13 + 1);
    if (Math.hypot(x - hips[0], z - hips[2]) < 0.22) d = smax(d, hem - y, 0.01);
    return smax(d, -hole(x, y, z), 0.012);
  };
  const box3 = (pts: readonly P[], pad: number): [P, P] => [
    [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]!)) - pad) as P,
    [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]!)) + pad) as P,
  ];
  const parts: Part[] = [];
  const [cl, ch] = box3([hips, chest, neck, ...pose.arms.flatMap((a) => a.slice(0, 3))], 0.2);
  parts.push({
    sdf: coat,
    lo: cl,
    hi: ch,
    h: 0.0125,
    error: 0.005,
    color: (p) => {
      const inside = smooth(0.022, 0.002, hole(...p));
      const stain = smooth(0.13, 0.0, hole(...p) + 0.03 * Math.sin(p[0] * 40 + p[1] * 23));
      const low = smooth(chest[1], hips[1] - 0.1, p[1]);
      return lerp(
        lerp(lerp(COAT, COAT_LOW, 0.75 * low), hex('#251a16'), 0.8 * stain),
        VOID,
        inside,
      );
    },
  });
  // Roots have grown across the hole, and nothing else is in there.
  const roots: Sdf[] = [];
  for (let i = 0; i < 7; i++) {
    const a = h1(i) * 6.28;
    const b = a + 2.2 + h1(i + 9) * 1.8;
    const z = holeAt[2] + (h1(i + 20) - 0.5) * 0.17;
    const at = (t: number, r: number, dz: number): P => [
      holeAt[0] + Math.sin(t) * r,
      holeAt[1] + Math.cos(t) * r * 1.25,
      z + dz,
    ];
    const mid = at((a + b) / 2, 0.035, 0.03);
    roots.push(limb(at(a, 0.1, 0), mid, 0.0095, 0.006), limb(mid, at(b, 0.1, 0), 0.006, 0.009));
  }
  parts.push({
    sdf: union(0.006, ...roots),
    ...(() => {
      const [lo, hi] = box3([holeAt], 0.17);
      return { lo, hi };
    })(),
    h: 0.0062,
    error: 0.003,
    color: () => ROOT,
  });
  // Head: a skull under tight skin, sockets with nothing in them, a jaw that has come open.
  const [co, si] = [Math.cos(pose.tilt), Math.sin(pose.tilt)];
  const [cn, sn] = [Math.cos(0.32), Math.sin(0.32)]; // bowed
  const toHead = (x: number, y: number, z: number): P => {
    const [a, b, c] = [x - head[0], y - head[1], z - head[2]];
    const [u, v] = [a * co - b * si, a * si + b * co];
    return [u, v * cn + c * sn, c * cn - v * sn];
  };
  const socket = (x: number, y: number, z: number) =>
    ellipsoid([0.035, 0.002, 0.092], [0.021, 0.019, 0.032])(Math.abs(x), y, z);
  const mouth = ellipsoid([0, -0.092, 0.08], [0.021, 0.033, 0.04]);
  const face: Sdf = (x, y, z) => {
    let d = smin(
      ellipsoid([0, 0.035, 0], [0.081, 0.093, 0.096])(x, y, z),
      ellipsoid([0, -0.075, 0.035], [0.047, 0.075, 0.057])(x, y, z),
      0.04,
    );
    d = smin(d, limb([0.02, 0.026, 0.09], [0.055, 0.02, 0.07], 0.011)(Math.abs(x), y, z), 0.02);
    d = smin(d, ellipsoid([0.053, -0.035, 0.05], [0.017, 0.014, 0.024])(Math.abs(x), y, z), 0.02);
    d = smin(d, limb([0, 0.012, 0.096], [0, -0.032, 0.108], 0.008, 0.011)(x, y, z), 0.014);
    d = smax(d, -socket(x, y, z), 0.008);
    return smax(d, -mouth(x, y, z), 0.008);
  };
  const [hl, hh] = box3([head, neck], 0.19);
  parts.push({
    sdf: (x, y, z) =>
      smin(
        face(...toHead(x, y, z)),
        limb(
          [neck[0], neck[1] - 0.06, neck[2] - 0.02],
          [head[0], head[1] - 0.05, head[2] - 0.02],
          0.045,
          0.042,
        )(x, y, z),
        0.03,
      ),
    lo: hl,
    hi: hh,
    h: 0.006,
    error: 0.0022,
    color: (p) => {
      const q = toHead(...p);
      const gone = smooth(0.006, -0.001, Math.min(socket(...q), mouth(...q)));
      const crack = Math.max(0, Math.sin(q[0] * 95 + 4 * Math.sin(q[1] * 38))) ** 12;
      return lerp(lerp(SKIN, hex('#4c4638'), 0.55 * crack), VOID, gone);
    },
  });
  // Lank hair, hanging where the head hangs.
  const strands: Sdf[] = [
    (x, y, z) => {
      const q = toHead(x, y, z);
      return smax(
        ellipsoid([0, 0.042, -0.006], [0.087, 0.097, 0.1])(...q),
        0.02 + 0.55 * q[2] - q[1],
        0.02,
      );
    },
  ];
  for (let i = 0; i < 15; i++) {
    const a = 1.3 + (i / 14) * 3.68;
    const from: P = [Math.sin(a) * 0.075, 0.055, Math.cos(a) * 0.085];
    // Back to the world: undo the bow, then the tilt.
    const back = ([u, w, c]: P): P => {
      const v = w * cn - c * sn;
      const z = w * sn + c * cn;
      return [head[0] + u * co + v * si, head[1] - u * si + v * co, head[2] + z];
    };
    const top = back(from);
    const mid = back([Math.sin(a) * 0.094, -0.03, Math.cos(a) * 0.103]);
    const end: P = [mid[0] + 0.012 * (h1(i) - 0.5), mid[1] - 0.09 - 0.09 * h1(i + 5), mid[2]];
    strands.push(union(0.012, limb(top, mid, 0.02, 0.016), limb(mid, end, 0.016, 0.003)));
  }
  parts.push({
    sdf: union(0.008, ...strands),
    lo: [hl[0], hl[1] - 0.1, hl[2]],
    hi: hh,
    h: 0.0075,
    error: 0.0035,
    color: () => HAIR,
  });
  for (const [i, [, e, w, tip]] of pose.arms.entries()) {
    const fingers: Sdf[] = [
      limb([mix(e[0], w[0], 0.6), mix(e[1], w[1], 0.6), mix(e[2], w[2], 0.6)], w, 0.03, 0.021),
    ];
    const palm: P = [mix(w[0], tip[0], 0.3), mix(w[1], tip[1], 0.3), mix(w[2], tip[2], 0.3)];
    fingers.push(limb(w, palm, 0.023, 0.034));
    // Over-long, and not quite the right number of joints.
    for (let f = 0; f < 5; f++) {
      const z = (f - 2) * 0.019;
      const k = f === 4 ? 0.62 : 1 - 0.07 * Math.abs(f - 1.5);
      const knuckle: P = [palm[0], palm[1] - 0.012, palm[2] + z];
      const m: P = [
        mix(palm[0], tip[0], 0.5 * k) + 0.012,
        mix(palm[1], tip[1], 0.5 * k),
        mix(palm[2], tip[2], 0.5 * k) + z * 1.5,
      ];
      const t: P = [
        mix(palm[0], tip[0], k) - 0.012,
        mix(palm[1], tip[1], k),
        mix(palm[2], tip[2], k) + z * 1.8,
      ];
      fingers.push(limb(knuckle, m, 0.0115, 0.0095), limb(m, t, 0.0095, 0.0045));
    }
    const [lo, hi] = box3([e, w, tip], 0.09);
    parts.push({
      sdf: union(0.008, ...fingers),
      lo,
      hi,
      h: 0.0062,
      error: 0.0028,
      color: (p) =>
        lerp(
          SKIN,
          hex('#3b352b'),
          0.85 * smooth(0.12, 0, Math.hypot(p[0] - tip[0], p[1] - tip[1], p[2] - tip[2])) +
            0.04 * i,
        ),
    });
  }
  const legs: Sdf = (x, y, z) => {
    let d = limb([hips[0] - 0.05, hips[1], hips[2]], [hips[0] + 0.05, hips[1], hips[2]], 0.11)(
      x,
      y,
      z,
    );
    for (const [a, k, f] of pose.legs)
      d = smin(
        d,
        smin(limb(a, k, 0.083, 0.062)(x, y, z), limb(k, f, 0.062, 0.058)(x, y, z), 0.03),
        0.04,
      );
    return d + 0.003 * Math.sin(y * 46 + z * 60 + 3 * Math.sin(x * 24 + y * 9));
  };
  const joints = pose.legs.flat();
  const [ll, lh] = box3([hips, ...joints], 0.13);
  parts.push({
    sdf: legs,
    lo: [ll[0], 0.06, ll[2]],
    hi: lh,
    h: 0.0125,
    error: 0.005,
    color: (p) => lerp(DENIM, hex('#43372b'), 0.8 * smooth(0.45, 0.1, p[1])),
  });
  const boots = union(
    0,
    ...pose.legs.map(([, , f, t]) =>
      union(
        0.03,
        limb([f[0], 0.17, f[2]], [f[0], 0.07, f[2]], 0.056, 0.058),
        limb([f[0], 0.055, f[2]], [t[0], 0.045, t[2]], 0.05, 0.044),
      ),
    ),
  );
  parts.push({
    sdf: (x, y, z) => smax(boots(x, y, z), -y, 0.006),
    lo: [ll[0], -0.01, ll[2]],
    hi: [lh[0], 0.25, lh[2]],
    h: 0.011,
    error: 0.004,
    color: () => BOOT,
  });
  build(name, parts, 5400, 2.1);
}
hollowed('hollowed-standing', STANDING);
hollowed('hollowed-sitting', SITTING);

// --- A guardian: 23 cm at the shoulder, all ears and attention -----------------------------------
{
  const TAN = hex('#a8652f');
  const CREAM = hex('#d9b887');
  const DARK = hex('#3a2418');
  const side =
    (s: Sdf): Sdf =>
    (x, y, z) =>
      s(Math.abs(x), y, z);
  const legsOf = side(
    union(
      0.02,
      limb([0.036, 0.17, 0.07], [0.038, 0.1, 0.08], 0.026, 0.0145),
      limb([0.038, 0.1, 0.08], [0.037, 0.014, 0.078], 0.0135, 0.0125),
      limb([0.037, 0.013, 0.078], [0.037, 0.012, 0.096], 0.0145, 0.0125),
      limb([0.034, 0.165, -0.085], [0.041, 0.1, -0.066], 0.034, 0.018),
      limb([0.041, 0.1, -0.066], [0.042, 0.055, -0.108], 0.0165, 0.0115),
      limb([0.042, 0.055, -0.108], [0.041, 0.014, -0.096], 0.0115, 0.0125),
      limb([0.041, 0.013, -0.096], [0.041, 0.012, -0.077], 0.0145, 0.0125),
    ),
  );
  const torso = union(
    0.05,
    ellipsoid([0, 0.185, 0.05], [0.052, 0.062, 0.066]),
    ellipsoid([0, 0.185, -0.055], [0.043, 0.044, 0.075]),
    limb([0, 0.2, 0.075], [0, 0.285, 0.11], 0.045, 0.034),
  );
  const tail = union(
    0.012,
    limb([0, 0.21, -0.115], [0.004, 0.27, -0.155], 0.0135, 0.0125),
    limb([0.004, 0.27, -0.155], [0.012, 0.325, -0.135], 0.0125, 0.0105),
    limb([0.012, 0.325, -0.135], [0.02, 0.335, -0.1], 0.0105, 0.005),
  );
  const headAt: P = [0, 0.325, 0.125];
  const eyes = side(
    ellipsoid([0.029, headAt[1] - 0.001, headAt[2] + 0.043], [0.0128, 0.0128, 0.0128]),
  );
  const headOf: Sdf = (x, y, z) => {
    let d = ellipsoid([0, headAt[1] + 0.008, headAt[2]], [0.055, 0.05, 0.055])(x, y, z);
    d = smin(
      d,
      limb(
        [0, headAt[1] - 0.018, headAt[2] + 0.045],
        [0, headAt[1] - 0.024, headAt[2] + 0.082],
        0.022,
        0.014,
      )(x, y, z),
      0.022,
    );
    // Lids set in a frown.
    const ax = Math.abs(x);
    d = smin(
      d,
      limb(
        [0.012, headAt[1] + 0.009, headAt[2] + 0.055],
        [0.042, headAt[1] + 0.019, headAt[2] + 0.04],
        0.0075,
      )(ax, y, z),
      0.01,
    );
    return smax(d, -(eyes(x, y, z) - 0.0008), 0.003);
  };
  // Ears: broad blades turned out, a hollow down the front of each.
  const ear = side((x, y, z) => {
    const t = clamp((y - 0.355) / 0.085);
    const cx = mix(0.036, 0.074, t);
    const w = mix(0.0285, 0.0035, t ** 1.7);
    const u = (x - cx) * 0.92 - (z - 0.112) * 0.3;
    const v = (z - 0.112) * 0.92 + (x - cx) * 0.3;
    const bowl = 0.35 * Math.max(0, w - Math.abs(u));
    const d = Math.max(Math.abs(u) - w, Math.abs(v + bowl) - 0.0042);
    return smax(smax(d, y - 0.444, 0.006), 0.335 - y, 0.004) * 0.8;
  });
  const fur = (p: P): Rgb => {
    const [x, y, z] = p;
    let c = lerp(TAN, CREAM, smooth(0.05, 0.02, y) * 0.6);
    c = lerp(
      c,
      CREAM,
      0.9 * smooth(0.055, 0.1, z) * smooth(0.27, 0.2, y) * smooth(0.034, 0.014, Math.abs(x)),
    );
    c = lerp(
      c,
      CREAM,
      0.85 * smooth(headAt[2] + 0.035, headAt[2] + 0.06, z) * smooth(0.325, 0.3, y),
    );
    c = lerp(c, DARK, 0.5 * smooth(0.21, 0.24, y) * smooth(0.03, -0.02, z));
    return lerp(c, DARK, 0.4 * smooth(0.03, 0.012, y));
  };
  const nose = ellipsoid([0, headAt[1] - 0.015, headAt[2] + 0.096], [0.0092, 0.0072, 0.0075]);
  const scale = (s: Sdf): Sdf => s;
  build(
    'guardian',
    [
      {
        sdf: scale((x, y, z) =>
          smin(
            smin(smin(torso(x, y, z), legsOf(x, y, z), 0.022), headOf(x, y, z), 0.02),
            tail(x, y, z),
            0.014,
          ),
        ),
        lo: [-0.09, -0.005, -0.19],
        hi: [0.09, 0.4, 0.25],
        h: 0.0042,
        error: 0.0016,
        color: (p) => fur(p),
      },
      {
        sdf: ear,
        lo: [-0.1, 0.33, 0.06],
        hi: [0.1, 0.46, 0.16],
        h: 0.003,
        error: 0.0011,
        color: (p, n) =>
          n[2] > 0.35 ? hex('#b06a55') : lerp(TAN, DARK, 0.6 * smooth(0.4, 0.44, p[1])),
      },
      {
        sdf: nose,
        lo: [-0.02, 0.29, 0.2],
        hi: [0.02, 0.33, 0.24],
        h: 0.003,
        error: 0.001,
        color: () => hex('#120c0a'),
      },
      {
        // Eyes that look ahead: black, an amber ring, a spark of light.
        sdf: eyes,
        lo: [-0.05, headAt[1] - 0.02, headAt[2] + 0.02],
        hi: [0.05, headAt[1] + 0.02, headAt[2] + 0.065],
        h: 0.0017,
        error: 0.0003,
        color: ([x, y]) => {
          const [u, v] = [Math.abs(x) - 0.029, y - headAt[1] + 0.001];
          if (Math.hypot(x - Math.sign(x) * 0.029 - 0.003, v - 0.0035) < 0.0022) return [2, 2, 1.9];
          const q = Math.hypot(u, v);
          return lerp(
            hex('#0d0806'),
            hex('#b8701f'),
            smooth(0.0055, 0.0065, q) * smooth(0.0115, 0.0095, q),
          );
        },
      },
      {
        // A leather collar with one brass tag: somebody's guardian, on duty.
        sdf: (x, y, z) => {
          const [dy, dz] = [y - 0.248, z - 0.094];
          const along = dy * 0.92 + dz * 0.38;
          const across = dz * 0.92 - dy * 0.38;
          return Math.min(
            Math.hypot(Math.max(Math.abs(along) - 0.006, 0), Math.hypot(x, across) - 0.0425) -
              0.0035,
            ellipsoid([0, 0.222, 0.132], [0.0085, 0.0095, 0.004])(x, y, z),
          );
        },
        lo: [-0.06, 0.19, 0.03],
        hi: [0.06, 0.3, 0.16],
        h: 0.0034,
        error: 0.0012,
        color: (p) => (p[1] < 0.232 && p[2] > 0.128 ? hex('#e2b04c') : hex('#7c2620')),
      },
    ],
    2400,
  );
}
