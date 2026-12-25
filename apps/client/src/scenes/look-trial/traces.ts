import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, plank, tube, type TubeStop } from './builder';
import {
  CAMP,
  CAMPSITE,
  CHAIRS,
  clearing,
  DARK_PLACES,
  darkness,
  STANDING,
  trailDistance,
} from './layout';
import type { Tree } from './grove';
import { FIXED, fillViews, type Lure } from './lures';
import { stone } from './plants';
import { CLOTH_UV } from './material';
import { chair, tent } from './set';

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
  /** What glows at night: a lantern's glass, a window. */
  glass?: BufferGeometry;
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

/**
 * A cloth from a grid: `at(u, v)` places it, `shade` tints it; holes are cells left out. Given
 * `edge`, the grid round a hole is pulled onto its true outline, so a tear is ragged, not blocky.
 */
function cloth(
  b: Builder,
  cols: number,
  rows: number,
  at: (u: number, v: number) => Vector3,
  shade: (u: number, v: number) => Color,
  hole: (u: number, v: number) => boolean = () => false,
  edge?: (u: number, v: number) => readonly [number, number],
): void {
  const from = b.count;
  const out = (i: number, j: number) => hole((i + 0.5) / cols, (j + 0.5) / rows);
  const rim = (i: number, j: number) => {
    const n = [out(i, j), out(i - 1, j), out(i, j - 1), out(i - 1, j - 1)].filter(Boolean).length;
    return n > 0 && n < 4;
  };
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const [u, v] = edge && rim(i, j) ? edge(i / cols, j / rows) : [i / cols, j / rows];
      b.vertex(at(u, v), V(0, 0, 1), shade(u, v), CLOTH_UV, CLOTH_UV);
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (out(i, j)) continue;
      const o = from + j * (cols + 1) + i;
      b.quad(o, o + cols + 1, o + cols + 2, o + 1);
    }
  b.smoothNormals(from);
}

/** Marks a whole piece as cloth. */
function asCloth(g: BufferGeometry): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, CLOTH_UV, CLOTH_UV);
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
/** The flame's glass on its own, so it shows from as far as the post does. */
function flame([x, y, z]: readonly [number, number, number]): BufferGeometry {
  const b = new Builder();
  const k = c('#ffffff');
  tube(
    b,
    [-0.075, 0, 0.075].map((h, i) => ({
      at: V(x, y + h, z),
      radius: i === 1 ? 0.09 : 0.074,
      color: k,
    })),
    8,
  );
  return b.geometry();
}

function lanternPost(): Trace {
  const b = new Builder();
  rod(b, [V(0, -0.3, 0), V(0.05, 1.2, 0), V(0.14, 2.5, 0.02)], 0.065, WOOD, 8);
  rod(b, [V(0.12, 2.24, 0), V(0.42, 2.42, 0.02), V(0.74, 2.4, 0.03)], 0.034, WOOD, 6);
  rod(b, [V(0.08, 1.8, 0), V(0.42, 2.38, 0.02)], 0.022, PALE, 5);
  for (const y of [2.2, 2.25, 2.3])
    rod(b, [V(0.05, y, 0.075), V(0.2, y + 0.02, 0.07)], 0.012, ROPE, 4, 1);
  const lamp = lantern(b, V(0.68, 2.38, 0.03));
  return { shape: b.geometry(), clear: 1.5, solid: 0.2, lamp, glass: flame(lamp) };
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
    // Where the chest was: torn open from the inside, the edge in rags.
    const [cu, cv] = [0.5, 0.37];
    const reach = (a: number) =>
      0.17 + 0.03 * Math.sin(a * 5 + 1) + 0.028 * Math.sin(a * 11) + 0.02 * Math.sin(a * 19 + 2);
    const from = (u: number, v: number) =>
      [Math.hypot((u - cu) * 0.8, v - cv), Math.atan2(v - cv, (u - cu) * 0.8)] as const;
    cloth(
      b,
      torn ? 26 : 10,
      torn ? 30 : 12,
      (u, v) =>
        put(
          (u - 0.5) * (0.5 + 0.08 * v),
          v * 0.82 + 0.03 * Math.sin(u * 9) * v,
          0.05 * Math.sin(u * 8 + v * 3) * v,
        ),
      (u, v) => {
        const [d, a] = from(u, v);
        // A stain that has soaked outwards, unevenly.
        const old = torn ? Math.max(0, 1 - (d - reach(a)) / (0.07 + 0.03 * Math.sin(a * 4))) : 0;
        return fade(v, u).lerp(c('#5a3a2a'), 0.75 * Math.min(1, old));
      },
      (u, v) => {
        const [d, a] = from(u, v);
        return torn && d < reach(a);
      },
      (u, v) => {
        const [, a] = from(u, v);
        return [cu + (Math.cos(a) * reach(a)) / 0.8, cv + Math.sin(a) * reach(a)];
      },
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
  const sheet = (u: number, v: number) => {
    const x = -1.25 + 2.4 * u;
    const ridge = 1.58 - 0.26 * u - 0.12 * Math.sin(Math.PI * u);
    const y =
      ridge * (1 - v) ** 0.9 +
      0.1 * Math.sin(Math.PI * v) * Math.sin(u * 7) -
      0.16 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u);
    return V(x + 0.12 * v * Math.sin(u * 5), Math.max(0.03, y), -1.7 * v + 0.06);
  };
  cloth(
    b,
    32,
    16,
    sheet,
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
  // Seams down the cloth and a cord round its hem.
  const line = (points: Vector3[], k: Color) =>
    rod(
      b,
      points.map((p) => p.add(V(0, 0.012, 0))),
      0.011,
      k,
      4,
      1,
    );
  const run = Array.from({ length: 13 }, (_, i) => i / 12);
  for (const u of [0.22, 0.44, 0.8])
    line(
      run.map((v) => sheet(u, v)),
      c('#26352d'),
    );
  line(
    run.map((u) => sheet(u, 0.98)),
    ROPE,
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
  const canvas = c('#6f7a4c');
  const deep = c('#3b4430');
  const leather = c('#6b4428');
  rod(b, [V(-0.18, -0.2, -0.3), V(-0.24, 1.45, -0.36)], 0.035, WOOD, 6);
  const from = b.count;
  // A canvas sack with square shoulders, slumped back on its stake.
  const boxy = (a: number) => (Math.cos(a) ** 4 + Math.sin(a) ** 4) ** -0.22;
  const sack = (at: Vector3, high: number, wide: number, k: Color) =>
    tube(
      b,
      [0, 0.02, 0.12, 0.45, 0.8, 0.94, 1].map((t, i) => ({
        at: at.clone().add(V(-0.05 * t, high * t, -0.1 * t)),
        radius: wide * [0.05, 0.9, 1, 1.03, 0.95, 0.8, 0.05][i]!,
        color: deep.clone().lerp(k, 0.35 + 0.65 * t),
      })),
      20,
      (a) => boxy(a) * (1 + 0.018 * Math.sin(a * 7)),
    );
  sack(V(0, 0.01, 0), 0.66, 0.235, canvas);
  sack(V(0.02, 0.04, 0.2), 0.27, 0.12, canvas.clone().multiplyScalar(0.86));
  sack(V(0.27, 0.05, 0.02), 0.3, 0.09, canvas.clone().multiplyScalar(0.8));
  // Its lid thrown back, and the dark of the inside.
  const mouth = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => {
    const a = (i / 10) * 6.283;
    const r = 0.19 * boxy(a);
    return b.vertex(
      V(-0.05 + Math.cos(a) * r, 0.675, -0.1 + Math.sin(a) * r),
      V(0, 1, 0),
      BLACK,
      0,
      0,
    );
  });
  for (let k = 1; k < 9; k++) b.index.push(mouth[0]!, mouth[k + 1]!, mouth[k]!);
  cloth(
    b,
    8,
    6,
    (u, v) =>
      V(
        -0.05 + (u - 0.5) * 0.44,
        0.67 + 0.16 * Math.sin(v * 2.3) - 0.2 * v * v + 0.012 * Math.sin(u * 14),
        -0.28 - 0.26 * v,
      ),
    (u, v) => canvas.clone().multiplyScalar(0.72 + 0.35 * v + 0.06 * Math.sin(u * 11)),
  );
  // Straps: two down the front with buckles, one torn loose.
  for (const x of [-0.12, 0.13]) {
    rod(
      b,
      [V(x, 0.62, 0.1), V(x, 0.42, 0.225), V(x, 0.12, 0.25), V(x, 0.03, 0.22)],
      0.014,
      leather,
      5,
      1,
    );
    plank(b, V(x, 0.36, 0.25), V(x, 0.42, 0.24), 0.05, 0.02, c('#b9a36a'));
  }
  rod(
    b,
    [V(-0.2, 0.58, -0.05), V(-0.42, 0.3, 0.1), V(-0.46, 0.03, 0.3), V(-0.3, 0.02, 0.48)],
    0.016,
    leather,
    5,
    1,
  );
  for (let k = from; k < b.count; k++) [b.uv[k * 2], b.uv[k * 2 + 1]] = [CLOTH_UV, CLOTH_UV];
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
  asCloth(seat!);
  const shape = mergeGeometries([wood, seat!, b.geometry()])!;
  return { shape, clear: 1.9, solid: 0.7, lamp, glass: flame(lamp) };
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

/** Boots set down one behind the other, neatly, walking off the way into the trees. */
function boots(): Trace {
  const parts = [0, 1, 2, 3, 4, 5].map((i) => {
    const g = upright();
    g.rotateY(Math.PI + (i % 2 ? 0.16 : -0.12));
    g.translate(i % 2 ? 0.13 : -0.13, 0, 0.75 - i * 0.42);
    return g;
  });
  return { shape: mergeGeometries(parts)!, clear: 1.25, solid: 0.4 };
}

/** One boot on its sole, toe to +z, empty. */
function upright(): BufferGeometry {
  const b = new Builder();
  const hide = c('#7b4a2b');
  tube(
    b,
    (
      [
        [0, 0.05, 0.26, 0.028, hide],
        [0, 0.055, 0.23, 0.055, hide],
        [0, 0.065, 0.13, 0.062, hide],
        [0, 0.08, 0.04, 0.066, hide],
        [0, 0.15, -0.01, 0.062, hide],
        [0, 0.33, -0.02, 0.07, c('#94603a')],
        [0, 0.325, -0.02, 0.056, BLACK],
        [0, 0.24, -0.02, 0.003, BLACK],
      ] as const
    ).map(([x, y, z, radius, color]) => ({ at: V(x, y, z), radius, color })),
    12,
  );
  plank(b, V(0, 0.012, -0.08), V(0, 0.012, 0.29), 0.115, 0.03, c('#2c2422'));
  return b.geometry();
}

/** Flat stones piled with care, and a figure of twigs sat on top, looking at the way. */
function cairn(): Trace {
  const b = new Builder();
  const rng = createRng('look-trial/cairn');
  const pile: BufferGeometry[] = [];
  let y = 0;
  for (let i = 0; i < 6; i++) {
    // Each a stone of its own, flat, lying a little off the one below.
    const r = 0.36 * 0.8 ** i * rng.float(0.92, 1.1);
    const flat = rng.float(0.3, 0.42);
    const g = stone(`cairn${i}`, 11, flat, i % 2 ? '#8f8a84' : '#a7a29a', 0.62, 3);
    g.rotateY(rng.float(0, 6));
    g.scale(r, r, r * rng.float(0.78, 0.95));
    g.rotateZ(rng.float(-0.07, 0.07));
    g.translate(rng.float(-0.05, 0.05), y + r * flat * 0.8, rng.float(-0.04, 0.04));
    const grain = g.getAttribute('uv');
    for (let k = 0; k < grain.count; k++) grain.setXY(k, 0.5, 0.5);
    pile.push(g);
    y += r * flat * 1.62;
  }
  const stick = (from: Vector3, to: Vector3, r = 0.016) => rod(b, [from, to], r, BONE, 5, 0.7);
  const hip = V(0, y + 0.05, 0.02);
  const neck = V(0, y + 0.36, -0.02);
  stick(hip, neck, 0.024);
  for (const s of [-1, 1]) {
    rod(b, [hip, V(s * 0.09, y + 0.07, 0.2), V(s * 0.1, y - 0.16, 0.24)], 0.016, BONE, 5);
    rod(
      b,
      [V(0, y + 0.3, 0), V(s * 0.16, y + 0.2, 0.03), V(s * 0.12, y + 0.06, 0.16)],
      0.014,
      BONE,
      5,
    );
  }
  rod(b, [neck, V(0.01, y + 0.44, 0), V(0.02, y + 0.53, 0.01)], 0.05, PALE, 7, 0.7);
  rod(b, [V(-0.05, y + 0.31, 0), V(0.05, y + 0.31, 0)], 0.03, c('#a3342a'), 6, 1);
  return { shape: mergeGeometries([...pile, b.geometry()])!, clear: 0.95, solid: 0.4 };
}

/** A small tent, long pitched: `dye` runs from its deepest to its lightest. */
const pitched =
  (deep: string, lit: string): (() => Trace) =>
  () => {
    const { wood, cloth: sheet, black } = tent();
    const [a, z] = [c(deep), c(lit)];
    const dye = sheet!.getAttribute('color');
    const at = sheet!.getAttribute('position');
    const k = new Color();
    for (let i = 0; i < dye.count; i++) {
      // Keeps the folds, seams and fading of the cloth under the new colour.
      const tone = Math.min(1, dye.getX(i) / 0.68);
      k.copy(a)
        .lerp(z, tone ** 2.2)
        .multiplyScalar(0.35 + 0.65 * tone);
      // Damp along the ground and sun along the ridge, in uneven patches.
      const [px, py, pz] = [at.getX(i), at.getY(i), at.getZ(i)];
      const patch = Math.sin(pz * 2.3 + px * 3.1) * Math.sin(pz * 5.2 - py * 3.7);
      k.multiplyScalar(0.72 + 0.2 * Math.min(1, py) + 0.12 * patch);
      dye.setXYZ(i, k.r, k.g, k.b);
    }
    asCloth(sheet!);
    const inside = black!.getAttribute('color');
    for (let i = 0; i < inside.count; i++) inside.setXYZ(i, 0, 0, 0);
    const shape = mergeGeometries([wood!, sheet!, black!])!;
    return { shape, clear: 2.6, solid: 1.5 };
  };
const greenTent = pitched('#243a30', '#7c8c58');
const blueTent = pitched('#1f3d58', '#6f9fb4');
const paleTent = pitched('#6b5a3c', '#d9c890');

/** A whole cabin under a pitched roof, and one window lit, though nobody is ever home. */
function lodge(): Trace {
  const b = new Builder();
  const rng = createRng('look-trial/lodge');
  const tone = (k: Color) => k.clone().multiplyScalar(rng.float(0.82, 1.12));
  const [W, D, wall, ridge] = [4, 3, 2.1, 3.7];
  const course = 0.235;
  for (let i = 0; i < 9; i++) {
    const y = 0.1 + i * course;
    const gaps: [number, number][] = [];
    if (i < 8) gaps.push([0.55, 1.4]);
    if (i > 3 && i < 7) gaps.push([2.35, 3.25]);
    let from = -0.18;
    for (const [a, z] of [...gaps, [W + 0.18, 0] as [number, number]]) {
      rod(b, [V(from, y, 0), V(a, y, 0)], 0.125, tone(WOOD), 7, 1);
      from = z;
    }
    rod(b, [V(-0.18, y, -D), V(W + 0.18, y, -D)], 0.125, tone(WOOD), 6, 1);
    for (const x of [0, W])
      rod(b, [V(x, y + course / 2, 0.2), V(x, y + course / 2, -D - 0.2)], 0.125, tone(WOOD), 7, 1);
  }
  // Gables, board by board.
  for (const x of [0, W])
    for (let i = 0; i < 6; i++) {
      const y = wall + 0.1 + ((ridge - wall) * i) / 6;
      const half = (D / 2) * (1 - (i + 0.5) / 6.4);
      plank(
        b,
        V(x, y + 0.12, -D / 2 - half),
        V(x, y + 0.12, -D / 2 + half),
        0.05,
        0.28,
        tone(PALE),
      );
    }
  // Rows of long shingles, a few slipped, and the ridge gone soft in the middle.
  for (const s of [-1, 1])
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 6; i++) {
        const t = j / 5;
        const x = -0.35 + ((W + 0.7) * (i + 0.5)) / 6;
        const sag = 0.16 * Math.sin((Math.PI * (x + 0.3)) / (W + 0.6));
        const slip = rng.next() < 0.1 ? rng.float(0.05, 0.16) : 0;
        const at = (q: number) =>
          V(
            x + (q > t ? rng.float(-0.03, 0.03) : 0),
            ridge + 0.14 - sag * (1 - q) - (ridge - wall + 0.36) * q + 0.035 * (1 - (q - t) * 5),
            -D / 2 + s * ((D / 2 + 0.42) * q),
          );
        const k = c('#5c4a40').lerp(c('#5f7040'), rng.next() < 0.3 ? 0.7 : 0.1);
        plank(b, at(t + slip), at(t + 0.24 + slip), 0.76, 0.05, tone(k), V(0, 1, 0.01));
      }
  for (const x of [0.55, 1.4])
    plank(b, V(x, -0.05, 0.03), V(x, 2, 0.03), 0.12, 0.3, tone(PALE), V(1, 0, 0));
  const pane = (x0: number, x1: number, y0: number, y1: number, z: number, into: Builder) => {
    const id = [V(x0, y0, z), V(x1, y0, z), V(x1, y1, z), V(x0, y1, z)].map((p) =>
      into.vertex(p, V(0, 0, 1), into === b ? BLACK : c('#ffffff'), 0, 0),
    );
    into.quad(id[0]!, id[1]!, id[2]!, id[3]!);
  };
  pane(0.55, 1.4, 0, 2, -0.08, b);
  const lit = new Builder();
  pane(2.35, 3.25, 0.98, 1.64, -0.04, lit);
  for (const y of [0.95, 1.66])
    plank(b, V(2.25, y, 0.08), V(3.35, y, 0.08), 0.16, 0.08, tone(PALE));
  for (const x of [2.32, 2.8, 3.28])
    plank(
      b,
      V(x, 0.95, 0.05),
      V(x, 1.66, 0.05),
      x === 2.8 ? 0.05 : 0.1,
      0.06,
      tone(PALE),
      V(0, 0, 1),
    );
  // About its own middle.
  const [dx, dz] = [-W / 2, D / 2 - 0.3];
  return {
    shape: b.geometry().translate(dx, 0, dz),
    clear: 3.6,
    solid: 2.3,
    lamp: [2.8 + dx, 1.3, 0.35 + dz],
    glass: lit.geometry().translate(dx, 0, dz),
  };
}

export const TRACES = {
  lanternPost,
  washing,
  effigy,
  boots,
  cairn,
  cabin,
  shelter,
  pack,
  loneChair,
  sign,
  greenTent,
  blueTent,
  paleTent,
  lodge,
};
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
const GAP = 9;
/** Along the way there is something to pass about this often (m): four seconds' walk. */
const STRIDE = 13;
/**
 * What draws the eye: how far off it reads, the room it needs, and how far apart two of a sort
 * should be (m). Lamps do most of the work, so that roofs and tents stay a find.
 */
const LURES = {
  lanternPost: [24, 0.9, 13],
  greenTent: [34, 2.2, 45],
  blueTent: [34, 2.2, 55],
  paleTent: [34, 2.2, 50],
  lodge: [38, 3.4, 45],
  cabin: [34, 2.6, 36],
  shelter: [26, 1.9, 28],
  washing: [28, 2, 30],
  loneChair: [18, 1.3, 26],
} as const satisfies Partial<Record<TraceKind, readonly [number, number, number]>>;
/** What is found up close, and the room it needs. The figure of sticks keeps to the dark places. */
const FOUND: Partial<Record<TraceKind, number>> = { pack: 0.9, sign: 0.9 };
const DARK: Partial<Record<TraceKind, number>> = { effigy: 1.2, loneChair: 1.3 };

/** Everything in this forest there is to walk towards. */
export const lures = (left: readonly Left[]): Lure[] => [
  ...FIXED,
  ...left.flatMap(({ kind, x, z }) =>
    kind in LURES ? [{ x, z, reach: LURES[kind as keyof typeof LURES][0] }] : [],
  ),
];

/**
 * One at the near edge of every dark place, turned to the trail and half behind the nearest trunk;
 * gone within `GONE` m of you.
 */
export const GONE = 13;
export function watchers(
  line: readonly { x: number; z: number }[],
  trees: readonly Tree[],
): Omit<Left, 'kind'>[] {
  return DARK_PLACES.map(([x, z, r], i) => {
    let near = line[0]!;
    for (const p of line)
      if (Math.hypot(p.x - x, p.z - z) < Math.hypot(near.x - x, near.z - z)) near = p;
    const [dx, dz] = [near.x - x, near.z - z];
    const d = Math.hypot(dx, dz);
    const edge = { x: x + (dx / d) * r * 0.5, z: z + (dz / d) * r * 0.5 };
    const off = (t: Tree) => Math.hypot(t.x - edge.x, t.z - edge.z);
    const tree = trees.filter((t) => t.kind !== 7).reduce((a, t) => (off(t) < off(a) ? t : a));
    // Behind it as seen from the way, and out to one side by about a shoulder.
    const [wx, wz] = [near.x - tree.x, near.z - tree.z];
    const w = Math.hypot(wx, wz);
    const side = i % 2 ? 0.5 : -0.5;
    return {
      x: tree.x - (wx / w) * 0.6 + (wz / w) * side,
      z: tree.z - (wz / w) * 0.6 - (wx / w) * side,
      yaw: Math.atan2(wx, wz),
    };
  });
}

/** What is wrong here, and how far off it shows: open black doors, figures, a chair on its own. */
const WRONG: Partial<Record<TraceKind, number>> = {
  cabin: 28,
  lodge: 28,
  effigy: 20,
  boots: 10,
  cairn: 13,
  loneChair: 17,
};
export const wrong = (
  left: readonly Left[],
  waiting: readonly { x: number; z: number }[],
): Lure[] => [
  { ...CAMPSITE, reach: 34 },
  { ...CHAIRS, reach: 26 },
  ...waiting.map(({ x, z }) => ({ x, z, reach: 32, from: GONE })),
  ...left.flatMap(({ kind, x, z }) => (WRONG[kind] ? [{ x, z, reach: WRONG[kind] }] : [])),
];

/**
 * First the lures, until nearly every view has one (`fillViews`), then what is found up close.
 * Of what fits a place, the kind most overdue: the farthest from its nearest twin for its sort.
 */
export function leaveTraces(
  trees: readonly Tree[],
  line: readonly { x: number; z: number }[],
  rng: Rng = createRng('look-trial/traces'),
): Left[] {
  const out: Left[] = [];
  const add = (
    x: number,
    z: number,
    gap: number,
    room: Partial<Record<TraceKind, number>>,
  ): TraceKind | null => {
    const d = trailDistance(x, z);
    if (d < 2.4 || out.some((o) => Math.hypot(o.x - x, o.z - z) < gap)) return null;
    if (
      clearing(x, z, { ...CAMP, r: CAMP.r - 0.5 }, 1) > 0 ||
      clearing(x, z, { ...CAMPSITE, r: CAMPSITE.r + 1.5 }, 1) > 0 ||
      clearing(x, z, { ...CHAIRS, r: 4 }, 1) > 0
    )
      return null;
    // Two metres clear all round, and four on the side people come from.
    const [sx, sz] = [x - STANDING.x, z - STANDING.z];
    if (Math.hypot(sx, sz) < (sz > 0 ? 4 : 2.6)) return null;
    const free = Math.min(...trees.map((t) => Math.hypot(t.x - x, t.z - z)), d - 0.9);
    let kind: TraceKind | null = null;
    let best = -1;
    for (const [k, needs] of Object.entries(room) as [TraceKind, number][]) {
      if (needs > free) continue;
      // Nothing the size of a house at the fireside: it is found, not started from.
      if (needs > 2.5 && Math.hypot(x - CAMP.x, z - CAMP.z) < 17) continue;
      const twins = out.filter((o) => o.kind === k).map((o) => Math.hypot(o.x - x, o.z - z));
      const apart = k in LURES ? LURES[k as keyof typeof LURES][2] : 17;
      const want = (Math.min(99, ...twins) + rng.float(0, 6)) / apart;
      if (want > best) [kind, best] = [k, want];
    }
    // A find is no find with its twin in sight.
    if (!kind || (!(kind in LURES) && best < 1)) return null;
    let near = line[0]!;
    for (const p of line)
      if (Math.hypot(p.x - x, p.z - z) < Math.hypot(near.x - x, near.z - z)) near = p;
    // Everything faces the way, but a chair is turned to the trees.
    const away = kind === 'loneChair' ? Math.PI : 0;
    const yaw = Math.atan2(near.x - x, near.z - z) + rng.float(-0.45, 0.45) + away;
    out.push({ kind, x, z, yaw });
    return kind;
  };
  // First, one thing wrong beside each stretch of the way, all found by walking it.
  const beside = ['boots', 'effigy', 'cairn', 'loneChair'] as const;
  let walked = 0;
  let due = 0;
  let next = 0;
  line.forEach((p, i) => {
    const from = line[i - 1];
    if (!from) return;
    walked += Math.hypot(p.x - from.x, p.z - from.z);
    if (walked < due) return;
    const [dx, dz] = [p.x - from.x, p.z - from.z];
    const step = Math.hypot(dx, dz);
    for (const out of [2.5, 2.9, 3.4])
      for (const s of next % 2 ? [-1, 1] : [1, -1]) {
        if (walked < due) return;
        const [x, z] = [p.x - (dz / step) * s * out, p.z + (dx / step) * s * out];
        const kind = beside[next % beside.length]!;
        if (!add(x, z, 3.5, { [kind]: kind === 'boots' ? 0.9 : 0.7 })) continue;
        next++;
        due = walked + STRIDE;
      }
  });
  const room = Object.fromEntries(Object.entries(LURES).map(([k, [, needs]]) => [k, needs]));
  fillViews(lures(out), trees, (x, z) => {
    const kind = add(x, z, GAP, room);
    return kind && LURES[kind as keyof typeof LURES][0];
  });
  for (let i = 0; i < 700; i++) {
    const [x, z] = [rng.float(-30, 30), rng.float(-72, 27)];
    add(x, z, 5.5, darkness(x, z) > 0.4 ? DARK : FOUND);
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
