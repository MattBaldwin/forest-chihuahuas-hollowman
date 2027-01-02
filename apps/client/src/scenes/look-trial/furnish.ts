import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, CatmullRomCurve3, Color, Vector3 } from 'three';
import { Builder, plank, sheetOf, tube } from './builder';
import {
  type BuildingPlan,
  greyBuilding,
  inRooms,
  RAFTER,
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

/** A rope laid along these points, bent and not broken at them. */
function rope(m: Maker, at: [number, number, number][], radius: number, k: Color): void {
  const line = new CatmullRomCurve3(
    at.map((p) => V(...p)),
    false,
    'centripetal',
  );
  const n = Math.ceil(line.getLength() / 0.018) + 2;
  const ends = Array.from({ length: n + 1 }, (_, i): [number, number, number, number] => {
    const p = line.getPoint(i / n);
    // Twisted of strands: a little thicker and thinner along it.
    return [p.x, p.y, p.z, radius * (1 + 0.1 * Math.sin(i * 2.1))];
  });
  ends[0]![3] = ends[n]![3] = 0.001;
  m.pipe(ends, k, 7);
}

type At = { x: number; y: number; z: number; hx: number; hz: number; h: number };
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
      20,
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
    for (const t of [h0, h1]) m.board(q(-l, t, 0.006), q(l, t, 0.006), 0.03, 0.02, black, n);
    for (const u of [-l, l]) m.board(q(u, h0, 0.006), q(u, h1, 0.006), 0.03, 0.02, black, n);
    m.board(q(-l + 0.09, y + 0.515, 0.002), q(l - 0.09, y + 0.515, 0.002), 0.24, 0.016, black, n);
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
    24,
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
  const rings = ['#9a7146', '#c9a06a', '#b58a55', '#d0aa74', '#bb9059', '#8d6a45'].map(c);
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
        : circle(r, 12).map(([p, q]): [number, number] => {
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
            0.05,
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
          12,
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
      96,
      14,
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
    const ring: [number, number, number, number][] = Array.from({ length: 11 }, (_, k) => {
      const a = (k / 10) * Math.PI * 2;
      return [px, rod - 0.022 + Math.cos(a) * 0.042, z + Math.sin(a) * 0.036, 0.0045];
    });
    m.pipe(ring, c('#5a5148'), 5);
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
const MAKES: Record<string, Make | undefined> = { table, stove, shelf, chest, curtain };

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
        const p = q(0, 1, 0.3);
        const room = plan.rooms.findIndex(
          (r) => Math.abs(p.x - r.x) < r.hx && Math.abs(p.z - r.z) < r.hz,
        );
        const m = new Maker(rng, Math.max(0, room));
        const face = alongX ? V(0, 0, s) : V(s, 0, 0);
        const a = o.w / 2;
        const k = inside ? WOOD.dark : WOOD.grey;
        for (const e of [-1, 1])
          m.board(
            q(e * (a + 0.045), o.sill > 0 ? o.sill - 0.02 : 0, 0.012),
            q(e * (a + 0.045), o.top + 0.01, 0.012),
            0.11,
            0.028,
            k,
            face,
          );
        m.board(
          q(-a - 0.15, o.top + 0.06, 0.016),
          q(a + 0.15, o.top + 0.06, 0.016),
          0.12,
          0.036,
          k,
          face,
        );
        if (o.sill > 0) {
          m.board(
            q(-a - 0.14, o.sill - 0.005, 0.03),
            q(a + 0.14, o.sill - 0.005, 0.03),
            0.16,
            0.035,
            k,
          );
          m.board(
            q(-a - 0.08, o.sill - 0.07, 0.01),
            q(a + 0.08, o.sill - 0.07, 0.01),
            0.09,
            0.022,
            k,
            face,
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
              );
            for (const t of [o.sill + 0.03, o.top - 0.03, (o.sill + o.top) / 2])
              m.board(q(-a, t, back), q(a, t, back), 0.045, 0.04, k, face);
            m.board(q(0, o.sill, back), q(0, o.top, back), 0.04, 0.036, k, face);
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
        if (inside && outer && o.sill === 0) {
          // Its door stands open against the wall.
          const d = new Maker(rng, Math.max(0, room));
          const n = 6;
          for (let i = 0; i < n; i++)
            d.board(
              q(-a - 0.1 - ((i + 0.5) * o.w) / n, 0.02, 0.07),
              q(-a - 0.1 - ((i + 0.5) * o.w) / n, o.top - 0.03, 0.07),
              o.w / n - 0.005,
              0.04,
              c('#6f8378'),
              face,
            );
          for (const t of [0.3, 1.05, 1.8])
            d.board(
              q(-a - 0.12, t, 0.102),
              q(-a - o.w - 0.06, t, 0.102),
              0.12,
              0.026,
              c('#5f7268'),
              face,
            );
          d.as('wood');
          for (const t of [0.3, 1.8])
            d.board(q(-a - 0.02, t, 0.12), q(-a - 0.5, t, 0.12), 0.04, 0.008, IRON, face);
          d.pipe(
            [
              [...q(-a - o.w, 1.02, 0.11).toArray(), 0.012],
              [...q(-a - o.w, 1.02, 0.17).toArray(), 0.026],
              [...q(-a - o.w, 1.02, 0.19).toArray(), 0.001],
            ] as [number, number, number, number][],
            c('#9a7b3c'),
            10,
          );
          d.as('plain');
          out.push({ m: d, kind: 'trim', wall: [alongX ? 'z' : 'x', line] });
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
    const m = new Maker(rng, roomOf((a + b) / 2, 0.1));
    m.board(
      V(a, underRoof(plan, 0) - 0.14, 0),
      V(b, underRoof(plan, 0) - 0.14, 0),
      0.14,
      0.24,
      WOOD.dark,
    );
    m.as('wood');
    if (i === 1) {
      // Over a table, if one stands under the ridge: nobody walks there with the camera behind them.
      const table = plan.furniture.find(
        (f) => f.x > a && f.x < b && Math.abs(f.z) < f.hz && f.h > 0.6 && f.h < 1,
      );
      const [x, y] = [table?.x ?? a + 0.42 * (b - a), underRoof(plan, 0) - 1.28];
      m.pipe(
        [
          [x, y + 0.3, 0, 0.007],
          [x, y + 1.05, 0, 0.007],
        ],
        c('#8d7a55'),
        5,
      );
      m.turned(
        x,
        y,
        0,
        [
          [0, 0.3],
          [0.03, 0.29],
          [0.05, 0.25],
          [0.085, 0.225],
          [0.05, 0.215],
        ],
        RUST,
        14,
      );
      m.turned(
        x,
        y,
        0,
        [
          [0.045, 0.215],
          [0.06, 0.15],
          [0.055, 0.09],
          [0.04, 0.07],
        ],
        c('#9db3ae'),
        14,
      );
      m.turned(
        x,
        y,
        0,
        [
          [0.05, 0.07],
          [0.085, 0.06],
          [0.09, 0.005],
          [0.08, 0],
          [0, 0],
        ],
        RUST,
        14,
      );
      for (const e of [-1, 1])
        m.pipe(
          [
            [x + e * 0.075, y + 0.05, 0, 0.005],
            [x + e * 0.085, y + 0.15, 0, 0.005],
            [x + e * 0.05, y + 0.26, 0, 0.005],
          ],
          IRON,
          5,
        );
      m.as('plain');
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
        const long = rng.float(0.04, 0.34);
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

/** What lies about: under a hole what fell through it, by a door what was taken off there. */
function leavings(plan: BuildingPlan, rng: Rng, out: Part[]): void {
  const { floor } = plan;
  for (const h of plan.roof.holes ?? []) {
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
    for (let i = 0; i < 64; i++) {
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
    for (let i = 0; i < 46; i++) {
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
    40,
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
      32,
      16,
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
  const rng = createRng('look-trial/cabin');
  const solids = [...all];
  const parts = all.map((s, i) => {
    const make = s.id && MAKES[s.id];
    const box = [...plan.furniture, ...plan.curtains].find((f) => f.id === s.id);
    if (!make || !box) {
      dressed(plan, s, grey[i]!);
      const g = grey[i]!;
      g.setIndex([...Array(g.getAttribute('position').count).keys()]);
      return g;
    }
    const room = plan.rooms.findIndex(
      (r) => Math.abs(box.x - r.x) < r.hx && Math.abs(box.z - r.z) < r.hz,
    );
    const m = new Maker(rng, room);
    make(m, { ...box, y: plan.floor, h: box.h });
    return finish(m);
  });
  const extra: Part[] = [];
  frames(plan, rng, extra);
  timbers(plan, rng, extra);
  leavings(plan, rng, extra);
  const stands: BufferGeometry[] = parts.filter((_, i) =>
    ['furniture', 'curtain'].includes(all[i]!.kind),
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
