import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, plank, tube, type TubeStop } from './builder';
import { CAMP, CAMPSITE, CHAIRS, clearing, darkness, trailDistance } from './layout';
import { chair } from './set';

/**
 * What people left in the forest (#315), scattered by rule: wherever you stand there is something
 * to look at, and none of it is quite right. Each is one shape in one material.
 */
const c = (hex: string) => new Color(hex);
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

const WOOD = c('#7d6148');
const PALE = c('#a98a66');
const ROPE = c('#c4ae84');
const BONE = c('#d8c6a0');
const BLACK = c('#000000');

export interface Trace {
  shape: BufferGeometry;
  /** Room it needs, kept clear of undergrowth (m). */
  clear: number;
  /** How close the player can get (m). */
  solid: number;
  /** Where its lantern hangs, if it has one. */
  lamp?: readonly [number, number, number];
}

const rod = (b: Builder, points: readonly Vector3[], r: number, k: Color, sides = 6, thin = 0.7) =>
  tube(
    b,
    points.map((at, i) => ({
      at,
      radius: r * (1 - (1 - thin) * (i / (points.length - 1))),
      color: k,
    })),
    sides,
  );

/** A cloth from a grid: `at(u, v)` places it, `shade` tints it; holes are cells left out. */
function cloth(
  b: Builder,
  cols: number,
  rows: number,
  at: (u: number, v: number) => Vector3,
  shade: (u: number, v: number) => Color,
  hole: (u: number, v: number) => boolean = () => false,
): void {
  const from = b.count;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const [u, v] = [i / cols, j / rows];
      b.vertex(at(u, v), V(0, 0, 1), shade(u, v), 0.5, 0.5); // one spot of the grain: none
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (hole((i + 0.5) / cols, (j + 0.5) / rows)) continue;
      const o = from + j * (cols + 1) + i;
      b.quad(o, o + cols + 1, o + cols + 2, o + 1);
    }
  b.smoothNormals(from);
}

/** A lantern: cage, glass and handle, hanging from `at`. */
function lantern(b: Builder, at: Vector3): readonly [number, number, number] {
  const iron = c('#3a3431');
  const glass = c('#f2dcae');
  const y = at.y - 0.42;
  rod(b, [V(at.x, at.y, at.z), V(at.x, at.y - 0.12, at.z)], 0.008, iron, 5, 1);
  const ring = (y0: number, r0: number, y1: number, r1: number, k: Color) =>
    tube(
      b,
      [
        { at: V(at.x, y + y0, at.z), radius: r0, color: k },
        { at: V(at.x, y + y1, at.z), radius: r1, color: k },
      ],
      10,
    );
  ring(0, 0.1, 0.045, 0.1, iron);
  ring(0.045, 0.07, 0.2, 0.08, glass);
  ring(0.2, 0.1, 0.3, 0.03, iron);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283;
    const [x, z] = [at.x + Math.cos(a) * 0.095, at.z + Math.sin(a) * 0.095];
    rod(b, [V(x, y + 0.03, z), V(x, y + 0.21, z)], 0.007, iron, 4, 1);
  }
  return [at.x, y + 0.12, at.z];
}

/** A leaning post with a lantern on its arm. Nobody has lived here for weeks; it is lit at night. */
function lanternPost(): Trace {
  const b = new Builder();
  rod(b, [V(0, -0.3, 0), V(0.05, 1.2, 0), V(0.14, 2.5, 0.02)], 0.065, WOOD, 8);
  rod(b, [V(0.12, 2.24, 0), V(0.42, 2.42, 0.02), V(0.74, 2.4, 0.03)], 0.034, WOOD, 6);
  rod(b, [V(0.08, 1.8, 0), V(0.42, 2.38, 0.02)], 0.022, PALE, 5);
  for (const y of [2.2, 2.25, 2.3])
    rod(b, [V(0.05, y, 0.075), V(0.2, y + 0.02, 0.07)], 0.012, ROPE, 4, 1);
  const lamp = lantern(b, V(0.68, 2.38, 0.03));
  return { shape: b.geometry(), clear: 1.5, solid: 0.2, lamp };
}

/** Washing still on the line. From far off they are people; one has a hole worn through its chest. */
function washing(): Trace {
  const b = new Builder();
  for (const s of [-1, 1])
    rod(b, [V(s * 1.75, -0.3, 0), V(s * 1.82, 2.15, 0.03 * s)], 0.05, WOOD, 7);
  const line = (x: number) => 2.02 - 0.2 * (1 - (x / 1.8) ** 2);
  rod(
    b,
    [-1.8, -0.9, 0, 0.9, 1.8].map((x) => V(x, line(x), 0)),
    0.01,
    ROPE,
    4,
    1,
  );
  const shirt = (x: number, k: Color, torn: boolean, turn: number) => {
    const y = line(x);
    const put = (px: number, py: number, pz: number) =>
      V(x + px * Math.cos(turn), y - py, pz + px * Math.sin(turn));
    const fade = (v: number, u: number) =>
      k.clone().multiplyScalar(1.02 - 0.3 * v + 0.1 * Math.sin(u * 17));
    cloth(
      b,
      10,
      12,
      (u, v) =>
        put(
          (u - 0.5) * (0.5 + 0.08 * v),
          v * 0.82 + 0.03 * Math.sin(u * 9) * v,
          0.05 * Math.sin(u * 8 + v * 3) * v,
        ),
      (u, v) => {
        const d = Math.hypot((u - 0.5) * 1.2, v - 0.36);
        return torn && d < 0.26 ? BLACK.clone().lerp(k, 0.12) : fade(v, u);
      },
      (u, v) => torn && Math.hypot((u - 0.5) * 1.2, v - 0.36) < 0.17 + 0.03 * Math.sin(u * 40),
    );
    for (const s of [-1, 1])
      cloth(
        b,
        3,
        8,
        (u, v) =>
          put(
            s * (0.22 + 0.11 * u + 0.1 * v + 0.05 * u * (1 - v)),
            0.02 + 0.05 * u + v * 0.72,
            0.05 * Math.sin(u * 5 + s) + 0.07 * v * s,
          ),
        (u, v) => fade(v, u),
      );
  };
  const trousers = (x: number, k: Color) => {
    for (const s of [-1, 1])
      cloth(
        b,
        5,
        10,
        (u, v) =>
          V(
            x + s * (0.02 + 0.17 * u + 0.03 * v),
            line(x) - v * 1.02,
            0.05 * Math.sin(u * 6 + v * 2 + s),
          ),
        (u, v) => k.clone().multiplyScalar(1 - 0.35 * v + 0.1 * Math.sin(u * 11)),
      );
  };
  shirt(-1.12, c('#d9cfb4'), true, 0.12);
  trousers(-0.28, c('#54697a'));
  shirt(0.92, c('#b2563f'), false, -0.1);
  return { shape: b.geometry(), clear: 2.3, solid: 1.1 };
}

/** A figure of branches and twine, taller than a person, with a ring where its chest should be. */
function effigy(): Trace {
  const b = new Builder();
  const rng = createRng('look-trial/effigy');
  const j = () => rng.float(-0.05, 0.05);
  rod(b, [V(0, -0.3, 0), V(0.03, 0.9, 0)], 0.05, WOOD, 7, 0.9);
  for (const s of [-1, 1]) {
    // Legs, then arms that hang too long.
    rod(b, [V(s * 0.3, -0.1, j()), V(s * 0.2, 0.5, 0.03), V(0.02, 1.02, 0)], 0.034, WOOD, 6);
    rod(
      b,
      [V(0, 1.9, 0), V(s * 0.46, 1.86, 0.03), V(s * 0.62, 1.3, 0.1), V(s * 0.6, 0.62, 0.2)],
      0.036,
      WOOD,
      6,
      0.45,
    );
    for (let k = 0; k < 4; k++)
      rod(
        b,
        [V(s * 0.6, 0.66, 0.19), V(s * (0.5 + 0.08 * k), 0.4 + j(), 0.24 + j())],
        0.01,
        PALE,
        4,
      );
  }
  // The ring: three hoops of twigs, and nothing inside.
  for (let h = 0; h < 3; h++) {
    const hoop: Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * 6.283;
      const r = 0.25 + 0.02 * h + 0.018 * Math.sin(a * 5 + h * 2);
      hoop.push(V(Math.cos(a) * r, 1.45 + Math.sin(a) * r * 1.35, 0.03 * (h - 1) + j() * 0.5));
    }
    rod(b, hoop, 0.021, h === 1 ? PALE : WOOD, 5, 1);
  }
  rod(b, [V(0.01, 1.78, 0), V(-0.02, 2.2, 0.03)], 0.03, WOOD, 6);
  // A bundle for a head, bound, tilted, with antlers of bare twig.
  tube(
    b,
    [0, 0.25, 0.6, 0.85, 1].map((t) => ({
      at: V(-0.03 - 0.06 * t, 2.08 + 0.36 * t, 0.03 + 0.05 * t),
      radius: 0.02 + 0.12 * Math.sin(Math.PI * (0.12 + 0.8 * t)),
      color: t === 0.25 || t === 0.6 ? ROPE : PALE,
    })),
    9,
    (a) => 1 + 0.12 * Math.sin(a * 6),
  );
  for (const s of [-1, 1])
    for (const [x, y] of [
      [0.32, 2.72],
      [0.16, 2.86],
    ] as const)
      rod(
        b,
        [V(-0.07, 2.38, 0.06), V(s * x * 0.7 - 0.05, 2.5, 0.05), V(s * x - 0.05, y + j(), 0.02)],
        0.014,
        WOOD,
        4,
        0.4,
      );
  return { shape: b.geometry(), clear: 1.8, solid: 0.4 };
}

/** One corner of a cabin, the rest gone: notched logs, a doorway into nothing, a fallen beam. */
function cabin(): Trace {
  const b = new Builder();
  const rng = createRng('look-trial/cabin');
  const tone = (k: Color) => k.clone().multiplyScalar(rng.float(0.8, 1.15));
  for (let i = 0; i < 10; i++) {
    const y = 0.1 + i * 0.235;
    // Each course is shorter than the one below, broken off unevenly.
    const long = 3.4 * (1 - (i / 11) ** 2.2) * rng.float(0.86, 1.05);
    const side = 2.5 * (1 - (i / 10) ** 1.8) * rng.float(0.82, 1.05);
    // The door: courses 0..7 leave a gap in the long wall.
    const parts: [number, number][] =
      i < 8 && long > 1.9
        ? [
            [-0.18, 0.85],
            [1.75, long],
          ]
        : [[-0.18, long]];
    for (const [a, z] of parts)
      if (z - a > 0.15)
        rod(b, [V(a, y, 0), V(z, y + rng.float(-0.02, 0.02), 0)], 0.125, tone(WOOD), 8, 0.95);
    if (side > 0.4)
      rod(b, [V(0, y + 0.115, 0.18), V(0, y + 0.115, -side)], 0.125, tone(WOOD), 8, 0.95);
  }
  for (const x of [0.86, 1.74])
    plank(b, V(x, -0.05, 0.02), V(x, 2.02, 0.02), 0.13, 0.3, tone(PALE), V(1, 0, 0));
  plank(b, V(0.76, 2.04, 0.02), V(1.84, 2.0, 0.02), 0.3, 0.13, tone(PALE));
  // Nothing at all behind the door, by day or night.
  const id = [V(0.92, 0, -0.06), V(1.7, 0, -0.06), V(1.7, 1.98, -0.06), V(0.92, 1.98, -0.06)].map(
    (p) => b.vertex(p, V(0, 0, 1), BLACK, 0, 0),
  );
  b.quad(id[0]!, id[1]!, id[2]!, id[3]!);
  rod(b, [V(2.5, 0.06, 1.1), V(0.3, 1.1, 0.35), V(-0.6, 1.62, 0.1)], 0.11, tone(WOOD), 8);
  return { shape: b.geometry(), clear: 2.9, solid: 1.4 };
}

/** A tarp shelter with one corner down, and a bedroll pulled halfway out of it. */
function shelter(): Trace {
  const b = new Builder();
  const dark = c('#3f5a4c');
  const light = c('#7f9a6c');
  rod(b, [V(-1.15, -0.2, 0), V(-1.1, 1.62, 0)], 0.04, WOOD, 6);
  rod(b, [V(1.15, -0.2, 0.2), V(1.0, 1.35, 0.1)], 0.04, WOOD, 6);
  rod(b, [V(-1.1, 1.56, 0), V(1.0, 1.3, 0.1)], 0.02, ROPE, 5, 1);
  cloth(
    b,
    32,
    16,
    (u, v) => {
      const x = -1.25 + 2.4 * u;
      const ridge = 1.58 - 0.26 * u - 0.12 * Math.sin(Math.PI * u);
      const y = ridge * (1 - v) ** 0.9 + 0.1 * Math.sin(Math.PI * v) * Math.sin(u * 7);
      return V(x + 0.12 * v * Math.sin(u * 5), Math.max(0.03, y), -1.7 * v + 0.06);
    },
    (u, v) => {
      // Sun-bleached along the ridge, creased, and green-black with damp where it meets the ground.
      const crease = Math.abs(Math.sin(u * 15 + 2.5 * Math.sin(v * 4))) ** 6;
      const damp = Math.max(0, v - 0.55 - 0.12 * Math.sin(u * 9)) * 1.6;
      return dark
        .clone()
        .lerp(light, 0.85 * (1 - v) + 0.14 * Math.sin(u * 13 + v * 5))
        .multiplyScalar(1 - 0.42 * crease)
        .lerp(c('#2b2f26'), Math.min(0.8, damp));
    },
    (u, v) => Math.abs(u - 0.6 - 0.12 * v) < 0.035 * Math.sin(Math.PI * v), // a slit
  );
  cloth(
    b,
    14,
    4,
    (u, v) =>
      V(-1.25 + 2.4 * u, 1.55 - 0.26 * u - 0.12 * Math.sin(Math.PI * u) - 0.28 * v, 0.07 + 0.1 * v),
    (u) => dark.clone().lerp(light, 0.6 + 0.12 * Math.sin(u * 13)),
  );
  // The bedroll, dragged out into the open.
  cloth(
    b,
    6,
    12,
    (u, v) =>
      V(
        -0.3 + 0.72 * (u - 0.5) + 0.25 * v * v,
        0.04 + 0.15 * Math.sin(Math.PI * u) * (1 - 0.6 * v) + 0.03 * Math.sin(v * 12),
        -0.9 + 2.3 * v,
      ),
    (u, v) => c('#a8563c').multiplyScalar(0.75 + 0.3 * Math.sin(Math.PI * u) - 0.15 * v),
  );
  return { shape: b.geometry(), clear: 2.3, solid: 1 };
}

/** A pack torn open against a stake, its insides trailing away from it. */
function pack(): Trace {
  const b = new Builder();
  const rng = createRng('look-trial/pack');
  const hide = c('#a87431');
  const deep = c('#5d3a1c');
  rod(b, [V(-0.18, -0.2, -0.16), V(-0.3, 1.45, -0.3)], 0.035, WOOD, 6);
  tube(
    b,
    [0, 0.05, 0.3, 0.6, 0.8, 0.9].map((t) => ({
      at: V(-0.12 * t, 0.02 + 0.62 * t, -0.12 * t),
      radius: [0.1, 0.23, 0.27, 0.25, 0.2, 0.13][[0, 0.05, 0.3, 0.6, 0.8, 0.9].indexOf(t)]!,
      color: deep.clone().lerp(hide, 0.35 + 0.65 * t),
    })),
    14,
    (a) => 1 + 0.1 * Math.cos(a * 2) + 0.05 * Math.sin(a * 5),
  );
  // Torn from top to bottom: the dark of the inside, with a lip.
  const slit = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const w = 0.12 * Math.sin(Math.PI * (0.1 + 0.85 * t));
    const [y, z] = [0.08 + 0.42 * t, 0.295 - 0.06 * t - 0.12 * (t - 0.4) ** 2];
    return [V(-w, y, z), V(w * 0.8, y, z)].map((p) => b.vertex(p, V(0, 0, 1), BLACK, 0, 0));
  });
  for (let k = 0; k < slit.length - 1; k++)
    b.quad(slit[k]![0]!, slit[k]![1]!, slit[k + 1]![1]!, slit[k + 1]![0]!);
  rod(b, [V(-0.3, 1.18, -0.28), V(-0.05, 0.8, -0.05), V(0.12, 0.56, 0.02)], 0.018, deep, 5, 1);
  // Clothes and paper dragged off in a line.
  const colors = ['#c9bd9c', '#6b8191', '#b2563f', '#d9cfb4', '#c9bd9c'];
  colors.forEach((hex, i) => {
    const [x, z] = [0.15 + 0.16 * i + rng.float(-0.08, 0.08), 0.55 + 0.42 * i];
    const [w, h, a] = [rng.float(0.13, 0.24), rng.float(0.16, 0.3), rng.float(0, 3)];
    cloth(
      b,
      4,
      4,
      (u, v) => {
        const [p, q] = [(u - 0.5) * 2 * w, (v - 0.5) * 2 * h];
        return V(
          x + p * Math.cos(a) - q * Math.sin(a),
          0.05 + 0.05 * Math.sin(u * 6 + i) * Math.sin(v * 5 + i),
          z + p * Math.sin(a) + q * Math.cos(a),
        );
      },
      (u, v) => c(hex).multiplyScalar(0.8 + 0.25 * Math.sin(u * 5 + v * 4)),
    );
  });
  return { shape: b.geometry(), clear: 1.6, solid: 0.35 };
}

/** One more chair, on its own, much too close to a tree. It faces the trunk. */
function loneChair(): Trace {
  const { wood, cloth: seat } = chair('#cfc3a2');
  const b = new Builder();
  rod(b, [V(0, -0.2, 1.05), V(0.03, 1.1, 1.02), V(-0.05, 2.3, 1.08)], 0.12, c('#54433a'), 9);
  rod(b, [V(0.02, 1.7, 1.04), V(0.5, 2.0, 1), V(0.8, 2.05, 1.05)], 0.04, c('#54433a'), 6);
  const lamp = lantern(b, V(0.66, 2.02, 1.02));
  const shape = mergeGeometries([wood, seat!, b.geometry()])!;
  return { shape, clear: 1.9, solid: 0.7, lamp };
}

/** A trail sign. The arrow has been turned to the trees, and the name scratched out. */
function sign(): Trace {
  const b = new Builder();
  rod(b, [V(0, -0.3, 0), V(-0.05, 1.5, 0.02)], 0.06, WOOD, 7, 0.95);
  const board = (y: number, x0: number, x1: number, dip: number, k: Color) => {
    plank(b, V(x0, y, 0.07), V(x1, y - dip, 0.07), 0.05, 0.24, k, V(0, 1, 0));
    for (let i = 0; i < 5; i++) {
      const x = x0 + (x1 - x0) * (0.18 + 0.15 * i);
      const at = y - (dip * (x - x0)) / (x1 - x0);
      plank(
        b,
        V(x, at - 0.07, 0.102),
        V(x + 0.07, at + 0.07, 0.102),
        0.008,
        0.022,
        c('#1c1512'),
        V(0, 0, 1),
      );
    }
  };
  board(1.32, -0.42, 0.62, 0.1, PALE);
  board(1.0, -0.5, 0.36, -0.12, PALE.clone().multiplyScalar(0.8));
  return { shape: b.geometry(), clear: 1.5, solid: 0.2 };
}

export const TRACES = { lanternPost, washing, effigy, cabin, shelter, pack, loneChair, sign };
export type TraceKind = keyof typeof TRACES;

export interface Left {
  kind: TraceKind;
  x: number;
  z: number;
  yaw: number;
}

/**
 * Where they go: anywhere off the trail and clear of the trees, at least `GAP` apart, facing the
 * nearest stretch of trail. Neighbours differ, and the dark places get only what stands and waits.
 */
const GAP = 7.6;
export function leaveTraces(
  trees: readonly { x: number; z: number; r: number }[],
  line: readonly { x: number; z: number }[],
  rng: Rng = createRng('look-trial/traces'),
): Left[] {
  const out: Left[] = [];
  const last: Partial<Record<TraceKind, { x: number; z: number }[]>> = {};
  const dark: TraceKind[] = ['effigy', 'loneChair', 'lanternPost'];
  const common: TraceKind[] = [
    'lanternPost',
    'pack',
    'effigy',
    'washing',
    'shelter',
    'sign',
    'loneChair',
    'cabin',
  ];
  const needs: Record<TraceKind, number> = {
    lanternPost: 0.9,
    pack: 0.9,
    sign: 0.9,
    effigy: 1.2,
    loneChair: 1.3,
    washing: 2,
    shelter: 1.9,
    cabin: 2.6,
  };
  for (let i = 0; i < 9000; i++) {
    const [x, z] = [rng.float(-30, 30), rng.float(-72, 27)];
    const d = trailDistance(x, z);
    if (d < 2.4 || out.some((o) => Math.hypot(o.x - x, o.z - z) < GAP)) continue;
    if (
      clearing(x, z, { ...CAMP, r: CAMP.r - 0.5 }, 1) > 0 ||
      clearing(x, z, { ...CAMPSITE, r: CAMPSITE.r + 1.5 }, 1) > 0 ||
      clearing(x, z, { ...CHAIRS, r: 4 }, 1) > 0
    )
      continue;
    const room = Math.min(...trees.map((t) => Math.hypot(t.x - x, t.z - z)), d - 0.9);
    const pool = darkness(x, z) > 0.4 ? dark : common;
    // Of those that fit, the kind whose nearest twin is farthest away.
    let kind: TraceKind | null = null;
    let best = -1;
    for (const k of pool) {
      if (needs[k] > room) continue;
      const twin = Math.min(99, ...(last[k] ?? []).map((o) => Math.hypot(o.x - x, o.z - z)));
      const want = twin + rng.float(0, 6);
      if (want > best) [kind, best] = [k, want];
    }
    if (!kind) continue;
    let near = line[0]!;
    for (const p of line)
      if (Math.hypot(p.x - x, p.z - z) < Math.hypot(near.x - x, near.z - z)) near = p;
    const yaw = Math.atan2(near.x - x, near.z - z) + rng.float(-0.45, 0.45);
    out.push({ kind, x, z, yaw });
    (last[kind] ??= []).push({ x, z });
  }
  return out;
}

/** Each figure's x, z, foot height, size and turn. */
const THREE_HUNG = [
  [0, 0, 2.75, 0.95, 0.3],
  [0.75, 0.35, 3.25, 0.75, 1.1],
  [-0.6, 0.5, 3.45, 0.66, -0.5],
] as const;

/** A long rag knotted to a bough, torn off something red. */
export function rag(up = 3.6): BufferGeometry {
  const b = new Builder();
  rod(b, [V(0, 2.2, 0), V(0.02, up, 0)], 0.008, ROPE, 4, 1);
  for (const [s, long] of [
    [1, 1],
    [-1, 0.68],
  ] as const)
    cloth(
      b,
      3,
      9,
      (u, v) => {
        const w = 0.05 + 0.09 * v;
        const a = 0.5 * s + 1.7 * v;
        const side = (u - 0.5) * 2 * w;
        return V(
          s * 0.09 * v + side * Math.cos(a),
          2.24 - long * v - (v > 0.95 ? 0.09 * Math.sin(u * 19) : 0),
          side * Math.sin(a) + 0.05 * Math.sin(v * 7),
        );
      },
      (u, v) => c('#b23a2c').multiplyScalar(1.05 - 0.4 * v + 0.16 * Math.sin(u * 9 + v * 4)),
    );
  return b.geometry();
}

/** Sticks lashed into the shape of a person, arms out, nearly a metre tall. */
export function stickman(up = 3.6): BufferGeometry {
  const b = new Builder();
  const stick = (x0: number, y0: number, x1: number, y1: number, r = 0.036, k = BONE) =>
    rod(b, [V(x0, y0, r * 0.6), V(x1, y1, -r * 0.6)], r, k, 5, 0.6);
  stick(0.02, 2.36, -0.02, 1.62, 0.042);
  stick(-0.36, 2.06, 0.38, 2.14);
  stick(0, 1.68, -0.24, 1.16);
  stick(0, 1.68, 0.22, 1.12);
  stick(-0.13, 2.4, 0.11, 2.24, 0.026);
  stick(-0.11, 2.22, 0.13, 2.42, 0.026);
  for (const y of [2.1, 1.67]) rod(b, [V(-0.05, y, 0), V(0.05, y, 0)], 0.055, ROPE, 5, 1);
  rod(b, [V(0, 2.32, 0), V(0.02, up, 0)], 0.011, ROPE, 3, 1);
  return b.geometry();
}

/** Little figures of bound twigs hung over the way, turning on their strings: the lowest at 2.6 m. */
export function hanging(
  strung: readonly (readonly [number, number, number, number, number])[] = THREE_HUNG,
  up = 6.4,
): BufferGeometry {
  const b = new Builder();
  const rng = createRng('look-trial/hanging');
  for (const [x, z, y, size, turn] of strung) {
    const at = (px: number, py: number, pz = 0) =>
      V(
        x + (px * Math.cos(turn) - pz * Math.sin(turn)) * size,
        y + py * size,
        z + (px * Math.sin(turn) + pz * Math.cos(turn)) * size,
      );
    rod(b, [at(0, 0.92), V(x + 0.05, up, z)], 0.008, ROPE, 4, 1);
    rod(b, [at(0, 0.3), at(0.01, 0.92)], 0.026 * size, WOOD, 6);
    for (const s of [-1, 1]) {
      rod(b, [at(0, 0.32), at(s * 0.13, 0.12, 0.03), at(s * 0.15, -0.12)], 0.02 * size, WOOD, 5);
      rod(b, [at(0, 0.72), at(s * 0.24, 0.66, 0.02), at(s * 0.3, 0.32)], 0.019 * size, WOOD, 5);
    }
    const hoop = Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10) * 6.283;
      return at(Math.cos(a) * 0.11, 0.54 + Math.sin(a) * 0.14, 0.02 + rng.float(-0.01, 0.01));
    });
    rod(b, hoop, 0.012 * size, PALE, 4, 1);
    tube(
      b,
      [0, 0.3, 0.7, 1].map((t) => ({
        at: at(0.02 * t, 0.8 + 0.2 * t),
        radius: size * (0.015 + 0.065 * Math.sin(Math.PI * (0.1 + 0.8 * t))),
        color: t === 0.3 ? ROPE : PALE,
      })),
      7,
    );
  }
  return b.geometry();
}

/** Someone very tall, a long way back among the trees. Gone when you come closer. */
export function watcher(): BufferGeometry {
  const b = new Builder();
  const k = BLACK;
  for (const s of [-1, 1]) {
    rod(b, [V(s * 0.13, 0, 0), V(s * 0.11, 0.75, 0.03), V(s * 0.08, 1.5, 0)], 0.06, k, 6, 1.2);
    rod(
      b,
      [V(s * 0.17, 2.32, 0), V(s * 0.29, 1.75, 0.02), V(s * 0.25, 0.92, 0.08)],
      0.05,
      k,
      6,
      0.5,
    );
  }
  tube(
    b,
    [
      [1.42, 0.12],
      [1.75, 0.13],
      [2.15, 0.19],
      [2.36, 0.17],
      [2.45, 0.06],
      [2.54, 0.05],
      [2.62, 0.1],
      [2.76, 0.115],
      [2.88, 0.07],
      [2.91, 0.01],
    ].map(([y, radius]) => ({ at: V(y! > 2.5 ? 0.05 : 0, y!, 0.02), radius: radius!, color: k })),
    10,
  );
  return b.geometry();
}

/** By the fire: wood half split with the axe still in it, one boot on its side, a dropped mug. */
export function campLeavings(): BufferGeometry {
  const b = new Builder();
  const rng = createRng('look-trial/leavings');
  const cut = c('#d9b27c');
  const bark = c('#6b5442');
  const steel = c('#9aa3a5');
  const disc = (at: Vector3, r: number, n: Vector3, k: Color) => {
    const [x, y] = [V(n.y, n.z, n.x).cross(n).normalize(), V()];
    y.crossVectors(n, x);
    const mid = b.vertex(at, n, k.clone().multiplyScalar(0.75), 0, 0);
    const ring = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * 6.283;
      const p = at
        .clone()
        .addScaledVector(x, Math.cos(a) * r)
        .addScaledVector(y, Math.sin(a) * r);
      return b.vertex(p, n, k, Math.cos(a) * 0.1, Math.sin(a) * 0.1);
    });
    ring.forEach((o, i) => b.index.push(mid, o, ring[(i + 1) % 12]!));
  };
  // The block and the axe.
  tube(
    b,
    [
      { at: V(0, -0.05, 0), radius: 0.31, color: bark },
      { at: V(0, 0.42, 0), radius: 0.27, color: bark },
    ],
    14,
    (a) => 1 + 0.04 * Math.sin(a * 5) + 0.02 * Math.sin(a * 11),
  );
  disc(V(0, 0.42, 0), 0.275, V(0, 1, 0), cut);
  rod(b, [V(0.05, 0.6, 0.02), V(0.42, 0.93, 0.1), V(0.62, 1.04, 0.14)], 0.02, c('#a87d4c'), 6, 1);
  plank(b, V(-0.05, 0.42, 0), V(0.09, 0.66, 0.04), 0.035, 0.17, steel, V(1, 0, 0));
  // Split billets thrown down round it.
  for (let i = 0; i < 9; i++) {
    const a = 0.6 + i * 0.74 + rng.float(-0.2, 0.2);
    const r = rng.float(0.5, 0.95);
    const [x, z, t] = [Math.cos(a) * r, Math.sin(a) * r, rng.float(0, 3.1)];
    const y = 0.06 + (i % 4 === 3 ? 0.1 : 0);
    const half = V(Math.cos(t) * 0.2, rng.float(-0.03, 0.03), Math.sin(t) * 0.2);
    const at = V(x, y, z);
    plank(b, at.clone().sub(half), at.clone().add(half), 0.13, 0.1, i % 3 ? cut : bark);
  }
  return b.geometry();
}

/** A walking boot lying on its side, laces out: about life size. */
export function boot(): BufferGeometry {
  const b = new Builder();
  const hide = c('#7b4a2b');
  const sole = c('#2c2422');
  const shaft: TubeStop[] = [
    { at: V(0.23, 0.05, 0), radius: 0.03, color: hide },
    { at: V(0.2, 0.055, 0), radius: 0.055, color: hide },
    { at: V(0.1, 0.06, 0), radius: 0.062, color: hide },
    { at: V(0.02, 0.06, 0.02), radius: 0.062, color: hide },
    { at: V(-0.04, 0.06, 0.09), radius: 0.06, color: hide },
    { at: V(-0.05, 0.06, 0.24), radius: 0.066, color: c('#94603a') },
    { at: V(-0.05, 0.06, 0.23), radius: 0.052, color: BLACK },
    { at: V(-0.05, 0.06, 0.16), radius: 0.002, color: BLACK },
  ];
  tube(b, shaft, 12);
  plank(b, V(-0.09, 0.06, -0.045), V(0.25, 0.055, -0.06), 0.11, 0.03, sole);
  rod(b, [V(0.05, 0.12, 0.07), V(0.12, 0.02, 0.17), V(0.24, 0.015, 0.15)], 0.005, PALE, 4, 1);
  return b.geometry();
}
