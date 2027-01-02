import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, CatmullRomCurve3, Color, Vector3 } from 'three';
import { Builder, plank, sheetOf, tube } from './builder';
import {
  type BuildingPlan,
  DOOR,
  greyBuilding,
  inRooms,
  RAFTER,
  RIDGE,
  type Solid,
  spaced,
  underRoof,
} from './building';
import { MADE, ROOM } from './house-look';
import { type Rests, restsOn } from './rests';

/** What a building is made of and what stands in it (#485), in metres, from its plan. */

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const c = (hex: string) => new Color(hex);
const WOOD = { dark: c('#6a4a30'), mid: c('#8a6442'), pale: c('#a98258'), grey: c('#7d7263') };
/** As the roof's boards from below (`standIn`). */
const ROOFING = c('#66503c');
const IRON = c('#3d3c40');
const RUST = c('#6e3f25');

/** Something being built: what is added next is made of `made`. */
class Maker {
  readonly b = new Builder();
  readonly rng: Rng;
  private readonly room: number;
  private from = 0;
  constructor(rng: Rng, room: number) {
    this.rng = rng;
    this.room = room;
  }
  tone(k: Color, by = 0.14): Color {
    return k.clone().multiplyScalar(this.rng.float(1 - by, 1 + by));
  }
  /** Marks all since the last mark. */
  as(made: keyof typeof MADE, outside = false): void {
    const { b } = this;
    for (let i = this.from; i < b.count; i++) {
      b.card[i * 2] = MADE[made] + ROOM * this.room;
      b.card[i * 2 + 1] = 0;
      if (!outside) b.uv[i * 2] = b.uv[i * 2]! - 150.5;
    }
    this.from = b.count;
  }
  /** A length of wood from one point to another, its broad face turned to `up`. */
  board(a: Vector3, z: Vector3, w: number, h: number, k: Color, up = V(0, 1, 0), bevel = 0.14) {
    const { b } = this;
    const [v, t] = [b.count * 3, b.index.length];
    plank(b, a, z, w, h, this.tone(k), up, 1, bevel, this.rng.float(0, 2));
    // Its grain goes round it: on its narrow sides as well as on its broad ones.
    const c = Math.min(w, h) * bevel;
    const round = [h / 2, h / 2, h / 2 - c, c - h / 2, -h / 2, -h / 2, c - h / 2, h / 2 - c];
    const from = this.rng.float(0, 3);
    for (let i = 0; i < 32; i++) {
      const q = [0, 1, 1, 0][i % 4]!;
      b.uv[(v / 3 + i) * 2]! += from + round[((i >> 2) + q) % 8]!;
    }
    // Its eight long faces look inwards, which only shows where one side of a face is drawn.
    for (let i = v; i < v + 8 * 4 * 3; i++) b.normal[i] = -b.normal[i]!;
    for (let i = t; i < t + 8 * 6; i += 3)
      [b.index[i], b.index[i + 1]] = [b.index[i + 1]!, b.index[i]!];
    if (bevel > 0) return;
    // Square: its four corners have no faces of their own.
    const P = (i: number) => V(...(b.position.slice(i * 3, i * 3 + 3) as [number, number, number]));
    const kept: number[] = [];
    for (let i = t; i < b.index.length; i += 3) {
      const of = b.index.slice(i, i + 3);
      const [o, p, q] = of.map(P) as [Vector3, Vector3, Vector3];
      if (p.sub(o).cross(q.sub(o)).lengthSq() > 1e-16) kept.push(...of);
    }
    b.index.length = t;
    b.index.push(...kept);
  }
  /** A board that broke off at its far end, in splinters. */
  broken(a: Vector3, z: Vector3, w: number, h: number, k: Color) {
    const at = (t: number) => a.clone().lerp(z, t);
    const long = a.distanceTo(z);
    if (long < 0.16) return this.board(a, z, w, h, k);
    const whole = Math.max(0.3, 1 - 0.14 / long);
    this.board(a, at(whole), w, h, k);
    const side = new Vector3()
      .subVectors(z, a)
      .cross(V(0, 1, 0))
      .normalize();
    for (const i of [-1, 1]) {
      const off = side.clone().multiplyScalar((i * w) / 4);
      const end = at(this.rng.float(whole + 0.25 * (1 - whole), 1));
      this.board(at(whole - 0.02 / long).add(off), end.add(off), w / 2.3, h * 0.8, k);
    }
  }
  /** A box by its middle, `w` by `h` by `d`, its grain along x. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, k: Color, bevel = 0.1) {
    this.board(V(x - w / 2, y, z), V(x + w / 2, y, z), d, h, k, V(0, 1, 0), bevel);
  }
  pipe(stops: [number, number, number, number][], k: Color, sides = 12) {
    tube(
      this.b,
      stops.map(([x, y, z, radius]) => ({ at: V(x, y, z), radius, color: k })),
      sides,
    );
  }
  /**
   * A straight piece cut off square, its section `line` given going round: bark or sawn sides by the
   * colour of each side, and flat ends whose rings are drawn from `rings`, the heart first.
   */
  sawn(a: Vector3, z: Vector3, line: readonly [number, number][], sides: Color[], rings: Color[]) {
    const { b } = this;
    const dir = new Vector3().subVectors(z, a).normalize();
    const x = new Vector3().crossVectors(Math.abs(dir.y) > 0.9 ? V(0, 0, 1) : V(0, 1, 0), dir);
    x.normalize();
    const y = new Vector3().crossVectors(dir, x);
    const at = (o: Vector3, [p, q]: readonly [number, number], k = 1) =>
      o
        .clone()
        .addScaledVector(x, p * k)
        .addScaledVector(y, q * k);
    const far = a.distanceTo(z);
    const along = this.rng.float(0, 2);
    let u = this.rng.float(0, 2);
    line.forEach((p, i) => {
      const q = line[(i + 1) % line.length]!;
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const w = Math.hypot(dx, dy);
      const flat = new Vector3().addScaledVector(x, dy / w).addScaledVector(y, -dx / w);
      // Round where a side is one of many, flat where it was split.
      const n = (o: readonly [number, number]) =>
        w > 0.05
          ? flat
          : new Vector3().addScaledVector(x, o[0]).addScaledVector(y, o[1]).normalize();
      const k = sides[i % sides.length]!;
      b.quad(
        b.vertex(at(a, p), n(p), k, u, along),
        b.vertex(at(a, q), n(q), k, u + w, along),
        b.vertex(at(z, q), n(q), k, u + w, along + far),
        b.vertex(at(z, p), n(p), k, u, along + far),
      );
      u += w;
    });
    for (const [o, n] of [
      [a, dir.clone().negate()],
      [z, dir],
    ] as const) {
      const row = (r: number, k: Color) =>
        line.map((p) => b.vertex(at(o, p, r), n, k, p[0] * r + u, p[1] * r + along));
      rings.forEach((k, i) => {
        const inside = row(i / rings.length, k);
        const outside = row((i + 1) / rings.length, k);
        line.forEach((_, j) => {
          const l = (j + 1) % line.length;
          const ids = [inside[j]!, outside[j]!, outside[l]!, inside[l]!] as const;
          if (n === dir) b.quad(...ids);
          else b.quad(ids[3], ids[2], ids[1], ids[0]);
        });
      });
    }
  }
  /** Turned about an upright axis: radius and height in turn, closed where the radius is nothing. */
  turned(x: number, y: number, z: number, line: readonly [number, number][], k: Color, sides = 14) {
    sheetOf(
      this.b,
      sides,
      line.length - 1,
      (u, v) => {
        const [r, h] = line[Math.round(v * (line.length - 1))]!;
        const a = u * Math.PI * 2;
        return V(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r);
      },
      () => k,
      (u, v) => [u, v],
    );
  }
}

/** The room a spot is in, or right before. */
function nearest({ rooms }: BuildingPlan, x: number, z: number): number {
  const off = rooms.map((r) => Math.max(Math.abs(x - r.x) - r.hx, Math.abs(z - r.z) - r.hz));
  return off.indexOf(Math.min(...off));
}

/** A rope laid along these points, bent and not broken at them. */
function rope(m: Maker, at: [number, number, number][], radius: number, k: Color): void {
  const line = new CatmullRomCurve3(
    at.map((p) => V(...p)),
    false,
    'centripetal',
  );
  const n = Math.ceil(line.getLength() / 0.026) + 2;
  const ends = Array.from({ length: n + 1 }, (_, i): [number, number, number, number] => {
    const p = line.getPoint(i / n);
    // Twisted of strands: a little thicker and thinner along it.
    return [p.x, p.y, p.z, radius * (1 + 0.1 * Math.sin(i * 2.1))];
  });
  ends[0]![3] = ends[n]![3] = 0.001;
  m.pipe(ends, k, 5);
}

type At = {
  x: number;
  y: number;
  z: number;
  hx: number;
  hz: number;
  h: number;
  /** Which way the room lies from it, along x and along z: its other sides are to the walls. */
  fx: 1 | -1;
  fz: 1 | -1;
};
type Make = (m: Maker, at: At) => void;

/** A section to saw (`Maker.sawn`), going round it. */
const circle = (r: number, n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });

const table: Make = (m, { x, y, z, hx, hz, h }) => {
  for (const [a, d] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    m.board(
      V(x + a * (hx - 0.1), y, z + d * (hz - 0.09)),
      V(x + a * (hx - 0.1), y + h - 0.04, z + d * (hz - 0.09)),
      0.075,
      0.075,
      WOOD.dark,
      V(0, 0, 1),
    );
  for (const d of [-1, 1])
    m.box(x, y + h - 0.1, z + d * (hz - 0.08), 2 * hx - 0.24, 0.1, 0.03, WOOD.dark);
  for (const a of [-1, 1])
    m.board(
      V(x + a * (hx - 0.1), y + h - 0.1, z - hz + 0.1),
      V(x + a * (hx - 0.1), y + h - 0.1, z + hz - 0.1),
      0.03,
      0.1,
      WOOD.dark,
    );
  const n = 5;
  for (let i = 0; i < n; i++)
    m.box(
      x + m.rng.float(-0.012, 0.012),
      y + h - 0.02,
      z - hz + ((i + 0.5) * 2 * hz) / n,
      2 * hx,
      0.04,
      (2 * hz) / n - 0.006,
      WOOD.mid,
    );
  // A stool half under it, and one that fell.
  const stool = (at: Vector3, up: Vector3, side: Vector3) => {
    const over = new Vector3().crossVectors(up, side);
    for (const k of [0, 1, 2, 3]) {
      const a = (k + 0.5) * (Math.PI / 2);
      const out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(over, Math.sin(a));
      m.board(
        at.clone().addScaledVector(out, 0.17),
        at.clone().addScaledVector(out, 0.11).addScaledVector(up, 0.42),
        0.035,
        0.035,
        WOOD.dark,
        side,
      );
    }
    // Sawn from one wide board.
    const k = m.tone(WOOD.pale);
    m.sawn(
      at.clone().addScaledVector(up, 0.42),
      at.clone().addScaledVector(up, 0.458),
      circle(0.17, 24),
      [k.clone().multiplyScalar(1.15)],
      [k],
    );
  };
  stool(V(x + 0.25, y, z + hz + 0.12), V(0, 1, 0), V(1, 0, 0));
  stool(V(x - 0.9, y + 0.15, z - hz - 0.5), V(0.55, 0.08, -0.8).normalize(), V(0, 1, 0));
  m.as('wood');
  const top = y + h;
  // Supper for two, never eaten: tin plates, a mug, a bottle, a candle burnt down.
  const tin = c('#7f97a0');
  for (const [dx, dz] of [
    [-0.35, 0.2],
    [0.38, -0.14],
  ] as const)
    m.turned(
      x + dx,
      top,
      z + dz,
      [
        [0, 0.014],
        [0.075, 0.014],
        [0.115, 0.028],
        [0.118, 0.022],
        [0.08, 0],
        [0, 0],
      ],
      tin,
      14,
    );
  m.turned(
    x + 0.62,
    top,
    z + 0.1,
    [
      [0, 0.008],
      [0.036, 0.008],
      [0.038, 0.085],
      [0.042, 0.085],
      [0.041, 0],
      [0, 0],
    ],
    c('#a8392c'),
    16,
  );
  m.turned(
    x - 0.02,
    top,
    z - 0.18,
    [
      [0.022, 0.29],
      [0.026, 0.27],
      [0.02, 0.26],
      [0.022, 0.19],
      [0.042, 0.15],
      [0.042, 0.005],
      [0, 0],
    ],
    c('#2f4a34'),
    14,
  );
  m.turned(
    x + 0.08,
    top,
    z + 0.16,
    [
      [0, 0.07],
      [0.018, 0.068],
      [0.021, 0.02],
      [0.05, 0.012],
      [0.055, 0.004],
      [0.05, 0],
      [0, 0],
    ],
    c('#cdbf9a'),
    12,
  );
  // A sheet of paper and a pencil.
  m.box(x - 0.56, top + 0.002, z - 0.16, 0.21, 0.003, 0.28, c('#c9bb95'), 0);
  m.as('plain');
};

const stove: Make = (m, { x, y, z, hx, hz }) => {
  const black = IRON;
  for (const a of [-1, 1])
    for (const d of [-1, 1])
      m.board(
        V(x + a * (hx - 0.08), y, z + d * (hz - 0.08)),
        V(x + a * (hx - 0.1), y + 0.2, z + d * (hz - 0.1)),
        0.05,
        0.05,
        black,
        V(0, 0, 1),
      );
  const [w, d] = [hx - 0.04, hz - 0.04];
  m.box(x, y + 0.5, z, 2 * w, 0.6, 2 * d, black, 0.03);
  m.box(x, y + 0.21, z, 2 * w + 0.05, 0.045, 2 * d + 0.05, black, 0.3);
  m.box(x, y + 0.825, z, 2 * hx + 0.04, 0.05, 2 * hz + 0.04, black, 0.3);
  // Cast in plates: ribs up its corners, a raised field with a smaller one in it on each side.
  for (const a of [-1, 1])
    for (const e of [-1, 1])
      m.board(
        V(x + a * w, y + 0.22, z + e * d),
        V(x + a * w, y + 0.8, z + e * d),
        0.05,
        0.05,
        black,
      );
  const field = (q: (u: number, t: number, off: number) => Vector3, n: Vector3, wide: number) => {
    const [l, h0, h1] = [wide - 0.07, y + 0.3, y + 0.73];
    for (const t of [h0, h1]) m.board(q(-l, t, 0.006), q(l, t, 0.006), 0.03, 0.02, black, n, 0);
    for (const u of [-l, l]) m.board(q(u, h0, 0.006), q(u, h1, 0.006), 0.03, 0.02, black, n, 0);
    m.board(
      q(-l + 0.09, y + 0.515, 0.002),
      q(l - 0.09, y + 0.515, 0.002),
      0.24,
      0.016,
      black,
      n,
      0,
    );
  };
  for (const a of [-1, 1]) field((u, t, off) => V(x + a * (w + off), t, z + u), V(a, 0, 0), d);
  field((u, t, off) => V(x + u, t, z - d - off), V(0, 0, -1), w);
  for (const a of [-0.17, 0.17])
    m.turned(
      x + a,
      y + 0.849,
      z + 0.1,
      [
        [0, 0.012],
        [0.1, 0.012],
        [0.11, 0],
      ],
      black,
      18,
    );
  // Its door, the side turned to the room: two hinges, a latch, slots to let the air in.
  const front = z + d;
  m.box(x, y + 0.53, front + 0.012, 0.46, 0.36, 0.03, black, 0.25);
  m.box(x, y + 0.53, front + 0.026, 0.34, 0.24, 0.02, black, 0.4);
  for (const t of [0.42, 0.64]) {
    m.board(
      V(x - 0.26, y + t, front + 0.034),
      V(x - 0.08, y + t, front + 0.034),
      0.035,
      0.014,
      RUST,
      V(0, 0, 1),
    );
    m.pipe(
      [
        [x - 0.245, y + t - 0.04, front + 0.03, 0.014],
        [x - 0.245, y + t + 0.04, front + 0.03, 0.014],
      ],
      RUST,
      8,
    );
  }
  m.box(x, y + 0.275, front + 0.008, 0.4, 0.07, 0.02, black, 0.3);
  m.as('iron');
  for (const u of [-0.12, -0.04, 0.04, 0.12])
    m.box(x + u, y + 0.275, front + 0.018, 0.045, 0.02, 0.006, c('#050505'), 0);
  m.as('plain');
  m.pipe(
    [
      [x + 0.19, y + 0.53, front + 0.02, 0.012],
      [x + 0.19, y + 0.53, front + 0.07, 0.012],
    ],
    c('#8b7a55'),
    8,
  );
  m.board(
    V(x + 0.19, y + 0.57, front + 0.075),
    V(x + 0.19, y + 0.43, front + 0.085),
    0.022,
    0.018,
    c('#8b7a55'),
    V(0, 0, 1),
  );
  m.as('iron');
  const up = y + 3.3;
  m.pipe(
    [
      [x, y + 0.82, z - 0.18, 0.085],
      [x, y + 1.6, z - 0.18, 0.085],
      [x, up, z - 0.18, 0.085],
    ],
    m.tone(RUST, 0.05),
    16,
  );
  for (const t of [0.86, 1.58, 2.3])
    m.pipe(
      [
        [x, y + t, z - 0.18, 0.095],
        [x, y + t + 0.05, z - 0.18, 0.095],
      ],
      IRON,
      16,
    );
  m.as('iron');
  // A kettle, enamelled: lid and knob, spout, a handle over it.
  const blue = c('#3f6470');
  const [kx, ky, kz] = [x + 0.17, y + 0.861, z + 0.1];
  m.turned(
    kx,
    ky,
    kz,
    [
      [0, 0.205],
      [0.014, 0.2],
      [0.016, 0.188],
      [0.008, 0.178],
      [0.03, 0.172],
      [0.056, 0.16],
      [0.062, 0.152],
      [0.066, 0.146],
      [0.09, 0.122],
      [0.106, 0.085],
      [0.11, 0.045],
      [0.104, 0.012],
      [0.096, 0],
      [0, 0],
    ],
    blue,
    16,
  );
  m.pipe(
    [
      [kx + 0.08, ky + 0.05, kz + 0.04, 0.024],
      [kx + 0.115, ky + 0.07, kz + 0.058, 0.019],
      [kx + 0.138, ky + 0.105, kz + 0.07, 0.014],
      [kx + 0.155, ky + 0.14, kz + 0.079, 0.012],
      [kx + 0.158, ky + 0.143, kz + 0.081, 0.006],
    ],
    blue,
    10,
  );
  m.pipe(
    Array.from({ length: 13 }, (_, i): [number, number, number, number] => {
      const a = (i / 12) * Math.PI;
      const r = Math.cos(a) * 0.085;
      return [kx + r * 0.9, ky + 0.12 + Math.sin(a) * 0.14, kz + r * 0.45, i % 12 ? 0.006 : 0.002];
    }),
    IRON,
    7,
  );
  m.as('iron');
  // Firewood beside it: sawn through, some with their bark on, some split.
  const bark = c('#4b3a2c');
  const rings = ['#9a7146', '#c9a06a', '#b58a55', '#8d6a45'].map(c);
  const thick = 0.062;
  for (const [i, n] of [4, 3, 2].entries())
    for (let k = 0; k < n; k++) {
      const r = thick * m.rng.float(0.88, 1);
      const px = x + hx + 0.16 + (k + i / 2) * 2 * thick;
      const py = y + r + i * thick * 1.76;
      const end = m.rng.float(-0.03, 0.03);
      const turn = m.rng.float(0, 6.28);
      const split = m.rng.next() < 0.4;
      // Half a log lies on its back.
      const line = split
        ? Array.from({ length: 8 }, (_, q): [number, number] => {
            const a = Math.PI + (q / 7) * Math.PI;
            return [Math.cos(a) * r, Math.sin(a) * r * 1.1 + r * 0.3];
          })
        : circle(r, 10).map(([p, q]): [number, number] => {
            const a = Math.atan2(q, p) + turn;
            const l = Math.hypot(p, q) * (1 + 0.05 * Math.sin(3 * a));
            return [Math.cos(a) * l, Math.sin(a) * l];
          });
      const pale = m.tone(c('#b98f5c'), 0.1);
      const sides = split
        ? line.map((_, q) => (q < 7 ? m.tone(bark, 0.2) : pale))
        : [m.tone(bark, 0.25)];
      const shade = m.rng.float(0.85, 1.05);
      m.sawn(
        V(px, py, z - 0.36 + end),
        V(px, py, z + 0.06 + end),
        line,
        sides,
        rings.map((q) => q.clone().multiplyScalar(shade)),
      );
    }
  m.as('wood');
};

const shelf: Make = (m, { x, y, z, hx, hz, h }) => {
  for (const d of [-1, 1])
    m.board(
      V(x, y, z + d * (hz - 0.015)),
      V(x, y + h, z + d * (hz - 0.015)),
      0.034,
      2 * hx,
      WOOD.mid,
      V(1, 0, 0),
      0.2,
    );
  const at = [0.08, 0.48, 0.88, 1.28, h - 0.02];
  for (const t of at)
    m.board(V(x, y + t, z - hz + 0.03), V(x, y + t, z + hz - 0.03), 2 * hx - 0.01, 0.026, WOOD.mid);
  m.board(
    V(x + hx - 0.01, y + 0.3, z - hz),
    V(x + hx - 0.01, y + h - 0.1, z + hz),
    0.1,
    0.014,
    WOOD.dark,
    V(1, 0, 0),
  );
  m.as('wood');
  const jars = ['#8a5a2c', '#7a2f25', '#b08a3c', '#4d6a4a', '#90a0a0', '#b7a98a'].map(c);
  for (const [i, t] of at.slice(0, 4).entries()) {
    let u = z - hz + 0.1;
    while (u < z + hz - 0.12) {
      const kind = m.rng.int(0, 9);
      const k = jars[m.rng.int(0, jars.length - 1)]!;
      const px = x - 0.03 + m.rng.float(-0.03, 0.03);
      if (i > 0 && kind < 3) {
        // Books, one leaning.
        for (let n = m.rng.int(3, 6); n > 0 && u < z + hz - 0.1; n--) {
          const w = m.rng.float(0.022, 0.045);
          const high = m.rng.float(0.17, 0.25);
          const lean = n === 1 ? 0.05 : 0;
          m.board(
            V(px, y + t + 0.014, u + lean),
            V(px, y + t + 0.014 + high, u - lean * 0.2),
            w,
            0.15,
            jars[m.rng.int(0, jars.length - 1)]!.clone().multiplyScalar(0.7),
            V(1, 0, 0),
            0,
          );
          u += w + 0.004;
        }
        u += 0.06;
      } else if (kind < 8) {
        const r = m.rng.float(0.036, 0.062);
        const high = m.rng.float(0.09, 0.2);
        m.turned(
          px,
          y + t + 0.013,
          u + r,
          [
            [0, high],
            [r * 0.82, high],
            [r * 0.85, high - 0.02],
            [r * 0.8, high - 0.022],
            [r, high - 0.05],
            [r, 0.004],
            [0, 0],
          ],
          m.tone(k, 0.15),
          9,
        );
        u += 2 * r + m.rng.float(0.012, 0.09);
      } else u += m.rng.float(0.08, 0.2);
    }
  }
  m.as('plain');
};

const chest: Make = (m, { x, y, z, hx, hz, h }) => {
  const low = h * 0.6;
  for (const s of [0, 1, 2]) {
    const t = y + 0.03 + ((s + 0.5) * low) / 3;
    for (const a of [-1, 1])
      m.board(
        V(x + a * (hx - 0.015), t, z - hz),
        V(x + a * (hx - 0.015), t, z + hz),
        low / 3 - 0.004,
        0.03,
        WOOD.dark,
        V(1, 0, 0),
      );
    for (const d of [-1, 1])
      m.box(x, t, z + d * (hz - 0.015), 2 * hx - 0.05, low / 3 - 0.004, 0.03, WOOD.dark);
  }
  // A lid that swells.
  const n = 6;
  const arc = (i: number) => {
    const a = (i / n) * Math.PI;
    return V(x - Math.cos(a) * hx, y + 0.04 + low + Math.sin(a) * (h - low - 0.05), 0);
  };
  for (let i = 0; i < n; i++) {
    const [p, q] = [arc(i), arc(i + 1)];
    const mid = p.clone().add(q).multiplyScalar(0.5);
    const up = V(-(q.y - p.y), q.x - p.x, 0).normalize();
    m.board(
      V(mid.x, mid.y, z - hz),
      V(mid.x, mid.y, z + hz),
      p.distanceTo(q) + 0.004,
      0.026,
      WOOD.mid,
      up,
    );
  }
  m.box(x, y + low * 0.6, z, 2 * hx - 0.08, low, 2 * hz - 0.08, WOOD.dark, 0);
  m.as('wood');
  for (const d of [-0.62, 0.62]) {
    for (const a of [-1, 1])
      m.board(
        V(x + a * (hx + 0.004), y + 0.02, z + d * hz),
        V(x + a * (hx + 0.004), y + low + 0.05, z + d * hz),
        0.05,
        0.012,
        RUST,
        V(1, 0, 0),
      );
    for (let i = 0; i < n; i++) {
      const [p, q] = [arc(i), arc(i + 1)];
      const up = V(-(q.y - p.y), q.x - p.x, 0)
        .normalize()
        .multiplyScalar(0.016);
      m.board(
        p.add(up).setZ(z + d * hz),
        q.add(up).setZ(z + d * hz),
        0.05,
        0.01,
        RUST,
        up.clone().normalize(),
      );
    }
  }
  m.box(x + hx + 0.012, y + low + 0.01, z, 0.02, 0.11, 0.1, c('#9a7b3c'), 0.1);
  m.as('plain');
};

const curtain: Make = (m, { x, y, z, hx, h }) => {
  const wide = 2 * hx;
  const drop = h - 0.03;
  const hooks = 8;
  const folds = (u: number, v: number) =>
    Math.sin(u * 39 + 0.6 * Math.sin(v * 3)) * (0.022 + 0.043 * v) +
    0.02 * v * Math.sin(u * 17 + 2);
  // Gathered on its rings: between them its edge sags, and its hem hangs as long as the folds let it.
  const at = (u: number, v: number) => {
    const sag = 0.035 * Math.sin(u * hooks * Math.PI) ** 2 * (1 - v) ** 8;
    const hem =
      (0.035 * Math.sin(u * 9 + 1) + 0.018 * Math.sin(u * 39 + 1.2) + 0.012 * Math.sin(u * 61)) * v;
    return V(
      x + (u - 0.5) * wide * (1 - 0.05 * v),
      y + h - 0.06 - sag - v * (drop - 0.11) + hem,
      z + folds(u, v),
    );
  };
  for (const side of [1, -1])
    sheetOf(
      m.b,
      side > 0 ? 60 : 24,
      side > 0 ? 8 : 4,
      // Two sides of one cloth, in one place: of each only its front is drawn.
      (s, v) => at(side > 0 ? s : 1 - s, v),
      (s, v) => {
        const u = side > 0 ? s : 1 - s;
        // What lies deep in a fold is darker, and its foot is dirty.
        const deep = side * Math.sin(u * 39 + 0.6 * Math.sin(v * 3));
        return c('#b5a27a').multiplyScalar((0.8 + 0.2 * deep) * (1 - 0.3 * v ** 3));
      },
      (s, v) => [(side > 0 ? s : 1 - s) * wide * 1.35, v * drop],
    );
  m.as('check');
  const rod = y + h + 0.012;
  // On a stand of its own, so that it hangs from something whatever of the house is in the picture:
  // two posts on feet, the rod lashed into their forks.
  const post = hx + 0.1;
  const reach = post + 0.09;
  for (const a of [-1, 1]) {
    const px = x + a * post;
    m.board(V(px, y + 0.03, z), V(px, y + h + 0.005, z), 0.055, 0.055, WOOD.mid, V(0, 0, 1), 0.2);
    m.board(V(px, y + 0.035, z - 0.3), V(px, y + 0.035, z + 0.3), 0.07, 0.07, WOOD.dark);
    for (const d of [-1, 1]) {
      m.board(V(px, y + 0.06, z + d * 0.24), V(px, y + 0.36, z + d * 0.02), 0.04, 0.035, WOOD.dark);
      m.board(
        V(px, y + h - 0.06, z + d * 0.034),
        V(px, y + h + 0.05, z + d * 0.036),
        0.045,
        0.02,
        WOOD.dark,
        V(0, 0, 1),
      );
    }
  }
  m.pipe(
    [
      [x - reach - 0.001, rod, z, 0.001],
      [x - reach, rod, z, 0.018],
      [x + reach, rod, z, 0.018],
      [x + reach + 0.001, rod, z, 0.001],
    ],
    WOOD.pale,
    10,
  );
  m.as('wood');
  for (let i = 0; i <= hooks; i++) {
    const px = x + (i / hooks - 0.5) * wide * 0.985;
    const ring: [number, number, number, number][] = Array.from({ length: 9 }, (_, k) => {
      const a = (k / 8) * Math.PI * 2;
      return [px, rod - 0.022 + Math.cos(a) * 0.042, z + Math.sin(a) * 0.036, 0.0045];
    });
    m.pipe(ring, c('#5a5148'), 4);
  }
  m.as('iron');
  const hemp = c('#a58d62');
  for (const a of [-1, 1]) {
    const px = x + a * post;
    // Over the rod on one side of the post, under its fork on the other, three times.
    for (const o of [-0.02, 0, 0.02])
      rope(
        m,
        Array.from({ length: 13 }, (_, i): [number, number, number] => {
          const t = (i / 12) * Math.PI * 2;
          return [
            px + 0.036 * Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.5 + o * 0.3,
            rod - 0.022 + o * 0.6 + 0.036 * Math.cos(t),
            z + 0.045 * Math.sin(t),
          ];
        }),
        0.007,
        hemp,
      );
    rope(
      m,
      [
        [px + 0.02, rod - 0.04, z + 0.055],
        [px + 0.03, rod - 0.08, z + 0.062],
        [px + 0.022, rod - 0.17, z + 0.05],
        [px + 0.03, rod - 0.25, z + 0.048],
      ],
      0.0065,
      hemp,
    );
  }
  m.as('plain');
};
/** A cloth drawn from both sides, of each only its front: and coarser from behind, where few look. */
function cloth(
  m: Maker,
  nu: number,
  nv: number,
  at: (u: number, v: number) => Vector3,
  color: (u: number, v: number, side: 1 | -1) => Color,
): void {
  for (const side of [1, -1] as const) {
    const q = (s: number) => (side > 0 ? s : 1 - s);
    sheetOf(
      m.b,
      side > 0 ? nu : Math.ceil(nu / 3),
      side > 0 ? nv : Math.ceil(nv / 2),
      (s, v) => at(q(s), v),
      (s, v) => color(q(s), v, side),
      (s, v) => [q(s), v],
    );
  }
}

/** An iron bedstead, its blanket half off it: under it is room, and dark. */
const bed: Make = (m, { x, y, z, hx, hz, h, fx, fz }) => {
  // `u` from its head to its foot, `w` from the wall to the room.
  const P = (u: number, t: number, w: number) => V(x + fx * u, y + t, z + fz * w);
  const stop = (u: number, t: number, w: number, r: number) =>
    [...P(u, t, w).toArray(), r] as [number, number, number, number];
  const paint = c('#8f9a92');
  const [a, b] = [hx - 0.03, hz - 0.03];
  for (const e of [-1, 1]) {
    const high = e < 0 ? 1.12 : 0.86;
    for (const d of [-1, 1]) {
      m.pipe([stop(e * a, 0, d * b, 0.021), stop(e * a, high, d * b, 0.021)], paint, 10);
      const q = P(e * a, high - 0.005, d * b);
      m.turned(
        q.x,
        q.y,
        q.z,
        [
          [0, 0.06],
          [0.02, 0.052],
          [0.03, 0.03],
          [0.02, 0.008],
          [0.012, 0],
        ],
        c('#9a7b3c'),
        10,
      );
    }
    for (const t of [high - 0.06, 0.42])
      m.pipe([stop(e * a, t, -b, 0.014), stop(e * a, t, b, 0.014)], paint, 8);
    for (let i = 1; i < 5; i++) {
      const w = -b + (i / 5) * 2 * b;
      m.pipe([stop(e * a, 0.42, w, 0.009), stop(e * a, high - 0.06, w, 0.009)], paint, 5);
    }
  }
  for (const d of [-1, 1]) m.board(P(-a, 0.36, d * b), P(a, 0.36, d * b), 0.022, 0.05, paint);
  m.as('iron');
  for (let i = 0; i < 7; i++) {
    const u = -a + 0.14 + (i * (2 * a - 0.28)) / 6;
    m.board(P(u, 0.37, -b), P(u, 0.37, b), 0.09, 0.02, WOOD.dark, undefined, 0);
  }
  m.as('wood');
  // A mattress that has lain long, a pillow with the dent still in it.
  const top = h - 0.06;
  m.board(
    P(-a + 0.02, 0.47, 0),
    P(a - 0.02, 0.47, 0),
    2 * hz - 0.1,
    0.18,
    c('#a79a7e'),
    undefined,
    0.3,
  );
  const soft = (o: Vector3, l: number, w: number, t: number, k: Color, dent: number) =>
    sheetOf(
      m.b,
      14,
      9,
      (u, v) => {
        const [i, j] = [-u * Math.PI * 2, (v - 0.5) * Math.PI];
        const q = (s: number, e: number) => Math.sign(s) * Math.abs(s) ** e;
        const [p, r] = [
          q(Math.cos(i), 0.5) * Math.cos(j) ** 0.6,
          q(Math.sin(i), 0.5) * Math.cos(j) ** 0.6,
        ];
        const d = dent * Math.exp(-(p * p + r * r) * 3) * (v > 0.5 ? 1 : 0);
        return V(o.x + p * l, o.y + Math.sin(j) * t * (1 - d), o.z + r * w);
      },
      (_, v) => k.clone().multiplyScalar(0.72 + 0.28 * v),
      (u, v) => [u, v],
    );
  soft(P(-a + 0.26, top + 0.05, -0.02), 0.19, 0.32, 0.075, c('#b9ad92'), 0.6);
  const wool = c('#7a2f26');
  const band = c('#b9a67c');
  const reach = [-0.34, a - 0.03] as const;
  const lay = (s: number, v: number) => {
    const u = reach[0] + s * (reach[1] - reach[0]);
    // From the wall across the top, over the edge and down, further down towards its foot.
    const over = 2 * hz - 0.1;
    const drop = 0.2 + 0.16 * s + 0.07 * Math.sin(s * 7) + 0.03 * Math.sin(s * 23);
    const l = v * (over + drop) - over;
    const crease =
      0.016 * Math.sin(s * 19 + v * 5) +
      0.014 * Math.sin(s * 8 - v * 11) +
      0.008 * Math.sin(v * 31 + s * 9);
    const back = 0.05 * Math.exp(-((s / 0.06) ** 2));
    const fall = 0.055;
    if (l < 0) {
      const edge = Math.max(0, l + fall) / fall;
      return P(
        u + 0.03 * Math.sin(v * 9) * (1 - s),
        top + 0.052 + crease + back - 0.016 * edge ** 2,
        l + b + 0.03,
      );
    }
    const wave = 0.022 * Math.sin(s * 34 + 2 * v) * Math.min(1, l * 8);
    return P(
      u + 0.03 * Math.sin(v * 9) * (1 - s),
      top + 0.036 + crease * 0.5 - l,
      b + 0.05 + wave + back * 0.6,
    );
  };
  cloth(
    m,
    40,
    12,
    // Turned so that its outer side is the one whose face it is.
    (s, v) => lay(fx * fz > 0 ? 1 - s : s, v),
    (q, v, side) => {
      const s = fx * fz > 0 ? 1 - q : q;
      const stripe = Math.abs(s - 0.8) < 0.035 || Math.abs(s - 0.9) < 0.018;
      const low = Math.max(0, v - 0.75) * 4;
      return (stripe ? band : wool)
        .clone()
        .multiplyScalar(
          (0.88 + 0.12 * Math.sin(s * 34 + 2 * v) * low) *
            (1 - 0.3 * low * low) *
            (side > 0 ? 1 : 0.55),
        );
    },
  );
  // Turned over and sewn where it ends.
  m.pipe(
    Array.from({ length: 15 }, (_, i): [number, number, number, number] => [
      ...(lay(0.004, i / 14).toArray() as [number, number, number]),
      0.015,
    ]),
    wool.clone().multiplyScalar(0.85),
    5,
  );
  m.as('plain');
  // At its foot somebody small slept: a basket, its cushion worn hollow, a tin bowl.
  const o = P(hx + 0.42, 0, -hz + 0.32);
  const cane = c('#a07a45');
  for (let i = 0; i < 3; i++)
    m.pipe(
      Array.from({ length: 19 }, (_, k): [number, number, number, number] => {
        const t = (k / 18) * Math.PI * 2;
        const r = 1 + i * 0.035;
        // Lower in front, to get in.
        return [
          o.x + Math.cos(t) * 0.27 * r,
          o.y + 0.03 + i * (0.05 - 0.02 * Math.max(0, fz * Math.sin(t)) ** 2),
          o.z + Math.sin(t) * 0.21 * r,
          0.032 * (1 + 0.08 * Math.sin(k * 2.6 + i)),
        ];
      }),
      m.tone(cane, 0.1),
      6,
    );
  m.as('wood');
  soft(V(o.x, o.y + 0.045, o.z), 0.235, 0.18, 0.05, c('#8f4638'), 0.7);
  m.turned(
    o.x + fx * 0.46,
    o.y,
    o.z + fz * 0.1,
    [
      [0, 0.01],
      [0.062, 0.012],
      [0.078, 0.045],
      [0.084, 0.045],
      [0.096, 0.004],
      [0, 0],
    ],
    c('#7f97a0'),
    18,
  );
  m.as('plain');
};

/** Two doors with slats to see out between; one doesn't close. */
const wardrobe: Make = (m, { x, y, z, hx, hz, h, fx, fz }) => {
  const P = (u: number, t: number, w: number) => V(x + fx * u, y + t, z + fz * w);
  const front = V(0, 0, fz);
  const k = c('#8f6038');
  const [foot, top] = [0.1, h - 0.07];
  for (const e of [-1, 1]) {
    for (const d of [-1, 1]) {
      m.board(
        P(e * (hx - 0.03), 0, d * (hz - 0.05)),
        P(e * (hx - 0.03), top, d * (hz - 0.05)),
        0.055,
        0.055,
        k,
        front,
      );
      m.board(
        P(e * (hx - 0.022), foot, d * (hz / 2 - 0.022)),
        P(e * (hx - 0.022), top, d * (hz / 2 - 0.022)),
        hz - 0.055,
        0.022,
        k,
        V(1, 0, 0),
        0.1,
      );
    }
  }
  for (const u of [-3, -1, 1, 3])
    m.board(
      P((u * (hx - 0.04)) / 4, foot, -hz + 0.03),
      P((u * (hx - 0.04)) / 4, top, -hz + 0.03),
      (hx - 0.04) / 2 - 0.004,
      0.02,
      k,
      front,
      0,
    );
  m.board(P(-hx + 0.03, foot, 0), P(hx - 0.03, foot, 0), 2 * hz - 0.06, 0.03, k);
  m.board(P(-hx + 0.02, top, 0), P(hx - 0.02, top, 0), 2 * hz - 0.03, 0.03, k);
  m.board(
    P(-hx - 0.015, top + 0.035, 0),
    P(hx + 0.015, top + 0.035, 0),
    2 * hz + 0.03,
    0.045,
    k,
    undefined,
    0.35,
  );
  m.board(
    P(-hx + 0.02, foot - 0.02, hz - 0.03),
    P(hx - 0.02, foot - 0.02, hz - 0.03),
    0.07,
    0.03,
    k,
    front,
  );
  const wide = hx - 0.035;
  const knobs: Vector3[] = [];
  for (const e of [-1, 1] as const) {
    // From its hinge at the side to the middle, turned out a little.
    const turn = e > 0 ? 0.2 : 0.015;
    const D = (l: number, t: number, off = 0) =>
      P(
        e * (hx - 0.032 - l * Math.cos(turn)) + e * off * Math.sin(turn) * -1,
        t,
        hz - 0.012 + l * Math.sin(turn) + off * Math.cos(turn),
      );
    const n = new Vector3().subVectors(D(0, 1, 1), D(0, 1)).normalize();
    const [lo, hi] = [foot + 0.03, top - 0.025];
    for (const l of [0.035, wide - 0.04]) m.board(D(l, lo), D(l, hi), 0.07, 0.026, k, n);
    for (const t of [lo + 0.04, lo + 0.72, hi - 0.035])
      m.board(D(0.06, t), D(wide - 0.07, t), 0.075, 0.024, k, n);
    for (const l of [0.29, 0.71])
      m.board(
        D(wide * l, lo + 0.06, -0.004),
        D(wide * l, lo + 0.7, -0.004),
        wide * 0.42,
        0.014,
        k,
        n,
      );
    const slats = 11;
    for (let i = 0; i < slats; i++) {
      const t = lo + 0.79 + (i * (hi - lo - 0.87)) / (slats - 1);
      // Leaning: from outside above one looks at them, from inside out between them.
      m.board(
        D(0.06, t),
        D(wide - 0.07, t),
        0.058,
        0.011,
        k,
        n
          .clone()
          .multiplyScalar(0.75)
          .add(V(0, 0.66, 0)),
        0,
      );
    }
    knobs.push(D(wide - 0.045, lo + 0.86, 0.01), D(wide - 0.045, lo + 0.86, 0.05));
  }
  m.as('wood');
  for (const i of [0, 2])
    m.pipe(
      [
        [...knobs[i]!.toArray(), 0.008],
        [...knobs[i + 1]!.toArray(), 0.018],
        [...knobs[i + 1]!.clone().add(front.clone().multiplyScalar(0.008)).toArray(), 0.004],
      ] as [number, number, number, number][],
      c('#9a7b3c'),
      10,
    );
  m.as('iron');
};

/** An engine and what it turns, in a frame of pipe, a tank on top; its sockets to the room. */
const generator: Make = (m, { x, y, z, hx, hz, h, fx, fz }) => {
  const P = (u: number, t: number, w: number) => V(x + fx * u, y + t, z + fz * w);
  const stop = (u: number, t: number, w: number, r: number) =>
    [...P(u, t, w).toArray(), r] as [number, number, number, number];
  const front = V(0, 0, fz);
  const pipe = c('#2f3b3d');
  const [a, b, r] = [hx - 0.03, hz - 0.03, 0.017];
  for (const e of [-1, 1]) {
    // Each end one bent pipe.
    const ring: [number, number, number, number][] = [];
    for (const [sw, st] of [
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ] as const)
      for (let i = 0; i <= 3; i++) {
        const t = Math.atan2(st, sw) - Math.PI / 4 + (i * Math.PI) / 6;
        ring.push(
          stop(
            e * a,
            h / 2 + st * (h / 2 - 0.1) + Math.sin(t) * 0.08,
            sw * (b - 0.08) + Math.cos(t) * 0.08,
            r,
          ),
        );
      }
    ring.push([...ring[0]!]);
    m.pipe(ring, pipe, 8);
  }
  for (const t of [0.022, h - 0.022])
    for (const d of [-1, 1])
      m.pipe([stop(-a, t, d * (b - 0.07), r), stop(a, t, d * (b - 0.07), r)], pipe, 8);
  for (const e of [-0.3, 0.3])
    m.board(P(e, 0.09, -b + 0.05), P(e, 0.09, b - 0.05), 0.07, 0.05, IRON);
  // The engine with its cooling ribs, the pull start at its end, the pot its smoke goes through.
  m.board(P(0.02, 0.3, 0), P(0.36, 0.3, 0), 0.34, 0.36, c('#55565a'), undefined, 0.12);
  for (let i = 0; i < 6; i++)
    m.board(
      P(0.06, 0.475 + i * 0.03, -0.02),
      P(0.33, 0.475 + i * 0.03, -0.02),
      0.3,
      0.012,
      c('#6a6b6e'),
      undefined,
      0,
    );
  m.pipe(
    [
      stop(0.35, 0.32, 0, 0.14),
      stop(0.42, 0.32, 0, 0.14),
      stop(0.44, 0.32, 0, 0.1),
      stop(0.445, 0.32, 0, 0.001),
    ],
    RUST,
    20,
  );
  m.pipe(
    [stop(0.36, 0.46, -0.17, 0.02), stop(0.3, 0.52, -0.24, 0.02), stop(0.24, 0.52, -0.25, 0.02)],
    RUST,
    8,
  );
  m.pipe(
    [
      stop(0.26, 0.52, -0.24, 0.001),
      stop(0.25, 0.52, -0.24, 0.066),
      stop(-0.12, 0.52, -0.24, 0.066),
      stop(-0.13, 0.52, -0.24, 0.001),
    ],
    RUST,
    14,
  );
  // What it turns, ribbed all round.
  m.pipe(
    Array.from({ length: 15 }, (_, i) =>
      stop(0.02 - i * 0.03, 0.29, 0, i % 2 ? 0.145 : 0.158),
    ).concat([stop(-0.43, 0.29, 0, 0.12), stop(-0.435, 0.29, 0, 0.001)]),
    c('#4a5b57'),
    14,
  );
  m.as('iron');
  // The tank.
  const red = c('#93402a');
  m.board(P(-0.4, 0.765, 0), P(0.4, 0.765, 0), 2 * b - 0.14, 0.17, red, undefined, 0.3);
  m.board(P(-0.41, 0.745, 0), P(0.41, 0.745, 0), 2 * b - 0.12, 0.014, red, undefined, 0.3);
  const cap = P(0.2, 0.845, 0);
  m.turned(
    cap.x,
    cap.y,
    cap.z,
    [
      [0, 0.032],
      [0.036, 0.03],
      [0.042, 0.022],
      [0.042, 0],
    ],
    IRON,
    16,
  );
  m.as('iron');
  // Its panel: two sockets, a dial, a switch; and the grip of its cord.
  m.board(P(-0.42, 0.52, b - 0.06), P(-0.04, 0.52, b - 0.06), 0.24, 0.05, c('#b7ab8c'), front, 0.1);
  for (const u of [-0.36, -0.25])
    m.pipe(
      [
        stop(u, 0.5, b - 0.04, 0.036),
        stop(u, 0.5, b - 0.026, 0.036),
        stop(u, 0.5, b - 0.026, 0.001),
      ],
      c('#1c1a19'),
      14,
    );
  m.pipe(
    [
      stop(-0.12, 0.55, b - 0.04, 0.048),
      stop(-0.12, 0.55, b - 0.024, 0.048),
      stop(-0.12, 0.55, b - 0.024, 0.001),
    ],
    c('#d8ceb0'),
    18,
  );
  m.board(
    P(-0.125, 0.535, b - 0.021),
    P(-0.15, 0.575, b - 0.021),
    0.006,
    0.003,
    c('#7a1f18'),
    front,
    0,
  );
  m.board(P(-0.17, 0.455, b - 0.03), P(-0.07, 0.455, b - 0.03), 0.03, 0.03, c('#a8392c'), front);
  m.board(P(0.455, 0.4, 0.05), P(0.455, 0.4, 0.15), 0.03, 0.03, c('#1c1a19'));
  // The crank it is started with, its grip painted for who has to find it in the dark.
  // At its end, where one comes in.
  const turn = (d: number, t: number, k: number) => stop(hx + d, 0.34 + k * 0.17, -k * 0.13, t);
  m.pipe(
    [turn(-0.12, 0.03, 0), turn(-0.05, 0.03, 0), turn(-0.05, 0.016, 0), turn(0.05, 0.016, 0)]
      .concat([turn(0.07, 0.016, 0.12), turn(0.07, 0.016, 0.9), turn(0.09, 0.013, 1)])
      .concat([turn(0.19, 0.013, 1)]),
    c('#8d9092'),
    7,
  );
  m.pipe(
    [turn(0.1, 0.001, 1), turn(0.101, 0.024, 1), turn(0.215, 0.026, 1), turn(0.22, 0.001, 1)],
    c('#d9a21e'),
    9,
  );
  // Beside it a can of fuel, pressed with a cross.
  const olive = c('#5b6340');
  const q = (u: number, t: number, w: number) => P(-hx - 0.3 + u, t, -0.1 + w);
  m.board(q(0, 0.005, 0), q(0, 0.42, 0), 0.33, 0.16, olive, front, 0.2);
  for (const e of [-1, 1])
    m.board(q(-0.11 * e, 0.07, 0.081), q(0.11 * e, 0.35, 0.081), 0.026, 0.012, olive, front);
  for (const w of [-0.045, 0, 0.045])
    m.pipe(
      [
        [...q(-0.1, 0.415, w).toArray(), 0.008],
        [...q(-0.085, 0.455, w).toArray(), 0.008],
        [...q(0.05, 0.455, w).toArray(), 0.008],
        [...q(0.065, 0.415, w).toArray(), 0.008],
      ] as [number, number, number, number][],
      olive,
      6,
    );
  m.pipe(
    [
      [...q(0.12, 0.41, 0).toArray(), 0.03],
      [...q(0.15, 0.46, 0).toArray(), 0.03],
      [...q(0.152, 0.463, 0).toArray(), 0.001],
    ] as [number, number, number, number][],
    RUST,
    12,
  );
  m.as('plain');
};

/** On the wall one faces at the task: fuses behind a small iron door, and the cable to them. */
function fuses(plan: BuildingPlan, m: Maker): Solid['wall'] {
  const { fuses: socket, floor } = plan;
  const room = plan.rooms.find((r) => r.id === socket.room)!;
  const look = V(-Math.sin(socket.yaw), 0, -Math.cos(socket.yaw)).round();
  const alongX = look.z !== 0;
  const line = alongX ? room.z + look.z * room.hz : room.x + look.x * room.hx;
  const wall = plan.walls.find((w) =>
    alongX
      ? w.from[1] === w.to[1] && w.from[1] === line
      : w.from[0] === w.to[0] && w.from[0] === line,
  )!;
  const side = V(-look.z, 0, look.x);
  const P = (u: number, t: number, off: number) =>
    V(alongX ? socket.x : line, floor + t, alongX ? line : socket.z)
      .addScaledVector(side, u)
      .addScaledVector(look, -(wall.t / 2 + off));
  const stop = (u: number, t: number, off: number, r: number) =>
    [...P(u, t, off).toArray(), r] as [number, number, number, number];
  const out = look.clone().negate();
  const grey = c('#6f7a72');
  const [a, lo, hi, deep] = [0.21, 1.22, 1.78, 0.12];
  m.board(
    P(-a - 0.07, (lo + hi) / 2, 0.012),
    P(a + 0.07, (lo + hi) / 2, 0.012),
    hi - lo + 0.12,
    0.024,
    WOOD.dark,
    out,
  );
  m.as('wood');
  m.board(
    P(-a, (lo + hi) / 2, 0.03),
    P(a, (lo + hi) / 2, 0.03),
    hi - lo,
    0.012,
    c('#2a2c2b'),
    out,
    0,
  );
  for (const e of [-1, 1]) {
    m.board(
      P(e * a, lo, 0.024 + deep / 2),
      P(e * a, hi, 0.024 + deep / 2),
      deep,
      0.014,
      grey,
      V(1, 0, 0).applyAxisAngle(V(0, 1, 0), alongX ? 0 : Math.PI / 2),
      0,
    );
    const t = e < 0 ? lo : hi;
    m.board(P(-a, t, 0.024 + deep / 2), P(a, t, 0.024 + deep / 2), deep, 0.014, grey, undefined, 0);
  }
  // Its door hangs open, a list of what goes where on the inside.
  const turn = 1.9;
  const D = (l: number, t: number, off = 0) =>
    P(
      -a + l * Math.cos(turn) - off * Math.sin(turn),
      t,
      0.024 + deep + l * Math.sin(turn) + off * Math.cos(turn),
    );
  const n = new Vector3().subVectors(D(0, 1, 1), D(0, 1)).normalize();
  m.board(D(0.01, (lo + hi) / 2), D(2 * a, (lo + hi) / 2), hi - lo, 0.014, grey, n, 0.2);
  // The lever at its side, down: off.
  m.board(P(a + 0.01, 1.5, 0.08), P(a + 0.045, 1.5, 0.08), 0.06, 0.05, IRON, undefined, 0);
  m.board(P(a + 0.045, 1.51, 0.08), P(a + 0.05, 1.37, 0.14), 0.022, 0.022, c('#a8392c'));
  m.as('iron');
  m.board(D(0.08, 1.52, -0.01), D(2 * a - 0.07, 1.52, -0.01), 0.3, 0.003, c('#c9bb95'), n, 0);
  for (let i = 0; i < 6; i++) {
    const [u, t] = [-0.1 + (i % 3) * 0.1, i < 3 ? 1.62 : 1.4];
    m.board(P(u, t - 0.06, 0.045), P(u, t + 0.06, 0.045), 0.06, 0.024, c('#3a3330'), out, 0.15);
    // Of porcelain; where one is missing there is only its hole.
    if (i === 1 || i === 5)
      m.pipe(
        [stop(u, t, 0.056, 0.02), stop(u, t, 0.0585, 0.02), stop(u, t, 0.0585, 0.001)],
        c('#050505'),
        10,
      );
    else
      m.pipe(
        [
          stop(u, t, 0.05, 0.024),
          stop(u, t, 0.085, 0.024),
          stop(u, t, 0.092, 0.018),
          stop(u, t, 0.094, 0.001),
        ],
        c('#d6cbb0'),
        12,
      );
  }
  m.as('plain');
  // A pipe up the wall for its wires, clipped to it, and the cable from below, its end bare.
  m.pipe(
    [stop(0, hi, 0.05, 0.016), stop(0, hi + 0.6, 0.05, 0.016), stop(0, hi + 1.1, 0.05, 0.016)],
    IRON,
    8,
  );
  for (const t of [hi + 0.25, hi + 0.75])
    m.board(P(-0.04, t, 0.05), P(0.04, t, 0.05), 0.03, 0.04, IRON, out, 0);
  m.as('iron');
  rope(
    m,
    [
      P(-0.1, lo, 0.07),
      P(-0.12, lo - 0.16, 0.08),
      P(-0.3, lo - 0.42, 0.05),
      P(-0.55, 0.62, 0.04),
      P(-0.68, 0.34, 0.06),
      P(-0.62, 0.24, 0.13),
      P(-0.54, 0.34, 0.14),
    ].map((p) => p.toArray()),
    0.011,
    c('#1c1a19'),
  );
  m.as('plain');
  return [alongX ? 'z' : 'x', line];
}
/** A rain barrel: staves that bulge, two rusted hoops, the lid sunk into it. */
const barrel: Make = (m, { x, y, z, hx, h }) => {
  const r = hx - 0.01;
  const belly = (t: number) => r * (0.76 + 0.24 * Math.sin(Math.PI * t));
  const staves = 12;
  const tones = Array.from({ length: staves }, () => m.tone(c('#4e3622'), 0.3));
  // Two columns to a stave: its middle, and the joint to the next one.
  sheetOf(
    m.b,
    2 * staves,
    5,
    (u, v) => {
      const a = -u * Math.PI * 2;
      const q = belly(1 - v) - (Math.round(u * 2 * staves) % 2 ? 0 : 0.004);
      return V(x + Math.cos(a) * q, y + (1 - v) * h, z + Math.sin(a) * q);
    },
    (u, v) => {
      const k = Math.round(u * 2 * staves);
      return tones[Math.floor(k / 2) % staves]!.clone().multiplyScalar(
        (k % 2 ? 1 : 0.4) * (1 - 0.35 * v * v),
      );
    },
    (u, v) => [u, v],
  );
  m.turned(
    x,
    y,
    z,
    [
      [0, h - 0.05],
      [belly(1) - 0.025, h - 0.05],
      [belly(1) - 0.02, h],
      [belly(1), h - 0.001],
    ],
    WOOD.dark,
    16,
  );
  m.as('wood', true);
  for (const t of [0.2, 0.8])
    m.turned(
      x,
      y,
      z,
      [
        [belly(t + 0.04) - 0.004, (t + 0.035) * h],
        [belly(t + 0.03) + 0.008, (t + 0.034) * h],
        [belly(t - 0.03) + 0.008, (t - 0.034) * h],
        [belly(t - 0.04) - 0.004, (t - 0.035) * h],
      ],
      c('#8a4a26'),
      18,
    );
  m.as('plain', true);
};

/** Firewood against the wall, its sawn ends out. */
const logs: Make = (m, { x, y, z, hx, hz, h, fz }) => {
  const r = h / 6.4;
  for (const [row, n] of [5, 4, 3].entries())
    for (let i = 0; i < n; i++) {
      const k = m.rng.float(0.86, 1.06);
      const at = (d: number) =>
        V(
          x + (i - (n - 1) / 2) * (hx / 2.55) + m.rng.float(-0.01, 0.01),
          y + r + row * r * 1.72,
          z + fz * d,
        );
      m.sawn(
        at(-hz),
        at(hz - m.rng.float(0, 0.07)),
        circle(r * 1.06 * k, 7),
        [WOOD.dark.clone().multiplyScalar(m.rng.float(0.6, 0.85))],
        [m.tone(WOOD.pale, 0.1)],
      );
    }
  m.as('wood', true);
};

const MAKES: Record<string, Make | undefined> = {
  barrel,
  logs,
  table,
  stove,
  shelf,
  chest,
  curtain,
  bed,
  wardrobe,
  generator,
};

/** Casing, sill, cross bars and, if shut, the boards nailed over an opening; and its doorway's frame. */
function frames(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  const { floor } = plan;
  for (const w of plan.walls) {
    const alongX = w.from[1] === w.to[1];
    const line = alongX ? w.from[1] : w.from[0];
    const outer = (alongX ? Math.abs(line) : Math.abs(line)) > 3;
    for (const o of w.openings ?? []) {
      const mid = (alongX ? w.from[0] : w.from[1]) + o.at;
      for (const s of [-1, 1]) {
        const inside = !outer || s * line < 0;
        const q = (u: number, y: number, off: number) => {
          const d = line + s * (w.t / 2 + off);
          return alongX ? V(mid + u, floor + y, d) : V(d, floor + y, mid + u);
        };
        const hang = q;
        const p = q(0, 1, 0.3);
        const room = plan.rooms.findIndex(
          (r) => Math.abs(p.x - r.x) < r.hx && Math.abs(p.z - r.z) < r.hz,
        );
        const m = new Maker(rng, Math.max(0, room));
        const face = alongX ? V(0, 0, s) : V(s, 0, 0);
        const a = o.w / 2;
        const k = inside ? WOOD.dark : WOOD.grey;
        // Worn edges show inside, where one stands before them.
        const worn = inside ? 0.14 : 0;
        for (const e of [-1, 1])
          m.board(
            q(e * (a + 0.045), o.sill > 0 ? o.sill - 0.02 : 0, 0.012),
            q(e * (a + 0.045), o.top + 0.01, 0.012),
            0.11,
            0.028,
            k,
            face,
            worn,
          );
        m.board(
          q(-a - 0.15, o.top + 0.06, 0.016),
          q(a + 0.15, o.top + 0.06, 0.016),
          0.12,
          0.036,
          k,
          face,
          worn,
        );
        if (o.sill > 0) {
          m.board(
            q(-a - 0.14, o.sill - 0.005, 0.03),
            q(a + 0.14, o.sill - 0.005, 0.03),
            0.16,
            0.035,
            k,
            undefined,
            worn,
          );
          m.board(
            q(-a - 0.08, o.sill - 0.07, 0.01),
            q(a + 0.08, o.sill - 0.07, 0.01),
            0.09,
            0.022,
            k,
            face,
            0,
          );
          if (s > 0 === inside && outer) {
            // The sash: a frame with a cross in it, its panes gone.
            const back = -w.t / 2;
            for (const e of [-1, 1])
              m.board(
                q(e * (a - 0.03), o.sill, back),
                q(e * (a - 0.03), o.top, back),
                0.05,
                0.045,
                k,
                face,
                0,
              );
            for (const t of [o.sill + 0.03, o.top - 0.03, (o.sill + o.top) / 2])
              m.board(q(-a, t, back), q(a, t, back), 0.045, 0.04, k, face, 0);
            m.board(q(0, o.sill, back), q(0, o.top, back), 0.04, 0.036, k, face, 0);
          }
        }
        if (o.shut && inside)
          for (const [t, lean] of [
            [0.2, 0.1],
            [0.52, -0.06],
            [0.84, 0.08],
          ] as const) {
            const h = o.sill + t * (o.top - o.sill);
            m.board(
              q(-a - 0.17, h - lean, 0.045),
              q(a + 0.17, h + lean, 0.045),
              0.15,
              0.024,
              WOOD.pale,
              face,
            );
          }
        m.as('wood', !inside);
        out.push({ m, kind: 'trim', wall: [alongX ? 'z' : 'x', line] });
        if (!inside && outer && o.sill === 0) {
          // Its door stands open, out to the wood.
          const d = new Maker(rng, alongX ? nearest(plan, mid, line) : nearest(plan, line, mid));
          // Of the front one the upper hinge has gone.
          const torn = plan.doorways[0]!.x === (alongX ? mid : line);
          const [turn, sunk] = torn ? [0.23, 0.075] : [0.42, 0.004];
          // `t` from its hinges along it, `y` up, `off` before its face.
          const q = (t: number, y: number, off: number) =>
            hang(
              -a - 0.07 - t * Math.cos(turn) - y * sunk + off * Math.sin(turn),
              y - t * sunk + (torn ? 0.07 : 0.01),
              0.06 + t * Math.sin(turn) + off * Math.cos(turn),
            );
          const n = 6;
          const wide = o.w - 0.04;
          for (let i = 0; i < n; i++)
            d.board(
              q(((i + 0.5) * wide) / n, 0, 0),
              q(((i + 0.5) * wide) / n, o.top - 0.04, 0),
              wide / n - 0.006,
              0.04,
              c('#6f8378'),
              face,
              0,
            );
          for (const t of [0.28, 1.75])
            d.board(q(0.02, t, 0.03), q(wide - 0.02, t, 0.03), 0.13, 0.026, c('#5f7268'), face, 0);
          // The brace that did not hold it up.
          d.board(
            q(0.06, 1.66, 0.03),
            q(wide - 0.08, 0.36, 0.03),
            0.11,
            0.024,
            c('#5f7268'),
            face,
            0,
          );
          d.as('wood', true);
          d.board(q(-0.05, 0.28, 0.05), q(0.44, 0.28, 0.05), 0.04, 0.008, IRON, face, 0);
          d.board(
            q(torn ? 0.03 : -0.05, 1.75, 0.05),
            q(0.44, 1.75, 0.05),
            0.04,
            0.008,
            IRON,
            face,
            0,
          );
          // What held it on the post hangs from it.
          if (torn) d.board(q(0.04, 1.77, 0.05), q(-0.02, 1.6, 0.09), 0.04, 0.008, IRON, face, 0);
          d.pipe(
            [
              [...q(wide - 0.08, 1.0, 0.03).toArray(), 0.012],
              [...q(wide - 0.08, 1.0, 0.09).toArray(), 0.026],
              [...q(wide - 0.08, 1.0, 0.11).toArray(), 0.001],
            ] as [number, number, number, number][],
            c('#9a7b3c'),
            8,
          );
          d.as('plain', true);
          const body = [0, wide].flatMap((t) =>
            [0, o.top - 0.04].flatMap((y) =>
              [-0.02, 0.045].flatMap((off) => q(t, y, off).toArray()),
            ),
          );
          out.push({ m: d, kind: 'trim', out: true, wall: [alongX ? 'z' : 'x', line], body });
        }
      }
    }
  }
}

interface Part {
  m: Maker;
  /** Too light and thin to throw a shade worth drawing (`restsOn`). */
  light?: boolean;
  kind: Solid['kind'];
  wall?: Solid['wall'];
  half?: 1 | -1;
  rafter?: number;
  hangs?: Solid['hangs'];
  out?: Solid['out'];
  body?: Solid['body'];
}

/** Wood drawn by where it is, in one colour: what the camera's own faces show of it meets it. */
function placed({ b }: Maker, plan: BuildingPlan, k: Color): void {
  const slope = underRoof(plan, 0) - underRoof(plan, 1);
  for (let i = 0; i < b.count; i++) {
    const [x, y, z] = [0, 1, 2].map((q) => b.position[i * 3 + q]!) as [number, number, number];
    const beside = Math.abs(b.normal[i * 3]!) > 0.5;
    b.uv[i * 2] = beside ? y + slope * Math.abs(z) : x;
    b.uv[i * 2 + 1] = z;
    [b.color[i * 3], b.color[i * 3 + 1], b.color[i * 3 + 2]] = [k.r, k.g, k.b];
  }
}

/** A lantern with nobody to light it, its foot at `y`. */
function lantern(m: Maker, x: number, y: number, z: number): void {
  m.turned(
    x,
    y,
    z,
    [
      [0, 0.3],
      [0.03, 0.29],
      [0.05, 0.25],
      [0.085, 0.225],
      [0.05, 0.215],
    ],
    RUST,
    11,
  );
  m.turned(
    x,
    y,
    z,
    [
      [0.045, 0.215],
      [0.06, 0.15],
      [0.055, 0.09],
      [0.04, 0.07],
    ],
    c('#9db3ae'),
    11,
  );
  m.turned(
    x,
    y,
    z,
    [
      [0.05, 0.07],
      [0.085, 0.06],
      [0.09, 0.005],
      [0.08, 0],
      [0, 0],
    ],
    RUST,
    11,
  );
  for (const e of [-1, 1])
    m.pipe(
      [
        [x + e * 0.075, y + 0.05, z, 0.005],
        [x + e * 0.085, y + 0.15, z, 0.005],
        [x + e * 0.05, y + 0.26, z, 0.005],
      ],
      IRON,
      5,
    );
}

/** Rafters under the boards, the ridge they meet at, and a beam across each room for its lamp. */
function timbers(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  const z1 = Math.max(...plan.walls.flatMap((w) => [w.from[1], w.to[1]]));
  const wide = Math.max(...plan.walls.map((w) => w.t)) / 2;
  const roomOf = (x: number, z: number) =>
    Math.max(
      0,
      plan.rooms.findIndex((r) => Math.abs(x - r.x) <= r.hx && Math.abs(z - r.z) <= r.hz),
    );
  const xs = [...new Set(plan.rooms.flatMap((r) => [r.x - r.hx, r.x + r.hx]))].sort(
    (a, b) => a - b,
  );
  for (let i = 1; i < xs.length; i++) {
    const [a, b] = [xs[i - 1]!, xs[i]!];
    const [step, first] = spaced({ x: (a + b) / 2, hx: (b - a) / 2, z: 0, hz: 0 });
    const n = Math.round((b - a) / step);
    for (const s of [-1, 1] as const)
      for (let k = 0; k < n; k++) {
        const x = first + k * step;
        const m = new Maker(rng, roomOf(x, s));
        const at = (z: number) => V(x, underRoof(plan, z) - 0.075, z);
        const hole = plan.roof.holes?.find((h) => h.z * s > 0 && Math.abs(h.x - x) < h.hx + 0.05);
        // Into the wall: its end is cut square to it, and would leave a notch there.
        const ends = [0.03 * s, s * (z1 - wide + 0.08)];
        // Where the roof has fallen in, its rafter has broken.
        const parts = hole
          ? [
              [ends[0]!, hole.z - s * (hole.hz - 0.14)],
              [hole.z + s * (hole.hz - 0.3), ends[1]!],
            ]
          : [ends];
        for (const [p, q] of parts)
          m.board(at(p!), at(q!), RAFTER.w, RAFTER.h, WOOD.mid, V(0, 1, 0), 0);
        // Its grain by place, as on what goes on from it past a wall (`shell`).
        placed(m, plan, WOOD.mid);
        m.as('wood');
        out.push({ m, kind: 'trim', half: s, rafter: x });
      }
    // The ridge: where a wall stands under it each room has its own side of it, and its light on it.
    const sides = [...new Set([-0.1, 0.1].map((z) => roomOf((a + b) / 2, z)))];
    const ridge = sides.map((room, k) => {
      const m = new Maker(rng, room);
      const z = sides.length > 1 ? (k - 0.5) * (RIDGE.w / 2) : 0;
      const y = underRoof(plan, 0) - 0.14;
      m.board(V(a, y, z), V(b, y, z), RIDGE.w / sides.length, RIDGE.h, WOOD.dark);
      m.as('wood');
      return m;
    });
    for (const m of ridge.slice(1)) out.push({ m, kind: 'trim' });
    const m = ridge[0]!;
    if (i === 1) {
      // Over a table, if one stands under the ridge: nobody walks there with the camera behind them.
      const table = plan.furniture.find(
        (f) => f.x > a && f.x < b && Math.abs(f.z) < f.hz && f.h > 0.6 && f.h < 1,
      );
      const [x, y] = [table?.x ?? a + 0.42 * (b - a), underRoof(plan, 0) - 1.28];
      const hung = new Maker(rng, roomOf(x, 0));
      hung.pipe(
        [
          [x, y + 0.3, 0, 0.007],
          [x, y + 1.05, 0, 0.007],
        ],
        c('#8d7a55'),
        5,
      );
      lantern(hung, x, y, 0);
      hung.as('plain');
      out.push({ m: hung, kind: 'trim', light: true, hangs: [x, 0] });
    }
    out.push({ m, kind: 'trim' });
  }
  for (const h of plan.roof.holes ?? []) {
    const s = Math.sign(h.z) as 1 | -1;
    const m = new Maker(rng, roomOf(h.x, h.z));
    // Broken ends of its boards on both sides, some sagging: from its edge inwards, never under what
    // is whole.
    const n = Math.round((2 * h.hz) / 0.24);
    for (const e of [-1, 1])
      for (let i = 0; i < n; i++) {
        const z = h.z - h.hz + ((i + 0.5) * 2 * h.hz) / n;
        const long = Math.min(rng.float(0.04, 0.34), 1.4 * h.hx);
        // Where it goes on into the next one there is no edge.
        const on = (q: typeof h) =>
          Math.abs(h.x + e * (h.hx + 0.02) - q.x) < q.hx && Math.abs(z - q.z) < q.hz;
        if (plan.roof.holes!.some(on)) continue;
        const y = underRoof(plan, z) + 0.03;
        m.broken(
          V(h.x + e * (h.hx + 0.02), y, z),
          V(h.x + e * (h.hx - long), y - long * rng.float(0, 0.3) ** 1.3, z),
          (2 * h.hz) / n - 0.015,
          0.028,
          ROOFING,
        );
      }
    m.as('wood');
    out.push({ m, kind: 'trim', half: s });
  }
}

/** What a building has on it outside: boards at its corners and under its eaves, a lamp, ivy. */
function outside(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  const { floor, roof, walls } = plan;
  const wide = Math.max(...walls.map((w) => w.t)) / 2;
  const x1 = Math.max(...walls.flatMap((w) => [w.from[0], w.to[0]])) + wide;
  const z1 = Math.max(...walls.flatMap((w) => [w.from[1], w.to[1]]));
  const roomOf = (x: number, z: number) =>
    plan.rooms.reduce((best, r, i) => {
      const off = (q: typeof r) => Math.max(Math.abs(x - q.x) - q.hx, Math.abs(z - q.z) - q.hz);
      return off(r) < off(plan.rooms[best]!) ? i : best;
    }, 0);
  const high = underRoof(plan, z1) - 0.01;
  for (const a of [-1, 1])
    for (const d of [-1, 1]) {
      const room = roomOf(a * x1, d * z1);
      const [x, z] = [a * x1, d * (z1 + wide)];
      const along = new Maker(rng, room);
      along.board(
        V(x - a * 0.055, 0.28, z + d * 0.012),
        V(x - a * 0.055, high, z + d * 0.012),
        0.15,
        0.026,
        WOOD.grey,
        V(0, 0, 1),
      );
      along.as('wood', true);
      out.push({ m: along, kind: 'trim', out: true, wall: ['z', d * z1] });
      const across = new Maker(rng, room);
      across.board(
        V(x + a * 0.012, 0.28, z - d * 0.045),
        V(x + a * 0.012, high, z - d * 0.045),
        0.15,
        0.026,
        WOOD.grey,
        V(1, 0, 0),
      );
      across.as('wood', true);
      out.push({ m: across, kind: 'trim', out: true, wall: ['x', a * (x1 - wide)] });
    }
  // Boards along the eaves and up the gables, over the sawn ends of the roof's.
  const [ex, ez] = [x1 - wide + roof.over, z1 + roof.over];
  for (const s of [-1, 1] as const) {
    const m = new Maker(rng, roomOf(0, s * z1));
    const mid = (z: number) => underRoof(plan, z) + roof.t / 2;
    m.board(
      V(-ex, mid(ez) - 0.02, s * (ez + 0.012)),
      V(ex, mid(ez) - 0.02, s * (ez + 0.012)),
      0.2,
      0.028,
      WOOD.grey,
      V(0, 0, 1),
    );
    for (const a of [-1, 1])
      m.board(
        V(a * (ex + 0.012), mid(0), s * 0.01),
        V(a * (ex + 0.012), mid(ez), s * (ez + 0.025)),
        0.2,
        0.028,
        WOOD.grey,
        V(1, 0, 0),
      );
    m.as('wood', true);
    out.push({ m, kind: 'trim', half: s });
  }
  // The stove's pipe goes on above the roof, under a hat.
  for (const { x, z: of, id } of plan.furniture) {
    if (id !== 'stove') continue;
    const z = of - 0.18;
    const m = new Maker(rng, roomOf(x, z));
    const at = underRoof(plan, z) + roof.t;
    const top = at + 0.95;
    m.pipe(
      [
        [x, at - 0.1, z, 0.13],
        [x, at + 0.07, z, 0.12],
        [x, at + 0.09, z, 0.085],
        [x, top, z, 0.085],
        [x, top + 0.01, z, 0.07],
      ],
      RUST,
      14,
    );
    m.turned(
      x,
      top + 0.07,
      z,
      [
        [0, 0.11],
        [0.17, 0],
        [0.16, -0.012],
        [0, 0.07],
      ],
      RUST,
      14,
    );
    for (const a of [0, 2.1, 4.2])
      m.pipe(
        [
          [x + Math.cos(a) * 0.08, top - 0.06, z + Math.sin(a) * 0.08, 0.007],
          [x + Math.cos(a) * 0.1, top + 0.1, z + Math.sin(a) * 0.1, 0.007],
        ],
        IRON,
        4,
      );
    m.as('plain', true);
    out.push({ m, kind: 'trim', half: Math.sign(z) as 1 | -1 });
  }
  // By the door a lamp on an iron arm.
  const door = plan.doorways.find((d) => d.rooms[1] === null)!;
  const line = walls.find((w) => w.from[1] === door.z && w.to[1] === door.z);
  if (line) {
    const s = Math.sign(door.z);
    const face = door.z + s * wide;
    const x = door.x + s * (DOOR.w / 2 + 0.38);
    const m = new Maker(rng, roomOf(x, door.z));
    const t = floor + 2.02;
    m.pipe(
      [
        [x, t - 0.24, face + s * 0.012, 0.011],
        [x, t + 0.04, face + s * 0.012, 0.011],
      ],
      IRON,
      6,
    );
    m.pipe(
      [
        [x, t, face + s * 0.01, 0.01],
        [x, t + 0.02, face + s * 0.13, 0.01],
        [x, t, face + s * 0.25, 0.01],
        [x, t - 0.05, face + s * 0.26, 0.008],
      ],
      IRON,
      6,
    );
    m.pipe(
      [
        [x, t - 0.2, face + s * 0.01, 0.007],
        [x, t - 0.06, face + s * 0.05, 0.007],
        [x, t, face + s * 0.16, 0.007],
      ],
      IRON,
      5,
    );
    lantern(m, x, t - 0.37, face + s * 0.25);
    m.as('plain', true);
    out.push({ m, kind: 'trim', out: true, wall: ['z', door.z] });
  }
  ivy(rng, out, roomOf(-x1, z1), x1, z1, wide, high);
}

/** Ivy up one corner, round both its sides: stems that part, and leaves thickest low and at the edge. */
function ivy(
  rng: Rng,
  out: Part[],
  room: number,
  x1: number,
  z1: number,
  wide: number,
  high: number,
): void {
  for (const side of ['z', 'x'] as const) {
    const m = new Maker(rng, room);
    // `u` from the corner along the wall, `o` off it.
    const P = (u: number, y: number, o: number) =>
      side === 'z' ? V(-x1 + u, y, z1 + wide + o) : V(-x1 - o, y, z1 + wide - u);
    const out1 = side === 'z' ? V(0, 0, 1) : V(-1, 0, 0);
    const right = side === 'z' ? V(1, 0, 0) : V(0, 0, -1);
    const greens = ['#3f5e2b', '#4f7034', '#35512c', '#64803a'].map(c);
    for (let stem = 0; stem < 4; stem++) {
      let u = 0.06 + stem * rng.float(0.1, 0.22);
      let lean = rng.float(-0.1, 0.25);
      const up = high * rng.float(0.45, 0.98) - 0.05;
      const line: [number, number][] = [];
      for (let y = -0.05; y < up; y += 0.16) {
        line.push([u, y]);
        lean += rng.float(-0.16, 0.16);
        u = Math.max(0.03, u + lean * 0.12);
      }
      m.pipe(
        line.map(
          ([a, y], i) =>
            [...P(a, y, 0.012).toArray(), 0.011 * (1 - i / (line.length + 2))] as [
              number,
              number,
              number,
              number,
            ],
        ),
        c('#4b3a2c'),
        4,
      );
      line.forEach(([a, y], i) => {
        const many = Math.round(3.1 * (1 - 0.45 * (i / line.length)));
        for (let k = 0; k < many; k++) {
          const l = rng.float(0.065, 0.125);
          const at = P(
            Math.max(-0.02, a + rng.float(-0.17, 0.17)),
            y + rng.float(-0.1, 0.1),
            rng.float(0.02, 0.07),
          );
          const turn = rng.float(-0.9, 0.9);
          const down = V(0, -Math.cos(turn), 0)
            .addScaledVector(right, Math.sin(turn))
            .addScaledVector(out1, rng.float(0.15, 0.6))
            .normalize();
          const over = new Vector3().crossVectors(out1, down).normalize();
          const n = new Vector3().crossVectors(down, over).normalize();
          const tone = m.tone(greens[rng.int(0, 3)]!, 0.25);
          const ids = (
            [
              [0, 0, 0],
              [0.45, -0.62, 0.1],
              [1.15, 0, -0.08],
              [0.45, 0.62, 0.1],
            ] as const
          ).map(([p, q, o], j) =>
            m.b.vertex(
              at
                .clone()
                .addScaledVector(down, p * l)
                .addScaledVector(over, q * l)
                .addScaledVector(n, o * l),
              n,
              tone.clone().multiplyScalar(j ? 1 : 0.6),
              0,
              0,
            ),
          ) as [number, number, number, number];
          m.b.quad(...ids);
          m.b.quad(ids[3], ids[2], ids[1], ids[0]);
        }
      });
    }
    m.as('plain', true);
    out.push({
      m,
      kind: 'trim',
      out: true,
      light: true,
      wall: side === 'z' ? ['z', z1] : ['x', -x1 + wide],
    });
  }
}

/** Cobwebs where two walls and what is above meet, one to each room. */
function cobwebs(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  plan.rooms.forEach((r, room) => {
    const a = rng.next() < 0.5 ? -1 : 1;
    const d = Math.abs(r.z) < 0.1 ? -1 : Math.sign(r.z);
    const wall = (along: 'x' | 'z') => {
      const line = along === 'x' ? r.z + d * r.hz : r.x + a * r.hx;
      const w = plan.walls.find((q) =>
        along === 'x'
          ? q.from[1] === q.to[1] && Math.abs(q.from[1] - line) < 0.01
          : q.from[0] === q.to[0] && Math.abs(q.from[0] - line) < 0.01,
      );
      return line - (along === 'x' ? d : a) * ((w?.t ?? 0) / 2 + 0.006);
    };
    const [x, z] = [wall('z'), wall('x')];
    const m = new Maker(rng, room);
    const o = V(x, underRoof(plan, z) - 0.03, z);
    // Spokes from the corner out to the two walls and the roof; threads between them, sagging.
    const spokes = [0, 0.2, 0.42, 0.62, 0.82, 1].map((t) => {
      const q = (t * Math.PI) / 2;
      return V(-a * Math.cos(q), -0.55 * Math.sin(2 * q) - 0.12, -d * Math.sin(q))
        .normalize()
        .multiplyScalar(rng.float(0.42, 0.62));
    });
    const thread = (p: Vector3, q: Vector3, w: number) => {
      const side = new Vector3()
        .subVectors(q, p)
        .cross(V(-a, 1, -d))
        .normalize()
        .multiplyScalar(w);
      const n = V(-a, 0.4, -d).normalize();
      const k = c('#8d8f88');
      const ids = [p, q].flatMap((e) =>
        [-1, 1].map((i) => m.b.vertex(e.clone().addScaledVector(side, i), n, k, 0, 0)),
      );
      m.b.quad(ids[0]!, ids[1]!, ids[3]!, ids[2]!);
      m.b.quad(ids[2]!, ids[3]!, ids[1]!, ids[0]!);
    };
    for (const s of spokes) thread(o, o.clone().add(s), 0.0016);
    for (const t of [0.3, 0.52, 0.72, 0.9])
      for (let i = 1; i < spokes.length; i++) {
        const [p, q] = [spokes[i - 1]!, spokes[i]!].map((s) => o.clone().addScaledVector(s, t)) as [
          Vector3,
          Vector3,
        ];
        const mid = p.clone().lerp(q, 0.5).lerp(o, 0.12);
        thread(p, mid, 0.0011);
        thread(mid, q, 0.0011);
      }
    m.as('plain');
    out.push({ m, kind: 'trim', light: true, half: d as 1 | -1 });
  });
}

/** Papers pinned up by a bed: whoever slept there saw them last thing. */
function papers(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  for (const f of plan.furniture) {
    if (f.id !== 'bed') continue;
    const room = plan.rooms.findIndex(
      (r) => Math.abs(f.x - r.x) < r.hx && Math.abs(f.z - r.z) < r.hz,
    );
    const r = plan.rooms[room]!;
    const s = f.x < r.x ? -1 : 1;
    const line = r.x + s * r.hx;
    const t = plan.walls.find((w) =>
      [w.from[0], w.to[0]].every((x) => Math.abs(x - line) < 0.01),
    )!.t;
    const m = new Maker(rng, room);
    const at = (z: number, y: number, off: number) =>
      V(line - s * (t / 2 + off), plan.floor + y, f.z + z);
    for (const [z, y, w, h, lean, k] of [
      [-0.3, 1.5, 0.2, 0.27, 0.05, '#c4b68f'],
      [-0.02, 1.62, 0.15, 0.11, -0.08, '#8fa09a'],
      [0.06, 1.42, 0.16, 0.2, 0.03, '#d0c4a2'],
      [0.3, 1.56, 0.21, 0.16, -0.04, '#b99f74'],
    ] as const) {
      m.board(
        at(z + lean * h, y - h / 2, 0.012),
        at(z - lean * h, y + h / 2, 0.004),
        w,
        0.002,
        c(k),
        V(s, 0, 0),
        0,
      );
      m.board(
        at(z - lean * h, y + h / 2 - 0.015, 0.008),
        at(z - lean * h, y + h / 2 - 0.003, 0.008),
        0.012,
        0.012,
        c('#a8392c'),
        V(s, 0, 0),
        0,
      );
    }
    m.as('plain');
    out.push({ m, kind: 'trim', light: true, wall: ['x', line] });
  }
}

/**
 * On a wall with nothing on it: a faded picture, askew; a gap with boards nailed over it, none
 * straight; and a shelf with what was not worth taking.
 */
function bare(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  const bed = plan.furniture.find((f) => f.id === 'bed');
  if (!bed) return;
  const room = nearest(plan, bed.x, bed.z);
  const r = plan.rooms[room]!;
  // The wall across from its head.
  const s = bed.x < r.x ? 1 : -1;
  const line = r.x + s * r.hx;
  const t = plan.walls.find((w) => [w.from[0], w.to[0]].every((x) => Math.abs(x - line) < 0.01))!.t;
  const m = new Maker(rng, room);
  const at = (z: number, y: number, off: number) =>
    V(line - s * (t / 2 + off), plan.floor + y, r.z + z);
  const face = V(s, 0, 0);
  // A lake under a hill, bleached by many summers.
  const [z0, y0, askew] = [-1.05, 1.56, 0.1];
  const [cos, sin] = [Math.cos(askew), Math.sin(askew)];
  const on = (a: number, b: number, off: number) =>
    at(z0 + a * cos - b * sin, y0 + a * sin + b * cos, off);
  const [w, h] = [0.3, 0.21];
  for (const e of [-1, 1]) {
    m.board(
      on(e * w, -h - 0.025, 0.016),
      on(e * w, h + 0.025, 0.016),
      0.05,
      0.03,
      WOOD.dark,
      face,
      0,
    );
    m.board(on(-w, e * h, 0.014), on(w, e * h, 0.014), 0.05, 0.026, WOOD.dark, face, 0);
  }
  // Two planks of the wall have rotted out, and two others are nailed over the gap, near enough level.
  const [lo, hi, from, to] = [1.24, 1.64, -0.12, 0.72];
  m.board(
    at((from + to) / 2, lo, 0.002),
    at((from + to) / 2, hi, 0.002),
    to - from,
    0.003,
    c('#090807'),
    face,
    0,
  );
  for (const [e, y, long] of [
    [-1, 1.34, 0.13],
    [1, 1.54, 0.2],
    [1, 1.34, 0.07],
  ] as const) {
    const z = e < 0 ? from : to;
    m.broken(at(z + e * 0.01, y, 0.008), at(z - e * long, y, 0.006), 0.2, 0.012, WOOD.dark);
  }
  for (const [y, lean, a, b] of [
    [1.34, 0.02, -0.24, 0.86],
    [1.54, -0.03, -0.3, 0.8],
  ] as const)
    m.board(at(a, y - lean, 0.022), at(b, y + lean, 0.022), 0.13, 0.026, WOOD.mid, face);
  const [a, b, high] = [1.15, 1.95, 1.5];
  m.board(at(a, high, 0.1), at(b, high, 0.1), 0.2, 0.026, WOOD.dark);
  for (const z of [a + 0.12, b - 0.12])
    m.board(
      at(z, high - 0.2, 0.015),
      at(z, high - 0.01, 0.15),
      0.035,
      0.03,
      WOOD.dark,
      undefined,
      0,
    );
  m.as('wood');
  for (const [lo, hi, k] of [
    [-1, -0.35, '#7d8a80'],
    [-0.35, 0.1, '#6f7657'],
    [0.1, 1, '#b8ac8a'],
  ] as const)
    m.board(
      on(-w, h * ((lo + hi) / 2), 0.004),
      on(w, h * ((lo + hi) / 2), 0.004),
      h * (hi - lo),
      0.003,
      c(k),
      face,
      0,
    );
  // The hill's back.
  const ridge = (u: number) => 0.03 + 0.07 * Math.sin(3.4 * u + 0.3) ** 2 + 0.014 * Math.sin(9 * u);
  sheetOf(
    m.b,
    10,
    1,
    (u, v) => {
      const a = -s * (u - 0.5) * 2 * w;
      return on(a, 0.08 * h + (1 - v) * ridge(u), 0.012);
    },
    () => c('#6f7657'),
    (u, v) => [u, v],
  );
  for (const [z, rad, h, k] of [
    [a + 0.16, 0.05, 0.13, '#7f97a0'],
    [a + 0.31, 0.042, 0.17, '#8a5a34'],
    [b - 0.2, 0.06, 0.1, '#6e3f25'],
  ] as const) {
    const o = at(z, high + 0.013, 0.1);
    m.turned(
      o.x,
      o.y,
      o.z,
      [
        [0, h],
        [rad * 0.8, h],
        [rad, h * 0.86],
        [rad, 0],
      ],
      c(k),
      12,
    );
  }
  m.as('plain');
  out.push({ m, kind: 'trim', wall: ['x', line] });
}

/** What lies about: under a hole what fell through it, by a door what was taken off there. */
function leavings(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  const { floor } = plan;
  for (const h of plan.roof.holes?.slice(0, 1) ?? []) {
    const room = plan.rooms.findIndex(
      (r) => Math.abs(h.x - r.x) < r.hx && Math.abs(h.z - r.z) < r.hz,
    );
    const m = new Maker(rng, room);
    for (let i = 0; i < 7; i++) {
      const a = rng.float(0, 6.28);
      const [x, z] = [h.x + rng.float(-0.45, 0.45), h.z + rng.float(-0.45, 0.5)];
      const l = rng.float(0.16, 0.42);
      const y = floor + 0.016 + i * 0.011;
      const ends = [
        V(x - Math.cos(a) * l, y, z - Math.sin(a) * l),
        V(x + Math.cos(a) * l, y + rng.float(0, 0.1), z + Math.sin(a) * l),
      ] as const;
      if (i % 3 === 1) m.broken(...ends, 0.14, 0.024, ROOFING);
      else m.board(...ends, 0.14, 0.024, ROOFING);
    }
    m.as('wood');
    out.push({ m, kind: 'trim' });
    const green = new Maker(rng, room);
    // Leaves that came in by it: this summer's, and brown ones of the last autumn.
    const leaf = ['#4f6b2c', '#64773a', '#6b5733', '#5a4428', '#7a6a3c'].map(c);
    for (let i = 0; i < 30; i++) {
      const r = 0.7 * Math.sqrt(-Math.log(1 - 0.96 * rng.next()));
      const a = rng.float(0, 6.28);
      const at = V(h.x + Math.cos(a) * r, floor + 0.004, h.z + Math.sin(a) * r * 0.9);
      const t = rng.float(0, 6.28);
      const l = rng.float(0.05, 0.085);
      const along = V(Math.cos(t), 0, Math.sin(t));
      const side = V(-Math.sin(t), 0, Math.cos(t));
      const k = green.tone(leaf[rng.int(0, 4)]!, 0.22);
      const [curl, roll] = [rng.float(0.1, 0.5), rng.float(0.15, 0.6)];
      // A stalk, a belly and a point, folded a little along its rib.
      const line: [number, number][] = [
        [-1, 0.02],
        [-0.55, 0.03],
        [-0.35, 0.34],
        [0.05, 0.46],
        [0.5, 0.3],
        [1, 0.01],
      ];
      const rows = line.map(([p, w]) =>
        [-1, 0, 1].map((e) => {
          const q = at
            .clone()
            .addScaledVector(along, p * l)
            .addScaledVector(side, e * w * l)
            .add(V(0, l * (curl * p * p * 0.4 + roll * Math.abs(e) * w), 0));
          const n = V(0, 1, 0)
            .addScaledVector(side, -0.5 * e * roll)
            .addScaledVector(along, -0.5 * p * curl);
          return green.b.vertex(q, n.normalize(), k.clone().multiplyScalar(e ? 1 : 0.72), 0, 0);
        }),
      );
      for (let q = 1; q < rows.length; q++)
        for (const e of [0, 1]) {
          const [o, p] = [rows[q - 1]!, rows[q]!];
          green.b.quad(o[e]!, o[e + 1]!, p[e + 1]!, p[e]!);
        }
    }
    // And what has come up in the light.
    for (let i = 0; i < 40; i++) {
      const a = rng.float(0, 6.28);
      const r = rng.float(0, 0.3);
      const at = V(h.x + 0.1 + Math.cos(a) * r, floor, h.z - 0.1 + Math.sin(a) * r);
      const bend = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(rng.float(0.04, 0.16));
      const high = rng.float(0.12, 0.34);
      const side = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.008);
      const k = green.tone(c('#5f8a35'), 0.25);
      const ids = [0, 0.5, 1].flatMap((t) => {
        const p = at
          .clone()
          .add(V(0, high * (t - 0.25 * t * t), 0))
          .addScaledVector(bend, t * t);
        const w = 1 - t;
        return [p.clone().addScaledVector(side, w), p.clone().addScaledVector(side, -w)].map((q) =>
          green.b.vertex(q, V(0, 1, 0), k.clone().multiplyScalar(0.5 + 0.6 * t), 0, 0),
        );
      });
      green.b.quad(ids[0]!, ids[1]!, ids[3]!, ids[2]!);
      green.b.quad(ids[2]!, ids[3]!, ids[5]!, ids[4]!);
      green.b.quad(ids[1]!, ids[0]!, ids[2]!, ids[3]!);
      green.b.quad(ids[3]!, ids[2]!, ids[4]!, ids[5]!);
    }
    green.as('plain');
    out.push({ m: green, kind: 'trim', light: true });
  }
  const door = plan.doorways.find((d) => d.rooms[1] === null)!;
  const room = plan.rooms.findIndex((r) => r.id === door.rooms[0]);
  const r = plan.rooms[room]!;
  const m = new Maker(rng, room);
  // A rag rug, woven in rings.
  const rings = ['#5e2a26', '#8d7a55', '#35494d', '#6b3b2a', '#8f8262', '#3b4a35', '#54302a'].map(
    c,
  );
  const [rx, rz] = [r.x + 0.55, r.z + 1.35];
  sheetOf(
    m.b,
    24,
    28,
    (u, v) => {
      const a = -u * Math.PI * 2;
      const k = 1 - v;
      return V(
        rx + Math.cos(a) * 0.62 * k,
        floor + 0.014 + 0.005 * Math.cos(v * 28 * Math.PI),
        rz + Math.sin(a) * 0.95 * k,
      );
    },
    (u, v) =>
      rings[Math.floor(Math.round(v * 28) / 2) % 7]!.clone().multiplyScalar(
        0.75 + 0.25 * Math.cos(v * 28 * Math.PI) + 0.12 * Math.cos(u * 251),
      ),
    (u, v) => [u, v],
  );
  m.as('plain');
  out.push({ m, kind: 'trim' });
  // Hooks on the wall, a raincoat on one.
  const h = new Maker(rng, room);
  const wall = r.x - r.hx + Math.max(...plan.walls.map((w) => w.t)) / 2;
  const hz = r.z + 2.55;
  h.board(
    V(wall + 0.014, floor + 1.72, hz - 0.5),
    V(wall + 0.014, floor + 1.72, hz + 0.5),
    0.12,
    0.026,
    WOOD.dark,
    V(1, 0, 0),
  );
  for (const d of [-0.36, -0.12, 0.12, 0.36])
    h.board(
      V(wall + 0.02, floor + 1.72, hz + d),
      V(wall + 0.11, floor + 1.76, hz + d),
      0.022,
      0.022,
      WOOD.pale,
    );
  h.as('wood');
  const yellow = c('#c9951f');
  const zc = hz - 0.12;
  for (const side of [1, -1])
    sheetOf(
      h.b,
      side > 0 ? 30 : 10,
      side > 0 ? 12 : 6,
      (u, v) => {
        const a = (u - 0.5) * Math.PI * 1.1;
        // Narrow at the loop, out to the shoulders, and wider again to the hem.
        const wide = 0.05 + 0.17 * Math.min(1, v * 7) ** 0.7 + 0.1 * v * v;
        const deep = 0.04 + 0.07 * Math.min(1, v * 4) + 0.03 * v * Math.cos(a * 9);
        return V(
          wall + 0.02 + Math.cos(a) * deep * (side > 0 ? 1 : 0.8),
          floor + 1.7 - v * 1.05 + 0.02 * Math.cos(a * 4) * v,
          zc - side * Math.sin(a) * wide,
        );
      },
      (u, v) =>
        yellow
          .clone()
          .multiplyScalar(
            (0.74 + 0.26 * Math.cos((u - 0.5) * Math.PI * 1.1 * 9)) *
              (1 - 0.35 * v) *
              (Math.abs(u - 0.5) < 0.02 ? 0.55 : 1) *
              (side > 0 ? 1 : 0.4),
          ),
      (u, v) => [u, v],
    );
  // Sleeves that hang, a hood fallen back, and buttons.
  for (const e of [-1, 1])
    h.pipe(
      [
        [wall + 0.05, floor + 1.6, zc + e * 0.17, 0.03],
        [wall + 0.07, floor + 1.55, zc + e * 0.225, 0.06],
        [wall + 0.08, floor + 1.25, zc + e * 0.27, 0.058],
        [wall + 0.1, floor + 0.98, zc + e * 0.265, 0.064],
        [wall + 0.1, floor + 0.979, zc + e * 0.265, 0.02],
      ],
      yellow.clone().multiplyScalar(0.8),
      12,
    );
  h.pipe(
    [
      [wall + 0.04, floor + 1.77, zc, 0.02],
      [wall + 0.07, floor + 1.73, zc, 0.085],
      [wall + 0.1, floor + 1.64, zc, 0.11],
      [wall + 0.11, floor + 1.55, zc, 0.07],
      [wall + 0.1, floor + 1.5, zc, 0.01],
    ],
    yellow.clone().multiplyScalar(0.9),
    14,
  );
  for (let i = 0; i < 4; i++)
    h.turned(
      wall + 0.14,
      floor + 1.4 - i * 0.17,
      zc + 0.03,
      [
        [0, 0.012],
        [0.012, 0.01],
        [0.012, 0],
        [0, 0],
      ],
      c('#3a2c1a'),
      8,
    );
  h.as('plain');
  out.push({ m: h, kind: 'trim', wall: ['x', r.x - r.hx] });
}

/** The room a wall's or roof's face looks into, or the nearest: each face belongs to one. */
function dressed(plan: BuildingPlan, solid: Solid, g: BufferGeometry): void {
  const [p, n, uv, card] = ['position', 'normal', 'uv', 'aCard'].map((k) => g.getAttribute(k)!);
  const color = g.getAttribute('color')!;
  const own = standIn(solid.kind, 0).color;
  if (solid.kind === 'wall' || solid.kind === 'inner') {
    // Its pieces meet side by side and not corner to corner: a hair of overlap closes the joints.
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const thin = max.x - min.x < max.z - min.z ? 0 : 2;
    // Those round an opening are a hair thicker, for the light's sake: here that would be a step.
    const thick = max.getComponent(thin) - min.getComponent(thin);
    const wall = Math.max(...plan.walls.map((w) => w.t).filter((t) => t < thick + 1e-6));
    const centre = (max.getComponent(thin) + min.getComponent(thin)) / 2;
    for (let i = 0; i < p!.count; i++)
      p!.setComponent(i, thin, centre + ((p!.getComponent(i, thin) - centre) * wall) / thick);
    for (let i = 0; i < p!.count; i++)
      for (const k of [0, 1, 2] as const)
        if (k !== thin) {
          const q = p!.getComponent(i, k);
          const mid = (min.getComponent(k) + max.getComponent(k)) / 2;
          p!.setComponent(i, k, q + Math.sign(q - mid) * 0.003);
        } else if (Math.abs(n!.getComponent(i, k)) < 0.5) {
          // And its ends keep back from its face: they stood through as a dotted line.
          const q = p!.getComponent(i, k);
          p!.setComponent(
            i,
            k,
            q - Math.sign(q - (min.getComponent(k) + max.getComponent(k)) / 2) * 0.003,
          );
        }
    // An end is there only beside an opening and at the house's corners. Anywhere else the next
    // piece goes on from it, and seen edge on it came through the boards as a hairline.
    const along = thin ? 0 : 2;
    const line = centre;
    const outer = Math.max(
      ...plan.walls.flatMap((w) => [w.from, w.to]).map((e) => Math.abs(e[along ? 1 : 0])),
    );
    const beside = plan.walls
      .filter((w) => [w.from, w.to].every((e) => Math.abs(e[thin ? 1 : 0] - line) < 0.01))
      .flatMap((w) => (w.openings ?? []).map((o) => ({ ...o, mid: w.from[along ? 1 : 0] + o.at })));
    for (let i = 0; i < p!.count; i++) {
      if (Math.abs(n!.getComponent(i, along)) < 0.5) continue;
      const q = p!.getComponent(i, along);
      if (Math.abs(q) > outer + 0.05) continue;
      const o = beside.find((b) => Math.abs(Math.abs(q - b.mid) - b.w / 2) < 0.01);
      const [lo, hi] = o ? [plan.floor + o.sill, plan.floor + o.top] : [0, 0];
      p!.setY(i, Math.min(hi, Math.max(lo, p!.getY(i))));
    }
  }
  if (solid.kind === 'roof') {
    // The same. And a piece's ends are there only where a hole or the open air shows them: seen edge
    // on, one between two pieces came through the boards as a dotted line.
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const outer = Math.max(...plan.walls.flatMap((w) => [w.from[0], w.to[0]]));
    for (let i = 0; i < p!.count; i++) {
      const [x, z] = [p!.getX(i), p!.getZ(i)];
      const end = Math.abs(n!.getX(i)) > 0.5;
      if (!end || Math.abs(x) > outer) {
        p!.setX(i, x + Math.sign(x - (min.x + max.x) / 2) * 0.003);
        continue;
      }
      const hole = plan.roof.holes?.find(
        (h) => h.z * (min.z + max.z) > 0 && Math.abs(Math.abs(x - h.x) - h.hx) < 1e-4,
      );
      const to = hole ? Math.min(hole.z + hole.hz, Math.max(hole.z - hole.hz, z)) : 0;
      // Moved along the roof. With no hole there, all of it to one line: nothing.
      p!.setXYZ(i, x, p!.getY(i) + underRoof(plan, to) - underRoof(plan, z), to);
    }
  }
  for (let i = 0; i < p!.count; i += 3) {
    const [x, z] = [0, 2].map(
      (k) =>
        [0, 1, 2].reduce((s, v) => s + p!.getComponent(i + v, k), 0) / 3 +
        n!.getComponent(i, k) * 0.3,
    ) as [number, number];
    const at = plan.rooms.reduce((best, r, k) => {
      const out = (q: Solid | typeof r) =>
        Math.max(
          Math.abs(x - (q as typeof r).x) - (q as typeof r).hx,
          Math.abs(z - (q as typeof r).z) - (q as typeof r).hz,
        );
      return out(r) < out(plan.rooms[best]!) ? k : best;
    }, 0);
    const inside = uv!.getX(i) < -100;
    const made = solid.kind === 'inner' ? MADE.panel : MADE.boards;
    for (let v = i; v < i + 3; v++) {
      card!.setXY(v, made + ROOM * at, 0);
      const k = inside || solid.kind === 'floor' ? own : WOOD.grey;
      color.setXYZ(v, k.r, k.g, k.b);
    }
  }
}

/** What a stand-in face of the camera's is made of, for `Face.kind` in room `at`. */
export const standIn = (kind: Solid['kind'], at: number): { made: number; color: Color } => ({
  made: (kind === 'inner' ? MADE.panel : kind === 'trim' ? MADE.wood : MADE.boards) + ROOM * at,
  color:
    { floor: c('#7c5f45'), inner: c('#6d9a8c'), roof: ROOFING, trim: WOOD.mid }[kind as 'floor'] ??
    c('#84705a'),
});

/** All that is drawn of a building: its solids in order, and after them what has no body. */
export function furnish(
  plan: BuildingPlan,
  all: readonly Solid[],
): { solids: Solid[]; parts: BufferGeometry[]; rests: Rests } {
  const grey = greyBuilding(all, inRooms(plan));
  // Each thing by itself: one more or less of them leaves the others as they are.
  const rng = (of: string) => createRng(`look-trial/cabin/${of}`);
  const solids = [...all];
  const parts = all.map((s, i) => {
    const make = s.id && MAKES[s.id];
    const yard = plan.yard?.find((f) => f.id === s.id);
    const box = yard ?? [...plan.furniture, ...plan.curtains].find((f) => f.id === s.id);
    if (!make || !box) {
      dressed(plan, s, grey[i]!);
      const g = grey[i]!;
      g.setIndex([...Array(g.getAttribute('position').count).keys()]);
      return g;
    }
    const room = nearest(plan, box.x, box.z);
    const r = plan.rooms[room]!;
    const m = new Maker(rng(s.id!), room);
    make(m, {
      ...box,
      y: yard ? 0 : plan.floor,
      h: box.h,
      fx: box.x < r.x ? 1 : -1,
      fz: box.z < r.z !== !!yard ? 1 : -1,
    });
    return finish(m);
  });
  const extra: Part[] = [];
  frames(plan, rng('frames'), extra);
  timbers(plan, rng('timbers'), extra);
  leavings(plan, rng('leavings'), extra);
  outside(plan, rng('outside'), extra);
  cobwebs(plan, rng('cobwebs'), extra);
  papers(plan, rng('papers'), extra);
  bare(plan, rng('bare'), extra);
  const task = new Maker(
    rng('fuses'),
    plan.rooms.findIndex((r) => r.id === plan.fuses.room),
  );
  extra.push({ kind: 'trim', wall: fuses(plan, task)!, m: task });
  const stands: BufferGeometry[] = parts.filter(
    (_, i) =>
      ['furniture', 'curtain'].includes(all[i]!.kind) &&
      !plan.yard?.some((f) => f.id === all[i]!.id),
  );
  for (const { m, light, ...of } of extra) {
    const g = finish(m);
    parts.push(g);
    // What lies or stands on the floor, but not what is fixed to the house.
    if (!light && !of.wall && !of.half) stands.push(g);
    solids.push({ ...of, points: m.b.position });
  }
  return { solids, parts, rests: restsOn(plan, stands) };
}
function finish(m: Maker): BufferGeometry {
  const g = m.b.geometry();
  const n = m.b.count;
  const hold = g.getAttribute('aWind').clone();
  hold.array.fill(1);
  g.setAttribute('aHold', hold);
  return n ? g : g;
}
