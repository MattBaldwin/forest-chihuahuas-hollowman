import { type Footprint, Footprints } from './footprints';
import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, plank, sheetOf, tube, mound } from './builder';
import {
  CAMP,
  CAMPSITE,
  CHAIRS,
  clearing,
  DARK_PLACES,
  darkness,
  STAIRS,
  STANDING,
  trailDistance,
} from './layout';
import { GIRTH, type Tree } from './grove';
import { FIXED, fillViews, type Lure } from './lures';
import { slab } from './rocks';
import { CLOTH_UV, HUNG_UV, PANE_UV, PEG_UV, WALLED } from './material';
import { BEHIND, CANVAS, chair, tent } from './set';
import { pastEdge, WOOD as OVAL } from './steer';
import { binding, branch, scrap } from './sticks';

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
/** A uv that gives leather and wax one plain spot of the wood grain. */
const PLAIN = 0.5;

export interface Trace {
  shape: BufferGeometry;
  /** Room it needs, kept clear of undergrowth (m). */
  clear: number;
  /** The same with less in it: from 10 m, and for its shadow. */
  far?: BufferGeometry;
  /** What casts its shadow, if not `far`. */
  shade?: BufferGeometry;
  /** The bulk of it, without ropes: what the camera must not end up in. */
  body?: BufferGeometry;
  /** How close the player can get (m). */
  solid: number;
  /** What stands with it as a thing of its own, and where (m, across and ahead). */
  with?: readonly (readonly [kind: string, x: number, z: number])[];
  /** All of that together, for the room it needs. */
  plan?: BufferGeometry;
  /** How far it lies along the ground (m), if it is set to the slope and not upright. */
  lies?: number;
  /** Where its posts stand, if they are slight: grass comes up round each (m). */
  feet?: readonly (readonly [number, number])[];
  /** How far behind its middle its shadow in a flashlight starts (m), if it is thin and hollow. */
  behind?: number;
  /** Where its lantern hangs, if it has one. */
  lamp?: readonly [number, number, number];
  /** It may face any way, so its lamp can be swung clear of what is behind it. */
  swings?: boolean;
  /** A window: lit at night. */
  glass?: BufferGeometry;
  /** A lantern's light: not there at all by day. */
  flame?: BufferGeometry;
  /** That light from far off, where a pane would be a square of a few pixels. */
  spark?: BufferGeometry;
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
  /** Where its folds come from, if it is pegged out (`PEG_UV`). */
  lay: (u: number, v: number) => readonly [number, number] = () => [CLOTH_UV, CLOTH_UV],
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
      b.vertex(at(u, v), V(0, 0, 1), shade(u, v), ...lay(u, v));
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (out(i, j)) continue;
      const o = from + j * (cols + 1) + i;
      b.quad(o, o + cols + 1, o + cols + 2, o + 1);
    }
  b.smoothNormals(from);
}

/** A flat face with its own normal. */
function facet(b: Builder, p: readonly Vector3[], k: Color, uv = 0): void {
  const n = V().crossVectors(p[1]!.clone().sub(p[0]!), p[2]!.clone().sub(p[0]!)).normalize();
  const id = p.map((q) => b.vertex(q, n, k, uv, uv));
  for (let i = 1; i < id.length - 1; i++) b.index.push(id[0]!, id[i]!, id[i + 1]!);
}

/** A square of side 2 `r` round (x, z) at height `y`, corners in order. */
const square = (x: number, y: number, z: number, r: number) =>
  [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ].map(([a, c]) => V(x + a! * r, y, z + c! * r));

/** A square lantern hanging from `at`: four posts, a pitched cap, clear panes and a candle. */
function lantern(b: Builder, at: Vector3): readonly [number, number, number] {
  // Worn brass, not black iron: at night the frame has to show round its own light.
  const iron = c('#a5784a');
  const { x, z } = at;
  const y = at.y - 0.42;
  rod(b, [V(x, at.y, z), V(x, y + 0.33, z)], 0.008, iron, 5, 1);
  const wall = (y0: number, r0: number, y1: number, r1: number, k: Color, uv = 0) => {
    const [p, q] = [square(x, y0, z, r0), square(x, y1, z, r1)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      facet(b, [p[i]!, p[j]!, q[j]!, q[i]!], k, uv);
    }
  };
  wall(y - 0.02, 0.092, y + 0.015, 0.092, iron);
  facet(b, square(x, y + 0.015, z, 0.092), iron.clone().multiplyScalar(0.8));
  facet(b, square(x, y - 0.02, z, 0.092).reverse(), iron);
  wall(y + 0.215, 0.105, y + 0.235, 0.105, iron);
  facet(b, square(x, y + 0.215, z, 0.105).reverse(), iron);
  wall(y + 0.235, 0.105, y + 0.32, 0.028, iron.clone().multiplyScalar(1.25));
  wall(y + 0.32, 0.028, y + 0.345, 0.02, iron);
  for (const p of square(x, y, z, 0.079)) plank(b, p, p.clone().setY(y + 0.22), 0.014, 0.014, iron);
  // Clear enough to see the candle through, with a cold tint.
  wall(y + 0.015, 0.072, y + 0.215, 0.072, c('#b9cfc9'), PANE_UV);
  rod(b, [V(x, y + 0.015, z), V(x, y + 0.095, z)], 0.024, c('#e8dcba'), 8, 0.92);
  rod(b, [V(x, y + 0.09, z), V(x + 0.004, y + 0.118, z)], 0.004, BLACK, 4, 1);
  return [x, y + 0.12, z];
}

/** What is alight in it at night: the whole pane, or it would be lost from as far as the post shows. */
function flame([x, y, z]: readonly [number, number, number]): BufferGeometry {
  const b = new Builder();
  const k = c('#ffffff');
  const [p, q] = [square(x, y - 0.1, z, 0.066), square(x, y + 0.092, z, 0.066)];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    facet(b, [p[i]!, p[j]!, q[j]!, q[i]!], k);
  }
  return b.geometry();
}

/** The same light from far off: round. */
function spark([x, y, z]: readonly [number, number, number], size = 0.1): BufferGeometry {
  const b = new Builder();
  const k = c('#ffffff');
  const ring = (h: number) => {
    const r = size * Math.sqrt(1 - h * h);
    return Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * 2 * Math.PI;
      return V(x + r * Math.cos(a), y + size * h, z + r * Math.sin(a));
    });
  };
  const rings = [-0.98, -0.62, 0, 0.62, 0.98].map(ring);
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < 8; i++) {
      const [p, q] = [rings[j]!, rings[j + 1]!];
      const n = (i + 1) % 8;
      facet(b, [p[i]!, p[n]!, q[n]!, q[i]!], k);
    }
  return b.geometry();
}

/** A leaning post with a lantern on its arm. Nobody has lived here for weeks; it is lit at night. */
function lanternPost(): Trace {
  const near = hungPost(true);
  return { ...near, far: hungPost(false).shape };
}
function hungPost(close: boolean): Trace {
  const b = new Builder();
  const post = (to: Builder) =>
    rod(to, [V(0, -0.75, 0), V(0.05, 1.2, 0), V(0.14, 2.5, 0.02)], 0.065, WOOD, 8);
  const pole = new Builder();
  post(b);
  post(pole);
  rod(b, [V(0.12, 2.24, 0), V(0.42, 2.42, 0.02), V(0.74, 2.4, 0.03)], 0.034, WOOD, 6);
  rod(b, [V(0.08, 1.8, 0), V(0.42, 2.38, 0.02)], 0.022, PALE, 5);
  for (const y of [2.2, 2.25, 2.3])
    rod(b, [V(0.05, y, 0.075), V(0.2, y + 0.02, 0.07)], 0.012, ROPE, 4, 1);
  if (close) mound(b, V(0, 0, 0), 0.19, c('#6b5334'), c('#56632f'), 5);
  const lamp = lantern(b, V(0.68, 2.38, 0.03));
  // How near it is counts from the pole, not from the end of its arm.
  const body = pole.geometry();
  return {
    shape: b.geometry(),
    body,
    clear: 1.5,
    solid: 0.2,
    lamp,
    swings: true,
    flame: flame(lamp),
    spark: spark(lamp),
  };
}

/** Washing still on the line. From far off they are people; one has a hole worn through its chest. */
function washing(): Trace {
  const b = new Builder();
  for (const s of [-1, 1])
    rod(b, [V(s * 1.75, -0.75, 0), V(s * 1.82, 2.15, 0.03 * s)], 0.05, WOOD, 7);
  const line = (x: number) => 2.02 - 0.2 * (1 - (x / 1.8) ** 2);
  rod(
    b,
    Array.from({ length: 13 }, (_, i) => V(-1.8 + 0.3 * i, line(-1.8 + 0.3 * i), 0)),
    0.01,
    ROPE,
    4,
    1,
  );
  // Folds from the pegs it hangs by (one to each whole number across), all of it by `HUNG_UV`.
  const hung =
    (from: number, to: number, top = 0, foot = 1) =>
    (u: number, v: number) =>
      [HUNG_UV + from + (to - from) * u, 0.96 - 0.8 * (top + (foot - top) * v)] as const;
  /** Pulled up at each peg (at `pegs` of its width), slack between, creased out from them. */
  const pull = (pegs: readonly number[], u: number, v: number, w: number) => {
    const p = pegs.reduce((a, q) => (Math.abs(q - u) < Math.abs(a - u) ? q : a));
    const next = pegs.reduce((a, q) => (q !== p && Math.abs(q - u) < Math.abs(a - u) ? q : a), 9);
    const apart = next === 9 ? 1 : Math.abs(next - p);
    const slack =
      Math.sin((Math.min(1, (2 * Math.abs(u - p)) / apart) * Math.PI) / 2) ** 2 * (1 - v) ** 3;
    const way = Math.atan2((u - p) * w, v * 0.9 + 0.05);
    const deep = Math.min(1, 0.25 + v * 5) * (1 - 0.65 * v);
    return { drop: 0.03 * slack, crease: Math.cos(way * 11 + p * 5) * deep };
  };
  /** A peg over the line, a finger long. */
  const peg = (px: number, py: number, pz: number) => {
    rod(b, [V(px, py + 0.035, pz), V(px, py - 0.05, pz + 0.01)], 0.014, PALE, 4, 0.8);
  };
  /** A sewn hem along a row of points. */
  const seam = (points: readonly Vector3[], k: Color, thick = 0.006) => {
    const from = b.count;
    rod(b, points, thick, k, 3, 1);
    for (let i = from; i < b.count; i++) b.uv[i * 2] = b.uv[i * 2 + 1] = CLOTH_UV;
  };
  const row = (n: number, at: (t: number) => Vector3) =>
    Array.from({ length: n + 1 }, (_, i) => at(i / n));
  const shirt = (x: number, k: Color, torn: boolean, turn: number) => {
    const y = line(x);
    const PEGS = [0.1, 0.55, 0.92];
    const width = (v: number) => 0.5 + 0.08 * v;
    const hang = (u: number, v: number) => {
      const { drop, crease } = pull(PEGS, u, v, 0.5);
      const px = (u - 0.5) * width(v);
      return put(
        px,
        (y - line(x + px)) * (1 - v) + v * 0.82 + drop + 0.03 * Math.sin(u * 9) * v - 0.022,
        0.05 * Math.sin(u * 8 + v * 3) * v + 0.016 * crease,
      );
    };
    const put = (px: number, py: number, pz: number) =>
      V(x + px * Math.cos(turn), y - py, pz + px * Math.sin(turn));
    const fade = (v: number, u: number) =>
      k
        .clone()
        // Turned over the line and sewn: double, and darker, down to a hand's breadth.
        .multiplyScalar(v < 0.07 ? 0.8 : 1.04 - 0.26 * v + 0.38 * pull(PEGS, u, v, 0.5).crease);
    // Where the chest was: torn open from the inside, the edge in rags.
    const [cu, cv] = [0.5, 0.37];
    const reach = (a: number) =>
      0.17 + 0.03 * Math.sin(a * 5 + 1) + 0.028 * Math.sin(a * 11) + 0.02 * Math.sin(a * 19 + 2);
    const from = (u: number, v: number) =>
      [Math.hypot((u - cu) * 0.8, v - cv), Math.atan2(v - cv, (u - cu) * 0.8)] as const;
    cloth(
      b,
      torn ? 22 : 14,
      torn ? 26 : 10,
      hang,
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
      hung(-0.24, 2.2),
    );
    seam(
      row(7, (t) => hang(t, 0.995)),
      k.clone().multiplyScalar(0.6),
    );
    for (const u of PEGS) {
      const at = hang(u, 0);
      peg(at.x, at.y, at.z);
    }
    for (const s of [-1, 1]) {
      // A sleeve hangs from its shoulder and twists: a crease down it, and one across the elbow.
      const sleeve = (u: number, v: number) =>
        put(
          s * (0.21 + 0.11 * u + 0.1 * v + 0.05 * u * (1 - v)),
          0.005 + 0.05 * u + v * 0.72,
          0.05 * Math.sin(u * 5 + s) +
            0.07 * v * s +
            0.01 * Math.sin(u * 7 + v * 5) * v +
            0.015 * Math.sin(v * 38) * Math.exp(-(((v - 0.5) / 0.12) ** 2)),
        );
      cloth(
        b,
        4,
        9,
        sleeve,
        (u, v) =>
          k
            .clone()
            .multiplyScalar(
              0.98 -
                0.26 * v +
                0.16 * Math.sin(u * 7 + v * 5) +
                0.14 * Math.sin(v * 38) * Math.exp(-(((v - 0.5) / 0.12) ** 2)),
            ),
        undefined,
        undefined,
        hung(3.8, 4.5),
      );
      seam(
        row(4, (t) => sleeve(t, 0.995)),
        k.clone().multiplyScalar(0.6),
      );
    }
  };
  // Hung by the waist: whole down to the hips, then two legs, each round and bent at the knee.
  const trousers = (x: number, k: Color) => {
    const HIP = 0.3;
    const PEGS = [0.08, 0.5, 0.92];
    /** The band is stiff: it hardly sags between pegs, and creases only start below it. */
    const waist = (s: number, l: number, v: number) => {
      const { drop, crease } = pull(PEGS, 0.5 + 0.5 * s * l, v, 0.34);
      return { drop: 0.3 * drop, crease: crease * Math.min(1, Math.max(0, v - 0.05) / 0.12) };
    };
    /** Bunched behind the knee. */
    const knee = (l: number, v: number) =>
      Math.sin(v * 52 + l * 3) * Math.exp(-(((v - 0.62) / 0.09) ** 2));
    const put = (s: number, l: number, v: number) => {
      const d = Math.max(0, (v - HIP) / (1 - HIP));
      const wide = v < HIP ? 0.16 + 0.03 * (v / HIP) : 0.19 - 0.045 * d;
      const px = x + s * (0.055 * Math.sqrt(d) + l * wide);
      return V(
        px,
        line(x) +
          (line(px) - line(x)) * (1 - v) -
          v * 1.02 +
          (s > 0 ? 0.03 * d : 0) -
          waist(s, l, v).drop +
          0.022,
        0.006 * waist(s, l, v).crease * (1 - d) +
          0.004 * knee(l, v) +
          0.075 * Math.sin(Math.PI * l) * Math.min(1, 0.25 + 3 * d) +
          // The band lies straight along the line and in front of it.
          Math.min(1, 6 * v) *
            (0.025 * Math.sin(l * s * 6 + v * 3) + 0.035 * Math.sin(v * 5 + s * 0.8)) +
          0.018 * Math.max(0, 1 - 6 * v),
      );
    };
    const shade = (s: number, l: number, v: number) =>
      k
        .clone()
        .multiplyScalar(
          0.97 -
            0.12 * v +
            0.2 * waist(s, l, v).crease * (v < HIP ? 1 : 0.7) +
            0.1 * Math.sin(l * 9 + v * 5 + s),
        )
        .lerp(c('#4b3a2a'), 0.5 * Math.max(0, (v - 0.85) / 0.15));
    const half = (u: number): [number, number] => [u < 0.5 ? -1 : 1, Math.abs(u - 0.5) * 2];
    cloth(
      b,
      // Those of the two legs side by side, or light shows through where they meet.
      12,
      6,
      (u, v) => put(...half(u), v * HIP),
      (u, v) => shade(...half(u), v * HIP),
      undefined,
      undefined,
      hung(-0.2, 2.2, 0, HIP),
    );
    for (const s of [-1, 1])
      cloth(
        b,
        6,
        14,
        (u, v) => put(s, s > 0 ? u : 1 - u, HIP + v * (1 - HIP)),
        (u, v) => shade(s, s > 0 ? u : 1 - u, HIP + v * (1 - HIP)),
        undefined,
        undefined,
        s > 0 ? hung(1, 2.2, HIP) : hung(-0.2, 1, HIP),
      );
    for (const s of [-1, 1])
      seam(
        row(6, (t) => put(s, t, 0.99)),
        k.clone().multiplyScalar(0.6),
      );
    // The front has a waistband with a button, a fly, and a pocket's edge at each hip.
    const on = (u: number, v: number) => put(...half(u), v).add(V(0, 0, 0.003));
    const thread = k.clone().lerp(c('#c08a4a'), 0.3);
    seam(
      // Point for point where the sheet has its own, or it goes in and out of it.
      row(12, (t) => on(t, 0.05)),
      k.clone().multiplyScalar(0.62),
      0.004,
    );
    const button = on(0.55, 0.026);
    const brass = c('#b98f4e');
    tube(
      b,
      [
        [0, 0.011],
        [0.006, 0.01],
        [0.008, 0.001],
      ].map(([z, radius]) => ({
        at: button.clone().add(V(0, 0, z)),
        radius: radius!,
        color: brass,
      })),
      8,
    );
    seam(
      row(6, (t) => on(0.5 + 0.045 * Math.min(1, 3 * (1 - t)) ** 0.5, 0.05 + 0.15 * t)),
      thread,
      0.003,
    );
    for (const s of [-1, 1])
      seam(
        row(6, (t) => put(s, 0.5 + 0.46 * t, 0.05 + 0.11 * t ** 2.2).add(V(0, 0, 0.003))),
        thread,
        0.003,
      );
    for (const u of PEGS) {
      const at = put(...half(u), 0);
      peg(at.x, at.y, at.z);
    }
  };
  shirt(-1.12, c('#d9cfb4'), true, 0.12);
  trousers(-0.28, c('#54697a'));
  shirt(0.92, c('#b2563f'), false, -0.1);
  return {
    shape: b.geometry(),
    clear: 2.3,
    solid: 1.1,
    feet: [
      [-1.75, 0],
      [1.75, 0],
    ],
  };
}

/** A figure of branches and twine, taller than a person, with a ring where its chest should be. */
function effigy(plain = false): Trace {
  const b = new Builder(plain);
  const rng = createRng('look-trial/effigy');
  const j = (d = 0.05) => rng.float(-d, d);
  const dark = WOOD.clone().multiplyScalar(0.82);
  // One leg is the stake it stands on; the other was a forked branch.
  branch(b, rng, [V(0.02, -0.3, 0), V(-0.05, 0.45, 0.04), V(0.03, 1.12, 0)], {
    color: WOOD,
    from: 0.062,
    to: 0.045,
    sides: 8,
    forks: 1,
    twig: 0.2,
  });
  for (const s of [-1, 1]) {
    branch(b, rng, [V(s * 0.03, 1.08, 0), V(s * 0.25, 0.52, 0.1), V(s * 0.27, -0.12, j())], {
      color: dark,
      from: 0.05,
      to: 0.03,
      sides: 7,
      forks: 2,
      twig: 0.15,
    });
    // Arms that hang too long, the elbows bent the wrong way.
    const wrist = V(s * 0.66, 0.66, 0.24);
    const arm = branch(
      b,
      rng,
      [V(-s * 0.06, 1.93, 0), V(s * 0.46, 1.9 + s * 0.05, -0.04), V(s * 0.64, 1.28, -0.08), wrist],
      { color: WOOD, from: 0.05, to: 0.022, sides: 7, forks: 3, twig: 0.2 },
    );
    binding(b, rng, arm.getPoint(0.36), arm.getTangent(0.36), 0.05, ROPE, 3);
    binding(b, rng, wrist, arm.getTangent(1), 0.032, ROPE, 3);
    // Fingers: twigs of all lengths, each bent at its own joint.
    for (let k = 0; k < 5; k++) {
      const a = (k - 2) * 0.32 + j(0.12);
      const long = 0.24 + 0.16 * Math.sin(1 + k * 1.1) + j(0.04);
      const joint = V(wrist.x + Math.sin(a) * long * 0.62, wrist.y - long * 0.45, 0.28 + j(0.06));
      branch(
        b,
        rng,
        [wrist, joint, V(joint.x + Math.sin(a) * 0.03, joint.y - long * 0.6, joint.z + 0.06)],
        { color: PALE, from: 0.013, to: 0.004, sides: 4, crooked: 0.02 },
      );
    }
    scrap(b, rng, arm.getPoint(0.55), 0.42 + j(0.12), 0.13, c('#6d6250'), CLOTH_UV);
  }
  // The ring: withies twisted round each other, ends sticking out, and nothing inside.
  for (let h = 0; h < 4; h++) {
    const turn = h * 1.7;
    const hoop: Vector3[] = [];
    for (let i = 0; i <= 9; i++) {
      const a = turn + (i / 9) * 6.6;
      const r = 0.25 + 0.03 * Math.sin(a * 2.5 + h * 2) + j(0.012);
      hoop.push(
        V(Math.cos(a) * r, 1.47 + Math.sin(a) * r * 1.32, 0.05 * Math.sin(a * 3 + h * 1.6)),
      );
    }
    branch(b, rng, hoop, {
      color: h % 2 ? PALE : WOOD,
      from: 0.022,
      to: 0.01,
      sides: 5,
      crooked: 0.006,
      forks: 2,
      twig: 0.12,
    });
  }
  const across = V(1, 0.2, 0);
  binding(b, rng, V(0.02, 1.12, 0), V(0.05, 1, 0), 0.07, ROPE, 5);
  binding(b, rng, V(0, 1.86, 0), across, 0.06, ROPE, 4);
  scrap(b, rng, V(0.05, 1.12, 0.05), 0.5, 0.16, c('#7c3327'), CLOTH_UV);
  const neck = branch(b, rng, [V(0.01, 1.78, 0), V(-0.05, 2.02, 0.02), V(-0.03, 2.24, 0.05)], {
    color: WOOD,
    from: 0.042,
    to: 0.03,
  });
  binding(b, rng, neck.getPoint(0.72), neck.getTangent(0.72), 0.045, ROPE, 4);
  // The head: a sheaf of twigs bent over and tied, hollow where a face would be.
  for (let i = 0; i < 9; i++) {
    const a = 0.75 + (i / 8) * 4.8 + 0.8;
    const [x, z] = [Math.sin(a) * 0.135, Math.cos(a) * 0.12];
    branch(
      b,
      rng,
      [
        V(-0.03, 2.16, 0.05),
        V(-0.05 + x, 2.3 + j(0.02), 0.05 + z),
        V(-0.07 + x * 0.95, 2.46 + j(0.03), 0.05 + z * 0.95),
        V(-0.09 + x * 0.3 + j(0.03), 2.6 + j(0.05), 0.06 + z * 0.3),
      ],
      { color: i % 3 ? PALE : dark, from: 0.022, to: 0.009, sides: 5, crooked: 0.012 },
    );
  }
  binding(b, rng, V(-0.085, 2.56, 0.06), V(-0.1, 1, 0), 0.055, ROPE, 3);
  // Antlers of bare branch, no two alike.
  for (const s of [-1, 1])
    branch(
      b,
      rng,
      [
        V(-0.08, 2.5, 0.05),
        V(s * 0.24 - 0.06, 2.66 + j(), 0.02),
        V(s * 0.4 - 0.05, 3.02 + j(), 0.05),
      ],
      { color: dark, from: 0.03, to: 0.007, sides: 5, forks: 4, twig: 0.26 },
    );
  return { shape: b.geometry(), clear: 1.8, solid: 0.4 };
}

/**
 * Marks all there is so far as logs laid across one another. Each has an edge the moon could light,
 * and where they cross all of them would show as white lines (`WALLED`). The grain runs on: whole
 * turns of the picture.
 */
function laid(b: Builder): void {
  for (let i = 1; i < b.uv.length; i += 2) b.uv[i]! += WALLED;
}

/**
 * One end of a cabin, the rest gone: a log wall up to its gable, a piece of roof still on it, a
 * doorway into nothing. (Logs that got shorter course by course read as a flight of steps.)
 */
function cabin(): Trace {
  const b = new Builder();
  const rng = createRng('look-trial/cabin');
  const tone = (k: Color) => k.clone().multiplyScalar(rng.float(0.8, 1.15));
  const [D, wall, ridge] = [2.5, 2.16, 3.2];
  for (let i = 0; i < 9; i++) {
    const y = 0.1 + i * 0.235;
    // The door: a gap in the long wall, whose far end has broken off unevenly.
    const parts: [number, number][] =
      i < 8
        ? [
            [-0.18, 0.85],
            [1.75, rng.float(2.5, 3.4)],
          ]
        : [[-0.18, 2.3]];
    for (const [a, z] of parts)
      rod(b, [V(a, y, 0), V(z, y + rng.float(-0.02, 0.02), 0)], 0.125, tone(WOOD), 8, 0.95);
    const end = -D - rng.float(0.14, 0.24);
    rod(b, [V(0, y + 0.115, 0.18), V(0, y + 0.115, end)], 0.125, tone(WOOD), 8, 0.95);
  }
  laid(b);
  // The gable, board by board.
  for (let i = 0; i < 9; i++) {
    const y = wall + 0.09 + ((ridge - wall) * i) / 9;
    const half = (D / 2) * (1 - (i + 0.2) / 9.4);
    plank(b, V(0, y, -D / 2 - half), V(0, y, -D / 2 + half), 0.05, 0.124, tone(PALE));
  }
  // Boards along its edge, a second pair of rafters, and what is left of the shingles on them.
  const slope = (x: number, s: number, q: number, up = 0) =>
    V(x, ridge + 0.1 + up - (ridge - wall + 0.22) * q, -D / 2 + s * (D / 2 + 0.34) * q);
  for (const s of [-1, 1]) {
    plank(b, slope(-0.2, s, 0), slope(-0.2, s, 1), 0.06, 0.2, tone(PALE));
    plank(b, slope(1.2, s, 0), slope(1.2, s, s > 0 ? 0.97 : 0.7), 0.1, 0.12, tone(WOOD));
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 2; i++) {
        // Gone at the broken end, more of it the lower down.
        if (i > 0 && (j === 3 || (s < 0 && j > 1))) continue;
        const [x, t] = [0.12 + i * 0.72 + rng.float(-0.03, 0.03), j / 4];
        const k = c('#5c4a40').lerp(c('#5f7040'), rng.next() < 0.3 ? 0.7 : 0.1);
        const long = rng.float(0.26, 0.31);
        plank(b, slope(x, s, t, 0.1), slope(x, s, t + long, 0.06), 0.72, 0.05, tone(k));
      }
  }
  rod(b, [V(-0.3, ridge + 0.04, -D / 2), V(1.9, ridge - 0.1, -D / 2)], 0.08, tone(WOOD), 7, 0.8);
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

/**
 * A tarp thrown over a rope between two posts: it hangs from the rope in folds, is pegged down at
 * the back and held out at the front, and a bedroll lies under it as if made up for the night.
 */
function shelter(): Trace {
  return { shape: tarp(), far: tarp(true), clear: 2.3, solid: 1, lies: 1.2 };
}
function tarp(coarse = false): BufferGeometry {
  const b = new Builder();
  const dark = c('#4c6a56');
  const light = c('#8ba377');
  const [W, top] = [1.12, 1.55];
  // The posts stand outside the cloth, and end at the rope.
  const post = (s: number) => V(s * (W + 0.2), top + 0.06, 0);
  for (const s of [-1, 1]) {
    rod(b, [V(s * (W + 0.27), -0.3, 0.03), post(s)], 0.045, WOOD, 7, 0.85);
    // Two turns of rope, and a line to a peg.
    for (const y of [0, 0.035])
      rod(
        b,
        [post(s).add(V(-0.05, y - 0.05, 0.03)), post(s).add(V(0.05, y - 0.05, 0.03))],
        0.02,
        ROPE,
        5,
        1,
      );
    rod(b, [post(s).add(V(0, -0.03, 0)), V(s * (W + 1), 0, 0.1)], 0.009, ROPE, 4, 1);
  }
  const rope = (x: number) => top - 0.09 * (1 - (x / (W + 0.2)) ** 2);
  rod(
    b,
    Array.from({ length: 9 }, (_, i) => {
      const x = (i / 4 - 1) * (W + 0.2);
      return V(x, rope(x), 0);
    }),
    0.013,
    ROPE,
    5,
    1,
  );
  // The front leaf is held out on two sticks, the back one pegged down; v runs from rope to hem.
  const pegs = 4;
  const front = (u: number, v: number) => {
    const x = (2 * u - 1) * W;
    const between = Math.sin(u * Math.PI) ** 2;
    const y = rope(x) + 0.016 - 0.34 * v - (0.05 + 0.06 * between) * Math.sin(Math.PI * v);
    return V(x * (1 + 0.05 * v), y - 0.09 * between * v * v, 0.82 * v - 0.05 * v * between);
  };
  const behind = (u: number, v: number) => {
    const x = (2 * u - 1) * W;
    const between = Math.sin(u * Math.PI * pegs) ** 2;
    const belly = Math.sin(Math.PI * v) * (0.08 + 0.05 * between);
    const y = (rope(x) + 0.016) * (1 - v) - belly + 0.012;
    return V(
      x * (1 + 0.1 * v),
      Math.max(0.012, y),
      -1.62 * v + 0.06 * between * v ** 3 + belly * 0.6,
    );
  };
  const shade = (v: number) => light.clone().lerp(dark, 0.9 * v ** 0.8);
  cloth(
    b,
    coarse ? 6 : 20,
    coarse ? 3 : 7,
    front,
    (_, v) => shade(v * 0.4),
    undefined,
    undefined,
    (u, v) => [PEG_UV + u, v * 0.8],
  );
  cloth(
    b,
    coarse ? 8 : 24,
    coarse ? 4 : 12,
    behind,
    (_, v) => shade(v),
    undefined,
    undefined,
    (u, v) => [PEG_UV + u * pegs, v],
  );
  const run = Array.from({ length: 21 }, (_, i) => i / 20);
  const hem = dark.clone().multiplyScalar(0.78);
  const roll = (line: Vector3[], r: number, k: Color, sides = 5) => {
    if (coarse) return;
    const from = b.count;
    rod(b, line, r, k, sides, 1);
    for (let i = from; i < b.count; i++) b.uv[i * 2] = b.uv[i * 2 + 1] = CLOTH_UV;
  };
  // Doubled over the rope: the ridge has a thickness.
  roll(
    run.map((t) => front(t, 0).add(V(0, -0.006, 0))),
    0.026,
    light.clone().multiplyScalar(0.95),
    7,
  );
  for (const leaf of [front, behind]) {
    roll(
      run.map((t) => leaf(t, 1)),
      0.015,
      hem,
    );
    for (const u of [0, 1])
      roll(
        run.map((t) => leaf(u, t)),
        0.015,
        hem,
      );
    for (const u of [0.25, 0.5, 0.75])
      for (const d of [-0.004, 0.004])
        roll(
          run.map((t) => leaf(u + d, t).add(V(0, 0.004, 0))),
          0.007,
          dark.clone().lerp(light, 0.3),
          4,
        );
  }
  // Two sticks hold the front out; pegs hold the back.
  for (const u of [0, 1]) {
    const at = front(u, 1);
    const out = u ? 1 : -1;
    rod(
      b,
      [V(at.x + out * 0.08, -0.2, at.z + 0.16), at.clone().add(V(0, 0.02, 0))],
      0.024,
      PALE,
      6,
      0.8,
    );
    rod(b, [at, V(at.x + out * 0.5, 0, at.z + 0.85)], 0.008, ROPE, 4, 1);
  }
  for (let i = 0; i <= pegs; i++) {
    const at = behind(i / pegs, 1);
    rod(
      b,
      [at.clone().add(V(0, 0.09, 0.03)), at.clone().add(V(0, -0.1, -0.05))],
      0.014,
      PALE,
      5,
      0.7,
    );
  }
  if (!coarse) bedroll(b, V(-0.05, 0, -0.42));
  return b.geometry();
}

/** A foam mat with a blanket turned back on it, and the rest still rolled and strapped. */
function bedroll(b: Builder, at: Vector3): void {
  const wool = c('#8a5a44');
  const mat = c('#5c6656');
  const lining = c('#a8957a');
  const L = 1;
  const flat = (
    w: number,
    y: number,
    x0: number,
    x1: number,
    k: (u: number, v: number) => Color,
    lay?: (u: number, v: number) => readonly [number, number],
  ) =>
    cloth(
      b,
      22,
      10,
      (u, v) => {
        const side = Math.min(1, 6 * Math.min(v, 1 - v)) ** 0.5;
        // Slept on and kicked about: creases across it, and none quite straight.
        const wave =
          Math.min(0.02, y * 0.4) *
          (Math.sin(u * 23 + 5 * v + 2 * Math.sin(v * 7)) * 0.6 + Math.sin(u * 9 - v * 6) * 0.6);
        return at.clone().add(V(x0 + (x1 - x0) * u, 0.012 + (y + wave) * side, (v - 0.5) * w));
      },
      k,
      undefined,
      undefined,
      lay,
    );
  // A sheet under it all keeps the damp off, and the grass down. It has lain there for weeks:
  // creased, the damp drawn in from its edges, earth and shreds of leaf in the middle.
  flat(
    1,
    0.006,
    -L * 1.06,
    L,
    (u, v) => {
      const rim = Math.min(1, 5 * Math.min(u, 1 - u, v, 1 - v));
      const crease =
        Math.sin(u * 31 + 4 * Math.sin(v * 5)) * Math.sin(v * 17 + 3 * Math.sin(u * 7));
      const soiled = 0.5 + 0.5 * Math.sin(u * 13 + 2) * Math.sin(v * 9 + 1);
      return c('#857b60')
        .multiplyScalar(0.62 + 0.38 * rim + 0.16 * crease)
        .lerp(c('#4b3a24'), 0.45 * soiled * rim);
    },
    (u, v) => [PEG_UV + 3 * u, Math.abs(2 * v - 1)],
  );
  flat(0.66, 0.055, -L, L * 0.8, (u) => mat.clone().multiplyScalar(0.85 + 0.12 * Math.sin(u * 60)));
  flat(0.6, 0.125, -L * 0.45, L * 0.8, (u, v) =>
    wool.clone().multiplyScalar((Math.abs(v - 0.5) > 0.36 ? 0.6 : 0.95) - 0.12 * (1 - u)),
  );
  // The turned-back edge, paler inside.
  rod(
    b,
    [at.clone().add(V(-L * 0.45, 0.125, -0.28)), at.clone().add(V(-L * 0.42, 0.125, 0.28))],
    0.045,
    lining,
    8,
    1,
  );
  // The roll at the foot: its spiral shows at both ends.
  const [x, r] = [at.x + L * 0.78, 0.15];
  // Rolled by hand: neither round nor even.
  const uneven = (a: number) => 1 + 0.05 * Math.sin(2 * a + 0.6) + 0.025 * Math.sin(5 * a);
  const y = at.y + r;
  const from = b.count;
  tube(
    b,
    [-0.33, -0.28, -0.17, 0, 0.17, 0.28, 0.33].map((z, i) => ({
      at: V(x, y, at.z + z),
      // Drawn in where the straps go round.
      radius: r * [0.97, 1.03, 0.93, 1.04, 0.93, 1.02, 0.96][i]!,
      color: wool.clone().multiplyScalar([0.8, 1, 0.7, 1, 0.7, 1, 0.8][i]!),
    })),
    18,
    uneven,
  );
  for (let i = from; i < b.count; i++) b.uv[i * 2] = b.uv[i * 2 + 1] = CLOTH_UV;
  for (const s of [-1, 1]) {
    const z = at.z + s * 0.331;
    const disc = Array.from({ length: 16 }, (_, i) => {
      const a = (s * i * 6.283) / 16;
      return V(x + Math.cos(a) * r * 0.96, y + Math.sin(a) * r * 0.96, z);
    });
    facet(b, disc, wool.clone().multiplyScalar(0.5), CLOTH_UV);
    const coil = Array.from({ length: 26 }, (_, i) => {
      const a = i * 0.62;
      const q =
        r *
        (0.92 - (0.82 * i) / 30) *
        (1 + 0.09 * Math.sin(a * 1.3 + s) + 0.05 * Math.sin(a * 3.1));
      return V(x + Math.cos(a) * q, y + Math.sin(a) * q, z + s * 0.004);
    });
    rod(b, coil, 0.007, lining.clone().multiplyScalar(0.8), 4, 1);
    const strap = Array.from({ length: 17 }, (_, i) => {
      const a = (i / 16) * 6.283;
      return V(x + Math.cos(a) * r * 0.965, y + Math.sin(a) * r * 0.965, at.z + s * 0.17);
    });
    rod(b, strap, 0.013, c('#4a2f20'), 4, 1);
    plank(
      b,
      V(x - r * 0.72, y + r * 0.62, at.z + s * 0.17),
      V(x - r * 0.5, y + r * 0.9, at.z + s * 0.17),
      0.045,
      0.02,
      c('#c8a04a'),
    );
  }
}

const smoothArms = (v: number) =>
  Math.min(1, Math.max(0, (v - 0.62) * 9)) * Math.min(1, (1.02 - v) * 9);

/** A pack torn open against a stake, its insides trailing away from it. */
function pack(): Trace {
  const b = new Builder();
  const rng = createRng('look-trial/pack');
  const canvas = c('#6f7a4c');
  const deep = c('#3b4430');
  const leather = c('#6b4428');
  rod(b, [V(-0.18, -0.2, -0.3), V(-0.24, 1.45, -0.36)], 0.035, WOOD, 6);
  const from = b.count;
  // Canvas slumped back on its stake: it sags in folds, and its torn mouth stands every which way.
  const boxy = (a: number) => (Math.cos(a) ** 4 + Math.sin(a) ** 4) ** -0.2;
  /** How far a fold stands out, -1 to 1: across low down, where it sags, and lengthwise at the mouth. */
  const fold = (a: number, t: number) =>
    0.62 * (1 - t) * Math.sin(t * 17 + 1.4 * Math.sin(2 * a + 1) + 0.8 * Math.sin(3 * a)) +
    0.75 * t * t * Math.sin(7 * a + 2 * Math.sin(a * 2) + 2 * t);
  const wall = (at: Vector3, high: number, wide: number, torn: number, a: number, t: number) => {
    const belly = 0.84 + 0.24 * Math.sin(Math.min(1, t * 1.5 + 0.12) * 2.4) + 0.1 * torn * t ** 5;
    const r = wide * boxy(a) * belly * (1 + 0.075 * fold(a, t));
    const rim = torn * t ** 5 * (0.045 * Math.sin(2 * a + 0.8) + 0.035 * Math.sin(5 * a));
    // It gapes to the front, where it was pulled open.
    const gape = torn * 0.15 * t ** 4 * Math.max(0, Math.sin(a)) ** 1.5;
    return at
      .clone()
      .add(V(Math.cos(a) * r - 0.05 * t, high * t + rim - gape, Math.sin(a) * r - 0.13 * t * t));
  };
  const sack = (at: Vector3, high: number, wide: number, k: Color, torn: number, fine: number) =>
    cloth(
      b,
      fine,
      torn ? 13 : 6,
      // Its seam at the back, against the stake.
      (u, v) => wall(at, high, wide, torn, u * 6.283 - 1.571, v),
      (u, v) =>
        deep
          .clone()
          .lerp(k, 0.3 + 0.7 * Math.min(1, v * 1.6))
          .multiplyScalar((0.86 + 0.3 * fold(u * 6.283 - 1.571, v)) * (torn && v > 0.93 ? 1.3 : 1)),
    );
  const body = V(0, 0.01, 0);
  sack(body, 0.66, 0.235, canvas, 1, 30);
  // The dark of the inside, close along the wall, down to what is still in it.
  cloth(
    b,
    30,
    5,
    (u, v) => {
      const p = wall(body, 0.66, 0.235, 1, u * 6.283 - 1.571, 1 - 0.45 * v);
      const k = 1 - 0.1 * Math.min(1, v * 5) - 0.89 * Math.max(0, v - 0.8) * 5;
      return V(-0.04 + (p.x + 0.04) * k, p.y, -0.06 + (p.z + 0.06) * k);
    },
    (_, v) => deep.clone().multiplyScalar(0.7 - 0.5 * v),
  );
  // Two pockets, each under a flap with a leather tab.
  for (const [at, high, wide, turn] of [
    [V(0.01, 0.05, 0.2), 0.25, 0.12, 0],
    [V(0.25, 0.06, 0.01), 0.28, 0.085, 1.45],
  ] as const) {
    const k = canvas.clone().multiplyScalar(0.84);
    sack(at, high, wide, k, 0, 14);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const over = (p: number, y: number, q: number) =>
      V(at.x - 0.04 + p * cos + q * sin, at.y + y, at.z - 0.06 - p * sin + q * cos);
    cloth(
      b,
      6,
      5,
      (u, v) =>
        over(
          (u - 0.5) * wide * 2.3,
          high * (1.06 - 0.5 * v * v) + 0.008 * Math.sin(u * 13),
          wide * (-0.6 + 2.3 * Math.sin(v * 1.6)) * (1 - 0.18 * (2 * u - 1) ** 2),
        ),
      (u, v) => canvas.clone().multiplyScalar(v > 0.85 ? 0.62 : 1.02 + 0.08 * Math.sin(u * 9)),
    );
    rod(
      b,
      [over(0, high * 0.8, wide * 1.62), over(0, high * 0.36, wide * 1.66)],
      0.013,
      leather,
      5,
      1,
    );
  }
  // Its lid, thrown back over the stake.
  cloth(
    b,
    10,
    7,
    (u, v) =>
      V(
        -0.05 + (u - 0.5) * (0.46 + 0.06 * v) + 0.03 * v * Math.sin(u * 5),
        0.66 + 0.15 * Math.sin(v * 2.5) - 0.34 * v * v + 0.022 * v * Math.sin(u * 15 + 2 * v),
        -0.31 - 0.2 * v,
      ),
    (u, v) =>
      canvas
        .clone()
        .multiplyScalar((0.8 + 0.22 * Math.sin(u * 15 + 2 * v)) * (v > 0.88 || u < 0.06 ? 0.7 : 1)),
  );
  // A shirt half pulled out, down over the front.
  cloth(
    b,
    9,
    9,
    (u, v) => {
      const out = 1 - (1 - v) ** 2;
      const w = 0.12 + 0.1 * v + 0.025 * Math.sin(v * 9);
      return V(
        0.06 + (u - 0.5) * 2 * w + 0.04 * Math.sin(v * 5),
        0.5 +
          0.14 * Math.sin(v * 3.6 + 0.25) -
          (0.27 + 0.07 * Math.sin(u * 4 + 0.6)) * v ** 3 +
          0.02 * Math.sin(u * 17 + v * 6),
        -0.09 + 0.4 * out + 0.018 * Math.sin(u * 17 + v * 6),
      );
    },
    (u, v) => c('#a34a38').multiplyScalar(0.8 + 0.28 * Math.sin(u * 17 + v * 6)),
  );
  // Straps: two down its sides with buckles, one torn loose.
  for (const a of [1.05, 2.1]) {
    const on = (t: number) => {
      const p = wall(body, 0.66, 0.247, 1, a, t);
      return p.setY(0.01 + 0.66 * t);
    };
    rod(b, [on(0.8), on(0.55), on(0.3), on(0.06)], 0.014, leather, 5, 1);
    const [p, q] = [on(0.52), on(0.6)];
    plank(b, p, q, 0.05, 0.02, c('#b9a36a'));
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
    const crease = (u: number, v: number) =>
      Math.sin(u * 9 + 3 * v + i) * 0.6 + Math.sin(v * 12 - 4 * u + 2 * i) * 0.5;
    cloth(
      b,
      10,
      9,
      (u, v) => {
        // Every other one is a shirt, flung down with its arms out.
        const arms = i % 2 ? 1 : 0.72 + 0.62 * smoothArms(v);
        const [p, q] = [(u - 0.5) * 2 * w * arms, (v - 0.5) * 2 * h * (1 + 0.1 * Math.sin(u * 8))];
        const rim = 4 * Math.min(u, 1 - u, v, 1 - v);
        return V(
          x + p * Math.cos(a) - q * Math.sin(a),
          0.035 + Math.min(1, rim) * (0.055 + 0.035 * crease(u, v)),
          z + p * Math.sin(a) + q * Math.cos(a),
        );
      },
      (u, v) => c(hex).multiplyScalar(0.84 + 0.2 * crease(u, v)),
    );
  });
  return { shape: b.geometry(), clear: 1.6, solid: 0.35 };
}

/** One more chair, on its own, much too close to a tree. It faces the trunk. */
function loneChair(): Trace {
  const { wood, cloth: seat } = chair(CANVAS);
  const shape = mergeGeometries([wood, seat!])!;
  const plan = mergeGeometries([shape, chairPost().shape.translate(0, 0, POST_AHEAD)])!;
  return { shape, plan, clear: 1.9, solid: 0.7, lies: 0.4, with: [['chairPost', 0, POST_AHEAD]] };
}
/** The trunk that chair faces, and the lantern on it. By itself: each goes for the camera alone. */
function chairPost(): Trace {
  const b = new Builder();
  rod(b, [V(0, -0.2, 0), V(0.03, 1.1, -0.03), V(-0.05, 2.3, 0.03)], 0.12, c('#54433a'), 9);
  rod(b, [V(0.02, 1.7, -0.01), V(0.5, 2.0, -0.05), V(0.8, 2.05, 0)], 0.04, c('#54433a'), 6);
  const lamp = lantern(b, V(0.66, 2.02, -0.03));
  const shape = b.geometry();
  return {
    shape,
    clear: 0.9,
    solid: 0.14,
    lies: 0.4,
    lamp,
    flame: flame(lamp),
    spark: spark(lamp),
  };
}
/** So far that one walks through between them: nearer it looked open and was not (m). */
const POST_AHEAD = 1.47;

/** A board with a pointed end, turned to `way` (1 or -1), its lettering gouged out. */
function pointer(
  b: Builder,
  at: Vector3,
  long: number,
  way: number,
  dip: number,
  k: Color,
  name: string,
): void {
  const [h, t] = [0.115, 0.022];
  const p = (x: number, y: number, z: number) =>
    V(at.x + way * x, at.y + y - dip * x, at.z + z * way);
  const shape = [
    [-0.16, -h],
    [long, -h * 0.94],
    [long + 0.13, 0],
    [long, h * 0.94],
    [-0.2, h],
    [-0.12, 0.02],
  ] as const;
  for (const z of [t, -t]) {
    const ring = shape.map(([x, y]) => p(x, y, z));
    facet(b, z > 0 ? ring : ring.reverse(), k);
  }
  shape.forEach(([x, y], i) => {
    const [u, v] = shape[(i + 1) % shape.length]!;
    facet(b, [p(x, y, t), p(x, y, -t), p(u, v, -t), p(u, v, t)], k.clone().multiplyScalar(1.25));
  });
  // The name, letter by letter, and one long scratch through it.
  const cut = c('#1c1512');
  const front = at.z + t + 0.003;
  const stroke = (x0: number, y0: number, x1: number, y1: number, wide: number) => {
    const ends = [p(x0, y0, 0), p(x1, y1, 0)] as const;
    for (const e of ends) e.z = front;
    plank(b, ends[0], ends[1], wide, 0.006, cut, V(0, 0, 1));
  };
  const [wide, tall] = [0.058, 0.1];
  [...name].forEach((letter, i) => {
    // Read from left to right, whichever way the board points.
    const from = way > 0 ? 0.02 + i * 0.09 : 0.02 + (name.length - i) * 0.09 - 0.03;
    for (const [x0, y0, x1, y1] of LETTERS[letter]!)
      stroke(
        from + way * x0 * wide,
        (y0 - 0.5) * tall,
        from + way * x1 * wide,
        (y1 - 0.5) * tall,
        0.013,
      );
  });
  stroke(-0.03, -0.035, long + 0.02, 0.04, 0.008);
}

/** The strokes of the letters the signs need, in a box one wide and one high. */
const LETTERS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  A: [
    [0, 0, 0.5, 1],
    [0.5, 1, 1, 0],
    [0.2, 0.38, 0.8, 0.38],
  ],
  E: [
    [0, 0, 0, 1],
    [0, 1, 0.9, 1],
    [0, 0.5, 0.75, 0.5],
    [0, 0, 0.9, 0],
  ],
  I: [[0.5, 0, 0.5, 1]],
  K: [
    [0, 0, 0, 1],
    [0, 0.42, 0.95, 1],
    [0.3, 0.6, 1, 0],
  ],
  L: [
    [0, 0, 0, 1],
    [0, 0, 0.9, 0],
  ],
  R: [
    [0, 0, 0, 1],
    [0, 1, 0.85, 0.9],
    [0.85, 0.9, 0.85, 0.6],
    [0.85, 0.6, 0, 0.48],
    [0.4, 0.5, 1, 0],
  ],
  T: [
    [0.5, 0, 0.5, 1],
    [0, 1, 1, 1],
  ],
};

/** A trail sign. Both arrows have been turned to the trees, and the names scratched out. */
function sign(): Trace {
  const b = new Builder();
  rod(b, [V(0, -0.75, 0), V(-0.05, 1.62, 0.0)], 0.06, WOOD, 8, 0.9);
  pointer(b, V(-0.02, 1.4, 0.07), 0.62, 1, 0.1, PALE, 'TRAIL');
  pointer(b, V(-0.02, 1.1, 0.075), 0.5, -1, -0.08, PALE.clone().multiplyScalar(0.78), 'LAKE');
  return { shape: b.geometry(), clear: 1.5, solid: 0.2 };
}

/** A notice board under a little roof: photographs of the missing, every face burnt out. */
function notices(): Trace {
  const b = new Builder();
  for (const s of [-1, 1])
    rod(b, [V(s * 0.56, -0.75, 0), V(s * 0.56, 1.68, 0)], 0.045, WOOD, 7, 0.95);
  for (let i = 0; i < 4; i++)
    plank(
      b,
      V(-0.6, 0.84 + i * 0.19, 0.01),
      V(0.6, 0.835 + i * 0.19, 0.01),
      0.18,
      0.035,
      WOOD.clone().multiplyScalar(0.9 + 0.12 * (i % 2)),
      V(0, 0, 1),
      1,
      0.18,
      i * 1.37,
    );
  for (const s of [-1, 1])
    plank(
      b,
      V(-0.72, 1.7, s * 0.12),
      V(0.72, 1.69, s * 0.12),
      0.3,
      0.03,
      c('#5c4a40'),
      V(0, 1, s * 0.6),
    );
  [
    [-0.4, 1.28, 0.06, 1],
    [-0.12, 1.3, -0.05, 1],
    [0.17, 1.26, 0.03, 1],
    [0.43, 1.3, 0.1, 0.9],
    [-0.3, 0.98, -0.08, 0.9],
    [0.02, 0.97, 0.05, 1],
    [0.34, 0.95, -0.14, 1],
  ].forEach(([x, y, turn, size], i) => {
    const at = (u: number, v: number, z: number) => {
      const [p, q] = [(u - 0.5) * 0.2 * size!, (v - 0.5) * 0.27 * size!];
      return V(
        x! + p * Math.cos(turn!) - q * Math.sin(turn!),
        y! + p * Math.sin(turn!) + q * Math.cos(turn!),
        0.034 + z,
      );
    };
    const paper = c(i % 3 === 1 ? '#cdbd94' : '#ded3b4');
    // Loose at the foot: its corners have curled.
    cloth(
      b,
      4,
      4,
      (u, v) => at(u, 1 - v, 0.004 + 0.035 * v ** 4 * Math.abs(u - 0.4)),
      (_, v) => paper.clone().multiplyScalar(1 - 0.18 * v),
    );
    const oval = (r: number, k: Color, z: number) =>
      facet(
        b,
        Array.from({ length: 10 }, (_, j) =>
          at(0.5 + r * Math.cos(j * 0.628), 0.6 + r * 0.95 * Math.sin(j * 0.628), z),
        ),
        k,
      );
    oval(0.3, c('#8d7c5e'), 0.007);
    oval(0.19, BLACK, 0.009);
    plank(b, at(0.2, 0.17, 0.007), at(0.8, 0.17, 0.007), 0.004, 0.012, c('#5b5140'), V(0, 0, 1));
    rod(b, [at(0.5, 0.95, 0), at(0.5, 0.95, 0.02)], 0.008, c('#8c2f24'), 5, 1);
  });
  return { shape: b.geometry(), clear: 1.6, solid: 0.6 };
}

/** Whose they were: size, how tall in the shaft, dyed what, laced or pulled on, and what became of one. */
interface Owner {
  size: number;
  shaft: number;
  /** Over the leather's own light and shade; none keeps it as it is. */
  dye?: string;
  laced: boolean;
  fallen?: boolean;
  candle?: boolean;
}
/** Five people, and none could wear another's: two hikers, a child, a tall one, and town shoes. */
export const OWNERS: readonly Owner[] = [
  { size: 1, shaft: 1, laced: true, candle: true },
  { size: 0.6, shaft: 0.92, dye: '#d9a63c', laced: false, candle: true },
  { size: 1.14, shaft: 1.4, dye: '#4d4a48', laced: true, fallen: true },
  { size: 0.86, shaft: 0.22, dye: '#5b6f86', laced: true },
  { size: 0.92, shaft: 0.75, dye: '#8a4a3c', laced: true, candle: true },
];

/** One owner's pair, side by side, and for some a candle by the heels that somebody still lights. */
export function leftBoots(
  who: Owner,
  plain = false,
): { shape: BufferGeometry; flame?: BufferGeometry; glow?: BufferGeometry } {
  const parts = [-1, 1].map((s) => {
    const ends = new Builder();
    if (!plain && who.laced) laceEnds(ends, s > 0);
    ends.uv.fill(PLAIN);
    const g = upright(plain, who.laced);
    const all = ends.count ? mergeGeometries([g, ends.geometry()])! : g;
    wornBy(all, who);
    if (who.fallen && s > 0) {
      all.rotateZ(-1.42);
      all.rotateY(-0.5);
      all.translate(0.02, 0.062, 0.05);
    }
    // Apart, toes out, tops leaning away from each other: side by side they read as one brown box.
    all.rotateZ(-s * 0.09);
    all.rotateY(s * 0.24);
    all.translate(s * 0.115, 0, 0);
    return all.scale(who.size, who.size, who.size);
  });
  if (!who.candle) return { shape: mergeGeometries(parts)! };
  const b = new Builder();
  const [x, z] = [0.3, -0.02];
  const wax = c('#eadfbf');
  rod(b, [V(x, 0, z), V(x, 0.12, z)], 0.036, wax, 9, 0.94);
  facet(
    b,
    Array.from({ length: 9 }, (_, i) =>
      V(x + 0.034 * Math.cos(-i * 0.698), 0.12, z + 0.034 * Math.sin(-i * 0.698)),
    ),
    wax.clone().multiplyScalar(0.8),
  );
  rod(b, [V(x, 0.12, z), V(x + 0.003, 0.145, z)], 0.004, BLACK, 4, 1);
  b.uv.fill(PLAIN);
  const f = new Builder();
  tube(
    f,
    [
      [0.128, 0.004],
      [0.145, 0.013],
      [0.165, 0.01],
      [0.2, 0.001],
    ].map(([y, radius]) => ({ at: V(x, y!, z), radius: radius!, color: c('#ffffff') })),
    6,
  );
  return {
    shape: mergeGeometries([...parts, b.geometry()])!,
    flame: f.geometry(),
    // Taller than wide, or from the trail it is a light bulb.
    glow: spark([0, 0, 0], 0.05).scale(0.62, 1.5, 0.62).translate(x, 0.18, z),
  };
}

/** Makes the one boot there is a model of into somebody's own. */
function wornBy(g: BufferGeometry, { shaft, dye }: Owner): void {
  const at = g.getAttribute('position');
  const color = g.getAttribute('color');
  const own = dye ? c(dye) : null;
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i);
    if (y > 0.1) at.setY(i, 0.1 + (y - 0.1) * shaft);
    if (!own) continue;
    // How light the leather is here, against its usual shade.
    const k = (0.2 * color.getX(i) + 0.7 * color.getY(i) + 0.1 * color.getZ(i)) / 0.1;
    color.setXYZ(i, own.r * k, own.g * k, own.b * k);
  }
}

/** A boot nobody stands in: its shaft leans back and to one side, more towards the top. */
const slump = (p: Vector3, y = p.y): Vector3 => {
  const k = Math.max(0, y - 0.11) / 0.22;
  p.x += 0.014 * k * k;
  p.z -= 0.022 * k * k;
  return p;
};

/**
 * A boot's outlines, stacked from the sole to the cuff: height, middle, half length, half width, and
 * what it is there.
 */
const BOOT = [
  [0, 0.09, 0.148, 0.05, 'sole'],
  [0.012, 0.09, 0.155, 0.058, 'sole'],
  [0.027, 0.09, 0.154, 0.058, 'sole'],
  [0.028, 0.088, 0.146, 0.051, 'welt'],
  [0.036, 0.088, 0.147, 0.053, 'hide'],
  [0.062, 0.086, 0.145, 0.057, 'worn'],
  [0.078, 0.079, 0.138, 0.056, 'worn'],
  [0.092, 0.068, 0.124, 0.052, 'hide'],
  [0.104, 0.054, 0.108, 0.048, 'crease'],
  [0.118, 0.042, 0.096, 0.049, 'worn'],
  [0.132, 0.029, 0.082, 0.046, 'crease'],
  [0.148, 0.02, 0.075, 0.049, 'hide'],
  [0.165, 0.011, 0.066, 0.045, 'crease'],
  [0.188, 0.004, 0.066, 0.05, 'hide'],
  [0.24, -0.002, 0.062, 0.049, 'worn'],
  [0.29, -0.004, 0.068, 0.058, 'hide'],
  [0.31, -0.004, 0.075, 0.065, 'worn'],
  [0.335, -0.004, 0.074, 0.064, 'worn'],
  [0.334, -0.004, 0.062, 0.052, 'inside'],
  [0.2, -0.004, 0.04, 0.034, 'inside'],
  [0.2, -0.004, 0.001, 0.001, 'inside'],
] as const;
/** The part of its outline a boot is laced over, either side of straight ahead (radians). */
const THROAT = 0.5;

/** Where the leather is at height `y`, `a` round from its right side; `out`: this far off it (m). */
function onBoot(y: number, a: number, out = 0): Vector3 {
  let k = 1;
  while (k < 17 && BOOT[k]![0] < y) k++;
  const [low, high] = [BOOT[k - 1]!, BOOT[k]!];
  const t = Math.min(1, Math.max(0, (y - low[0]) / Math.max(1e-6, high[0] - low[0])));
  const [mid, long, wide] = [1, 2, 3].map(
    (n) => (low[n] as number) + ((high[n] as number) - (low[n] as number)) * t,
  );
  return bootAt(y, a, mid!, long! + out, wide! + out);
}

function bootAt(y: number, a: number, mid: number, long: number, wide: number): Vector3 {
  // Broad at the toe, drawn in at the heel. The leather gives unevenly, and the cuff dips in front.
  const w = wide * (1 + 0.16 * Math.sin(a) * (y < 0.12 ? 1 : 0));
  const give = y > 0.1 && y < 0.3 ? 1 + 0.04 * Math.sin(a * 2 + y * 60) : 1;
  const h = y > 0.3 ? y - 0.018 * Math.max(0, Math.sin(a)) ** 3 : y;
  return slump(V(Math.cos(a) * w * give, h, mid + Math.sin(a) * long * give));
}

/** One boot on its sole, toe to +z, empty. */
function upright(plain = false, laced = true): BufferGeometry {
  const b = new Builder();
  const rng = createRng('look-trial/boot');
  const dye = {
    sole: c('#3d332b'),
    welt: c('#b08a5a'),
    hide: c('#6f4126'),
    worn: c('#925d38'),
    crease: c('#653a22'),
    inside: BLACK,
  };
  const mud = c('#5b4a34');
  const sides = plain ? 8 : 22;
  // From further off without its sole's edge, its creases and its laces.
  const drawn = plain ? [0, 4, 5, 7, 11, 13, 16, 17, 19, 20].map((k) => BOOT[k]!) : BOOT;
  for (const [y, mid, long, wide, part] of drawn)
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 6.2832;
      const ahead = Math.abs(a - Math.PI / 2);
      // Lugs stand out all round the sole.
      const lug = !plain && part === 'sole' ? (i % 2 ? 0.0028 : -0.0028) : 0;
      // Between its laced edges the leather gives way to the tongue, set back and darker.
      const throat =
        !plain && laced && ahead < THROAT * 0.75 && y > 0.1 && y < 0.3 && part !== 'inside'
          ? 0.005
          : 0;
      const at = bootAt(y, a, mid, long + lug - throat, wide + lug - throat);
      const k = dye[part].clone();
      if (throat) k.multiplyScalar(0.62);
      if (part !== 'inside' && !plain) {
        // Worn pale at the toe and the heel, stained dark in patches, muddy up from the ground.
        const blotch = Math.sin(a * 3 + y * 47) * Math.sin(a * 5 - y * 71 + 1.3);
        k.multiplyScalar(1 + 0.1 * blotch + rng.float(-0.09, 0.09));
        if (part !== 'sole')
          k.lerp(dye.welt, 0.3 * Math.max(0, 1 - ahead / 0.5) * (y < 0.08 ? 1 : 0));
        const splash = 0.05 + 0.03 * Math.sin(a * 4 + 0.7) + 0.02 * Math.sin(a * 9);
        k.lerp(mud, 0.6 * Math.max(0, 1 - y / splash));
      }
      // Grain, from the timber's own picture.
      b.vertex(
        at,
        V(0, 1, 0),
        k,
        plain ? PLAIN : 0.3 + at.x * 0.7,
        plain ? PLAIN : (y + at.z) * 0.7,
      );
    }
  for (let k = 0; k < drawn.length - 1; k++)
    for (let i = 0; i < sides; i++) {
      const o = k * (sides + 1) + i;
      b.quad(o, o + sides + 1, o + sides + 2, o + 1);
    }
  b.smoothNormals();
  // The outline closes: no crease down the side where it begins.
  for (let k = 0; k < drawn.length; k++) {
    const [p, q] = [k * (sides + 1) * 3, (k * (sides + 1) + sides) * 3];
    const n = V(0, 0, 0);
    for (const o of [p, q]) n.add(V(b.normal[o]!, b.normal[o + 1]!, b.normal[o + 2]!));
    n.normalize();
    for (const o of [p, q]) [b.normal[o], b.normal[o + 1], b.normal[o + 2]] = [n.x, n.y, n.z];
  }
  if (plain || !laced) return b.geometry();
  const from = b.count;
  const front = Math.PI / 2;
  const lace = (points: Vector3[], radius = 0.0032) => rod(b, points, radius, c('#cdbd97'), 4, 1);
  // Laced crosswise, lying on the leather from eyelet to eyelet.
  const rows = [0.112, 0.143, 0.176, 0.21, 0.246, 0.28];
  rows.forEach((y, i) => {
    for (const s of [-1, 1]) {
      const eye = front + s * THROAT;
      rod(b, [onBoot(y, eye, -0.002), onBoot(y, eye, 0.004)], 0.0062, c('#8c7a55'), 6, 1);
      const next = rows[i + 1];
      if (next === undefined) continue;
      lace(
        [0, 0.25, 0.5, 0.75, 1].map((t) =>
          onBoot(
            y + (next - y) * t,
            eye - 2 * s * THROAT * t,
            0.004 + (s > 0 ? 0.003 : 0) * Math.sin(Math.PI * t),
          ),
        ),
      );
    }
  });
  // The leather's edge either side of them, sewn double.
  for (const s of [-1, 1])
    rod(
      b,
      [0.1, 0.125, 0.15, 0.18, 0.22, 0.26, 0.3].map((y) => onBoot(y, front + s * THROAT * 0.76, 0)),
      0.0028,
      dye.worn,
      4,
      1,
    );
  for (let i = from; i < b.count; i++) b.uv[i * 2] = b.uv[i * 2 + 1] = PLAIN;
  return b.geometry();
}

/** How the ends of a boot's laces fall: over the leather and down, `loose` onto the ground. */
function laceEnds(b: Builder, loose: boolean): void {
  for (const s of [-1, 1]) {
    const fall = [
      onBoot(0.28, Math.PI / 2 + s * THROAT, 0.004),
      onBoot(0.255, Math.PI / 2 - s * 0.1, 0.009),
      onBoot(0.225, Math.PI / 2 - s * 0.55, 0.007),
      onBoot(0.17, Math.PI / 2 - s * 0.8, 0.006),
      onBoot(0.125, Math.PI / 2 - s * (0.85 + 0.1 * s), 0.006),
    ];
    if (loose)
      fall.push(
        onBoot(0.07, Math.PI / 2 - s * 0.95, 0.008),
        V(-s * 0.085, 0.016, 0.16),
        V(-s * 0.13, 0.015, 0.21),
      );
    rod(b, fall, 0.0032, c('#cdbd97'), 4, 1);
  }
}

/** Flat stones piled with care, and a figure of twigs sat on top, looking at the way. */
function cairn(plain = false): Trace {
  const b = new Builder(plain);
  const rng = createRng('look-trial/cairn');
  const pile: BufferGeometry[] = [];
  // Bedded in the earth, not laid on the grass.
  let y = -0.04;
  for (let i = 0; i < 6; i++) {
    // Each a stone of its own, flat, lying a little off the one below.
    const r = 0.36 * 0.8 ** i * rng.float(0.92, 1.1);
    const flat = rng.float(0.2, 0.27);
    const g = slab(`cairn${i}`, plain);
    g.rotateY(rng.float(0, 6));
    g.scale(r, r * flat * 2, r * rng.float(0.8, 0.95));
    // It leans the way the one below lets it.
    g.rotateZ(rng.float(-0.09, 0.09));
    g.translate(rng.float(-0.055, 0.055), y + r * flat, rng.float(-0.045, 0.045));
    pile.push(g);
    y += r * flat * 1.9;
  }
  const old = BONE.clone().lerp(WOOD, 0.35);
  const o = (from: number, to: number, forks = 0, color = BONE) => ({
    color,
    from,
    to,
    sides: 5,
    crooked: 0.045,
    forks,
    twig: 0.06,
  });
  const hip = V(0, y + 0.04, 0.02);
  const neck = V(0.01, y + 0.36, -0.01);
  branch(b, rng, [hip, V(-0.015, y + 0.2, -0.03), neck], o(0.021, 0.017, 0, old));
  for (const s of [-1, 1]) {
    // Its legs hang over the edge; it holds its knees.
    const knee = V(s * 0.09, y + 0.09, 0.19);
    branch(b, rng, [hip, knee, V(s * 0.1, y - 0.17, 0.23)], o(0.017, 0.006, 1));
    const hand = V(s * 0.1, y + 0.12, 0.18);
    branch(b, rng, [V(-s * 0.03, y + 0.31, 0), V(s * 0.16, y + 0.23, 0.02), hand], {
      ...o(0.013, 0.006),
      color: s > 0 ? old : BONE,
    });
    for (let k = -1; k <= 1; k++)
      branch(b, rng, [hand, V(s * 0.1 + k * 0.022, y + 0.07, 0.225)], {
        ...o(0.0045, 0.002),
        sides: 3,
      });
  }
  // A forked twig bent round for a head, tipped as if it listened.
  branch(
    b,
    rng,
    [0, 1.2, 2.5, 3.8, 5.1, 6.1].map((a) =>
      V(0.035 + 0.055 * Math.sin(a), y + 0.445 - 0.075 * Math.cos(a), 0.01),
    ),
    { ...o(0.012, 0.007, 1), crooked: 0.01 },
  );
  binding(b, rng, neck, V(0.1, 1, 0), 0.026, c('#a3342a'), 3);
  scrap(b, rng, V(0.02, y + 0.35, 0.02), 0.16, 0.05, c('#a3342a'), CLOTH_UV);
  return { shape: mergeGeometries([...pile, b.geometry()])!, clear: 0.95, solid: 0.4 };
}

/** The same tent in other colours, long pitched. */
const pitched = (deep: string, lit: string, liner: string) => (): Trace => {
  const { wood, cloth: sheet } = tent(deep, lit, liner);
  const plain = tent(deep, lit, liner, true);
  const shade = tent(deep, lit, liner, 'shadow');
  return {
    shape: mergeGeometries([wood, sheet!])!,
    far: mergeGeometries([plain.wood, plain.cloth!])!,
    shade: mergeGeometries([shade.wood, shade.cloth!])!,
    body: sheet!,
    clear: 2.6,
    solid: 1.5,
    lies: 2,
    behind: BEHIND,
  };
};
const greenTent = pitched('#3a5140', '#8a9a66', '#4a5234');
const blueTent = pitched('#2c5470', '#7fa6b4', '#37505c');
const paleTent = pitched('#80704e', '#d6c694', '#6e5a3a');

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
  laid(b);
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
  effigy: () => ({ ...effigy(), far: effigy(true).shape }),
  cairn: () => ({ ...cairn(), far: cairn(true).shape }),
  cabin,
  shelter,
  pack,
  loneChair,
  chairPost,
  sign,
  notices,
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
/** How broad something is that draws the eye from afar (m to a side), or 0: a tent, not a lamp. */
export const breadth = (kind: TraceKind): number => {
  const room = kind in LURES ? LURES[kind as keyof typeof LURES][1] : 0;
  return room > 1 ? room : 0;
};
/** What is found up close, and the room it needs. The figure of sticks keeps to the dark places. */
const FOUND: Partial<Record<TraceKind, number>> = { pack: 0.9, sign: 0.9, notices: 1 };
const DARK: Partial<Record<TraceKind, number>> = { effigy: 1.2, loneChair: 1.3 };

/** Beside the trail is within this of it, and there a thing comes again after no less than (m). */
const BESIDE = 5;
const AGAIN = 30;

/** How far before the closed edge a line of washing hangs (m). */
const BACK = 2.4;

/** Two of these in one view, and neither is a find (m). */
const APART: Partial<Record<TraceKind, number>> = { pack: 28, sign: 32, notices: 58, effigy: 30 };

/**
 * How a lantern post should stand so that nobody on the trail sees its light in the black of an
 * opened trunk: there it reads as a lit window in the tree. As placed if it can, else its arm
 * goes round until it is clear, the smallest turn first.
 */
export function clearOfHoles(
  post: Left,
  [a, , b]: readonly [number, number, number],
  holes: readonly { x: number; z: number }[],
  trail: readonly { x: number; z: number }[],
): number {
  const meets = (yaw: number) => {
    const x = post.x + a * Math.cos(yaw) + b * Math.sin(yaw);
    const z = post.z - a * Math.sin(yaw) + b * Math.cos(yaw);
    let n = 0;
    for (const p of trail) {
      const [lx, lz] = [x - p.x, z - p.z];
      const near = Math.hypot(lx, lz);
      if (near < 2 || near > 16) continue;
      for (const h of holes) {
        const [hx, hz] = [h.x - p.x, h.z - p.z];
        const far = Math.hypot(hx, hz);
        if (far < near || far > 30) continue;
        const off = Math.abs(Math.atan2(lx * hz - lz * hx, lx * hx + lz * hz));
        if (off < 0.18 / near + 0.4 / far) n++;
      }
    }
    return n;
  };
  let best = { yaw: post.yaw, n: meets(post.yaw) };
  for (const turn of [0.6, -0.6, 1.2, -1.2, 2.2, -2.2, Math.PI]) {
    if (!best.n) break;
    const n = meets(post.yaw + turn);
    if (n < best.n) best = { yaw: post.yaw + turn, n };
  }
  return best.yaw;
}

/** Everything in this forest there is to walk towards. */
export const lures = (left: readonly Left[]): Lure[] => [
  ...FIXED,
  ...left.flatMap(({ kind, x, z }) =>
    kind in LURES ? [{ x, z, reach: LURES[kind as keyof typeof LURES][0] }] : [],
  ),
];

/**
 * One at the near edge of every dark place, turned to the trail and mostly behind the nearest trunk;
 * gone within `GONE` m of you.
 */
export const GONE = 13;
export function watchers(
  line: readonly { x: number; z: number }[],
  trees: readonly Tree[],
): (Omit<Left, 'kind'> & { trunk: [number, number, number] })[] {
  return DARK_PLACES.map(([x, z, r], i) => {
    let near = line[0]!;
    for (const p of line)
      if (Math.hypot(p.x - x, p.z - z) < Math.hypot(near.x - x, near.z - z)) near = p;
    const [dx, dz] = [near.x - x, near.z - z];
    const d = Math.hypot(dx, dz);
    const edge = { x: x + (dx / d) * r * 0.5, z: z + (dz / d) * r * 0.5 };
    const off = (t: Tree) => Math.hypot(t.x - edge.x, t.z - edge.z);
    const tree = trees
      .filter((t) => GIRTH[t.kind]! * t.size > 0.3)
      .reduce((a, t) => (off(t) < off(a) ? t : a));
    // Behind it as seen from the way, and out to one side by about a shoulder.
    const [wx, wz] = [near.x - tree.x, near.z - tree.z];
    const w = Math.hypot(wx, wz);
    const side = i % 2 ? 0.5 : -0.5;
    const [px, pz] = [
      tree.x - (wx / w) * 0.6 + (wz / w) * side,
      tree.z - (wz / w) * 0.6 - (wx / w) * side,
    ];
    return {
      x: px,
      z: pz,
      yaw: Math.atan2(wx, wz),
      trunk: [tree.x - px, GIRTH[tree.kind]! * tree.size, tree.z - pz],
    };
  });
}

/** What is wrong here, and how far off it shows: open black doors, figures, a chair on its own. */
const WRONG: Partial<Record<TraceKind, number>> = {
  cabin: 28,
  lodge: 28,
  effigy: 20,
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
  /** What stands there already, and the outline of each kind: ropes and all, none may meet. */
  taken = new Footprints(),
  outlines: Partial<Record<TraceKind, Footprint>> = {},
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
      clearing(x, z, { ...CHAIRS, r: 4 }, 1) > 0 ||
      // The foot of the tower belongs to the boots.
      Math.hypot(x - STAIRS.x, z - STAIRS.z) < 6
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
      // Beside the way, never the same thing again and again: it turns from a find into clutter.
      const same = (o: Left) => o.kind === k && Math.hypot(o.x - x, o.z - z) < AGAIN;
      if (d < BESIDE && out.some((o) => same(o) && trailDistance(o.x, o.z) < BESIDE)) continue;
      const twins = out.filter((o) => o.kind === k).map((o) => Math.hypot(o.x - x, o.z - z));
      const apart = k in LURES ? LURES[k as keyof typeof LURES][2] : (APART[k] ?? 17);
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
    const outline = outlines[kind];
    if (outline) {
      if (taken.meets(outline, x, z, yaw)) return null;
      taken.add(outline, x, z, yaw);
    }
    out.push({ kind, x, z, yaw });
    return kind;
  };
  // First, one thing wrong beside each stretch of the way, all found by walking it.
  const beside = ['effigy', 'cairn', 'loneChair'] as const;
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
        if (!add(x, z, 3.5, { [kind]: 0.7 })) continue;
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
  // By the closed edge of the wood a line of washing hangs right before the thicket: whoever comes
  // up to it has something to look at there, and it is not stood in the middle of.
  for (const o of out) {
    const outline = outlines[o.kind];
    const past = pastEdge(o.x, o.z);
    if (o.kind !== 'washing' || past < -9 || past > -BACK - 1) continue;
    const [nx, nz] = [(o.x - OVAL.x) / OVAL.rx ** 2, (o.z - OVAL.z) / OVAL.rz ** 2];
    const k = (-past - BACK) / Math.hypot(nx, nz);
    const [x, z] = [o.x + nx * k, o.z + nz * k];
    const yaw = Math.atan2(-nx, -nz) + (o.yaw - Math.atan2(-nx, -nz)) * 0.3;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < LURES.washing[1])) continue;
    if (outline) {
      if (taken.meets(outline, x, z, yaw)) continue;
      taken.add(outline, x, z, yaw);
    }
    Object.assign(o, { x, z, yaw });
  }
  return out;
}

/** Each figure's x, z, foot height, size and turn. */
const THREE_HUNG = [
  [0, 0, 2.75, 0.95, 0.3],
  [0.75, 0.35, 3.25, 0.75, 1.1],
  [-0.6, 0.5, 3.45, 0.66, -0.5],
] as const;

/**
 * What a rope hangs from, `up` metres above the ground: the bough back to the trunk (behind, -z), as
 * stout as it must be, running out ahead into twigs, and the rope's turns round it at (x, z). The
 * tree's own boughs are drawn only from close by, and without this ropes ended in the air.
 */
function bearer(b: Builder, up: number, at: readonly (readonly [number, number])[] = [[0, 0]]) {
  const k = c('#5d473a');
  const knots = createRng(`look-trial/knots${up}`);
  rod(b, [V(0.05, up - 0.05, -0.95), V(-0.02, up + 0.02, -0.4), V(0, up, 0)], 0.045, k, 5, 0.75);
  rod(b, [V(0, up, 0), V(0.05, up + 0.03, 0.3), V(0.02, up - 0.05, 0.75)], 0.034, k, 5, 0.25);
  rod(b, [V(-0.02, up + 0.02, -0.3), V(0.24, up + 0.1, 0.02)], 0.018, k, 4, 0.3);
  for (const [x, z] of at) {
    if (x || z)
      rod(
        b,
        [V(0, up, -0.1), V(x * 0.6, up + 0.04, z * 0.4), V(x * 1.2, up, z * 1.1)],
        0.03,
        k,
        5,
        0.4,
      );
    // Turns pulled tight round the wood: an open loop, seen from the side, is a spike above it.
    const wood = x || z ? 0.03 : 0.045;
    // Weathered as dark as the bark up there: needles hang in front of most of it, and a pale knot
    // over a rope they cut off reads as a mistake.
    const old = ROPE.clone().lerp(k, 0.72);
    binding(b, knots, V(x, up, z), V(x * 0.6, 0.02, 1), wood * 1.25, old, 3);
    rod(b, [V(x, up + 0.01, z), V(x + 0.003, up - 0.35, z)], 0.02, old, 5, 0.65);
  }
}

/** A long rag knotted to a bough, torn off something red. */
export function rag(up = 3.6): BufferGeometry {
  const b = new Builder();
  bearer(b, up);
  const rng = createRng('look-trial/rag');
  rod(b, [V(0, 2.2, 0), V(0, up, 0)], 0.01, ROPE, 4, 1);
  // Gathered at the knot and wider all the way down, or it closes up like a pod. Two tears run up
  // it, so it ends in three tails, none as long as the next.
  const [cols, rows] = [15, 12];
  const ends = Array.from({ length: cols + 1 }, (_, i) => {
    const tail = i <= 4 ? 0.8 : i <= 10 ? 1.12 : 0.62;
    return tail * rng.float(0.86, 1);
  });
  const worn = c('#8c3a2f');
  cloth(
    b,
    cols,
    rows,
    (u, v) => {
      const across = (u - 0.5) * (0.07 + 0.36 * Math.min(1, 1.7 * v) ** 0.8);
      const fold = (0.022 + 0.03 * v) * Math.sin(u * 17 + 1.3 * v);
      const a = 0.4 + 0.7 * v;
      const y = 2.27 - v * ends[Math.round(u * cols)]!;
      const out = fold + 0.05 * Math.sin(v * 5 + u * 2);
      return V(
        across * Math.cos(a) - out * Math.sin(a),
        y,
        across * Math.sin(a) + out * Math.cos(a),
      );
    },
    (u, v) => worn.clone().multiplyScalar(1.02 - 0.3 * v + 0.26 * Math.sin(u * 17 + 1.3 * v)),
    (u, v) => {
      const [i, k] = [Math.floor(u * cols), Math.floor(v * rows)];
      return (
        (i === 4 && k > 4) || (i === 10 && k > 3) || (i === 7 && k === 6) || (i === 2 && k === 8)
      );
    },
  );
  binding(b, rng, V(0, 2.22, 0), V(0, 1, 0), 0.042, ROPE, 3);
  return b.geometry();
}

/**
 * A person of branches with its feet at y 0 and its crown at 1, `at` putting each point in place.
 * Bleached like bone. Its legs are one forked branch, its arms another, and its head hangs.
 */
function twigFigure(b: Builder, rng: Rng, at: (x: number, y: number, z?: number) => Vector3): void {
  const size = at(0, 1).distanceTo(at(0, 0));
  const j = (d = 0.02) => rng.float(-d, d);
  const pale = BONE.clone().multiplyScalar(rng.float(0.82, 1));
  const old = BONE.clone().lerp(WOOD, 0.45);
  const o = (from: number, to: number, forks = 0, color = pale) => ({
    color,
    from: from * size,
    to: to * size,
    sides: 5,
    crooked: 0.04,
    forks,
    twig: 0.09 * size,
  });
  const hip = at(0.01, 0.46);
  branch(b, rng, [at(0.02, 0.8), at(-0.015, 0.62, 0.015), hip], o(0.026, 0.03));
  for (const s of [-1, 1]) {
    // A knee, and a foot that drags.
    branch(
      b,
      rng,
      [
        hip,
        at(s * 0.1 + j(), 0.24 + j(), 0.05),
        at(s * 0.12 + j(), 0.03, -0.03),
        at(s * 0.17, -0.01, 0.04),
      ],
      o(0.026, 0.009, 1),
    );
    const wrist = at(s * 0.3 + j(), 0.43 + j(0.05), 0.04);
    const arm = branch(
      b,
      rng,
      [at(-s * 0.04, 0.755), at(s * 0.2, 0.74 + s * 0.03, -0.01), at(s * 0.29, 0.58, -0.03), wrist],
      o(0.021, 0.008, 1, s > 0 ? old : pale),
    );
    for (let k = -1; k <= 1; k++)
      branch(
        b,
        rng,
        [
          wrist,
          at(s * 0.3 + k * 0.035 + j(), 0.36 + j(), 0.05),
          at(s * 0.3 + k * 0.05, 0.29 + j(0.03), 0.03),
        ],
        { ...o(0.006, 0.0025), sides: 3 },
      );
    if (s > 0) scrap(b, rng, arm.getPoint(0.6), 0.26 * size, 0.08 * size, c('#7a6f5a'), CLOTH_UV);
  }
  // Ribs: a few hoops lashed on, open in front.
  for (let i = 0; i < 3; i++) {
    const y = 0.69 - i * 0.065;
    const r = 0.075 - i * 0.006;
    branch(
      b,
      rng,
      [-2.2, -1.1, 0, 1.1, 2.2].map((a) =>
        at(Math.sin(a) * r, y + j(0.012), 0.04 - Math.cos(a) * r),
      ),
      { ...o(0.008, 0.004, 0, old), sides: 4, crooked: 0.01 },
    );
  }
  const up = at(0, 1).sub(at(0, 0));
  binding(b, rng, at(0, 0.76), up, 0.036 * size, ROPE, 3);
  binding(b, rng, at(0.01, 0.47), up, 0.038 * size, ROPE, 3);
  // The head lolls: a knot of twigs round nothing.
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257 + j(0.2);
    const [x, z] = [Math.sin(a) * 0.05, Math.cos(a) * 0.05];
    branch(
      b,
      rng,
      [at(0.01, 0.8), at(0.03 + x, 0.87, z), at(0.045 + x, 0.94 + j(), z), at(0.05 + j(), 1.0, 0)],
      { ...o(0.011, 0.005, 0, i % 2 ? old : pale), sides: 4, crooked: 0.015 },
    );
  }
  for (const s of [-1, 1])
    branch(b, rng, [at(0.05, 0.96), at(0.05 + s * 0.09, 1.06 + j(), 0)], o(0.008, 0.002, 1, old));
}

/** One of them on a rope, nearly a metre and a half tall, the knot at its neck. */
export function stickman(up = 3.6, plain = false): BufferGeometry {
  const b = new Builder(plain);
  const rng = createRng(`look-trial/stickman${up}`);
  twigFigure(b, rng, (x, y, z = 0) => V(x * 1.35, 1.12 + y * 1.35, z * 1.35));
  bearer(b, up);
  rod(b, [V(0.02, 2.2, 0), V(0, up, 0)], 0.011, ROPE, 4, 1);
  binding(b, rng, V(0.02, 2.2, 0), V(0, 1, 0), 0.045, ROPE, 4);
  return b.geometry();
}

/** Small ones hung over the way, turning on their strings: the lowest at 2.6 m. */
export function hanging(
  strung: readonly (readonly [number, number, number, number, number])[] = THREE_HUNG,
  up = 6.4,
  plain = false,
): BufferGeometry {
  const b = new Builder(plain);
  const rng = createRng('look-trial/hanging');
  bearer(
    b,
    up,
    strung.map(([x, z]) => [x, z] as const),
  );
  for (const [x, z, y, size, turn] of strung) {
    const at = (px: number, py: number, pz = 0) =>
      V(
        x + (px * Math.cos(turn) - pz * Math.sin(turn)) * size,
        y + (py - 0.1) * size,
        z + (px * Math.sin(turn) + pz * Math.cos(turn)) * size,
      );
    rod(b, [at(0.02, 0.8), V(x, up, z)], 0.01, ROPE, 4, 1);
    twigFigure(b, rng, at);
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
  // Its eyes: what is marked in `aWind` shines (`lurks`).
  const from = b.wind.length;
  for (const s of [-1, 1])
    tube(
      b,
      [
        [-0.02, 0.001],
        [-0.012, 0.016],
        [0, 0.02],
        [0.012, 0.016],
        [0.02, 0.001],
      ].map(([y, radius]) => ({
        at: V(0.05 + s * 0.045, 2.77 + y!, 0.115),
        radius: radius!,
        color: k,
      })),
      8,
    );
  b.wind.fill(1, from);
  return b.geometry();
}

/** By the fire: wood half split with the axe still in it, a dropped mug. */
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
  // Down through the bit, and out along the handle, square to each other.
  const down = V(0.34, -0.94, 0);
  const along = V(0.94, 0.34, 0);
  const eye = V(-0.075, 0.585, 0.01);
  const head = [
    [-0.055, 0.034, 0.034, 0.019],
    [0.03, 0.034, 0.03, 0.019],
    [0.1, 0.05, 0.045, 0.011],
    [0.2, 0.09, 0.062, 0.0015],
  ].map(([d, near, far, thick]) =>
    [
      [-near!, thick!],
      [far!, thick!],
      [far!, -thick!],
      [-near!, -thick!],
    ].map(([x, z]) =>
      eye
        .clone()
        .addScaledVector(down, d!)
        .addScaledVector(along, x!)
        .add(V(0, 0, z!)),
    ),
  );
  facet(b, head[0]!, steel);
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      facet(
        b,
        [head[k]![i]!, head[k + 1]![i]!, head[k + 1]![j]!, head[k]![j]!],
        // Ground bright along the bit.
        steel.clone().multiplyScalar(k === 2 ? 1.25 : 0.62),
      );
    }
  const ash = c('#b98d58');
  const grip = eye.clone().addScaledVector(along, 0.74);
  plank(
    b,
    eye.clone().addScaledVector(along, -0.045),
    grip,
    0.026,
    0.042,
    ash,
    V(0, 1, 0),
    0.92,
    0.3,
  );
  plank(b, grip, grip.clone().add(V(0.05, 0.005, 0)), 0.03, 0.054, ash, V(0, 1, 0), 0.9, 0.3);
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

/**
 * One walking boot, left standing where its owner stepped out of it: an open top, its tongue
 * pulled forward and the laces hanging loose. Its sole is pressed into the earth.
 */
export function boot(): BufferGeometry {
  const shoe = upright();
  const b = new Builder();
  const [hide, inner] = [c('#a86c42'), c('#5a3420')];
  // The tongue comes up out of the throat inside the cuff and flops over it, round at its end.
  sheetOf(
    b,
    4,
    9,
    (u, v) => {
      const x = 2 * u - 1;
      const wide = 0.036 * (1 - 0.65 * Math.max(0, (v - 0.6) / 0.4) ** 3);
      const over = Math.max(0, v - 0.6) / 0.4;
      return slump(
        V(x * wide, 0.2 + 0.18 * v, 0.03 + 0.028 * v + 0.05 * over * over - 0.008 * x * x),
        0.3,
      );
    },
    (_, v) => inner.clone().lerp(hide, Math.min(1, v * 1.3)),
    () => [PLAIN, PLAIN],
  );
  laceEnds(b, true);
  b.uv.fill(PLAIN);
  const all = mergeGeometries([shoe, b.geometry()])!;
  // Alone on pale earth, a black mouth and pale laces made speckles of it: all of it is leather first.
  const paint = all.getAttribute('color');
  const [own, leather] = [new Color(), c('#7d4c2c')];
  for (let i = 0; i < paint.count; i++) {
    own.fromBufferAttribute(paint, i).lerp(leather, 0.3);
    paint.setXYZ(i, own.r, own.g, own.b);
  }
  return all.translate(0, -0.012, 0);
}
