/**
 * The players' shoes and trouser hems, in the bind pose (issue #262).
 *
 * The source shoes were one rounded lump with no sole, and on the feminine body the trousers ended
 * four centimetres above them. Both bodies get a hiking boot built here from a last (the outline of
 * the foot seen from above): a rubber sole with a stepped heel, a leather upper that rises over the
 * toes to the collar, a toe cap, a heel counter, a tongue and laces. The trousers are lengthened by
 * a cuff that covers the collar.
 *
 * The rig's foot bone turns about a point at the height of the sole, so a stiff shoe would swing
 * out from under the trousers. The upper bends instead (`footShare`): the sole follows the foot and
 * the collar mostly the leg. The hem uses the same function, so the two stay together in any pose.
 */
import type { Document, Material, Node, Primitive } from '@gltf-transform/core';
import { type Garment, garment } from './garment-fit';
import type { Vec3 } from './player-bodies';

/** One body's shoe (metres). The left foot; the right one is its mirror image. */
export interface ShoeShape {
  /** Ground, heel and toe tip. */
  ground: number;
  heel: number;
  toe: number;
  /** The foot's centre line at the heel and at the ball, from the body's middle. */
  heelX: number;
  ballX: number;
  /** Half the width at the ball. */
  half: number;
}

export const SHOE_SHAPES: Readonly<Record<'player-male' | 'player-female', ShoeShape>> = {
  'player-male': { ground: -0.002, heel: 0.0, toe: 0.286, heelX: 0.106, ballX: 0.115, half: 0.047 },
  'player-female': {
    ground: -0.009,
    heel: -0.012,
    toe: 0.262,
    heelX: 0.086,
    ballX: 0.09,
    half: 0.043,
  },
};

/** Tunables shared by both shoes (metres, above the ground unless said otherwise). */
export const SHOE = {
  /** Sole thickness at the heel and at the ball, and how far the toe tip lifts. */
  heelSole: 0.032,
  ballSole: 0.025,
  toeSpring: 0.013,
  /** How far the sole is cut away under the arch, in front of the heel block. */
  arch: 0.015,
  /** How far the sole stands out past the outline of the foot, and the upper stays inside it. */
  ledge: 0.004,
  welt: 0.003,
  /** The opening: its height at the back, the sides and the front. */
  collarBack: 0.117,
  collarSide: 0.11,
  collarFront: 0.14,
  /** The opening's back and front, from the heel, and half its width. */
  openBack: 0.018,
  openFront: 0.112,
  openHalf: 0.031,
  /** The trousers' hem at the back and the front. */
  hemBack: 0.08,
  hemFront: 0.104,
  /** Clearance between the hem and the shoe. */
  hemGap: 0.015,
  /** The cuff's last ring above the hem, clear of the collar's top. */
  cuff: 0.05,
  /** How far the tongue lies above the upper, and the laces above the tongue. */
  tongue: 0.0015,
  cord: 0.0015,
  laces: 3,
} as const;

/** The outline of the sole: [along the foot 0..1, across in half widths, outwards positive]. */
const LAST: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.03, 0.56],
  [0.17, 0.78],
  [0.26, 0.74],
  [0.55, 0.94],
  [0.72, 1.02],
  [0.84, 0.86],
  [0.93, 0.57],
  [0.983, 0.25],
  [1, -0.06],
  [0.983, -0.36],
  [0.93, -0.66],
  [0.84, -0.89],
  [0.7, -0.98],
  [0.48, -0.78],
  [0.26, -0.72],
  [0.17, -0.78],
  [0.03, -0.56],
];
const N = LAST.length;
/** The points of `LAST` where the sole is cut away under the arch. */
const ARCH = [3, N - 3];
/** The upper from the sole (0, 0) to the collar (1, 1): [share of the way in, share of the way up]. */
const PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.035, 0.22],
  [0.19, 0.48],
  [0.55, 0.78],
  [1, 1],
];
/**
 * The rubber toe cap and heel counter, as the faces of the upper they replace: for each of its two
 * lowest bands, from which column to which. A half face at each end slants the seam, so the cap
 * curves over the foot and the counter tapers.
 */
const PATCHES: Readonly<Record<'toe' | 'heel', readonly (readonly [number, number])[]>> = {
  toe: [
    [5, 13],
    [6, 12],
  ],
  heel: [
    [-2, 2],
    [-1, 1],
  ],
};
/** Where the leg's bend ends (above it, the trousers follow the leg alone), and the sole's. */
const BEND = { sole: 0.036, collar: 0.095, top: 0.16 } as const;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * How much of a point follows the foot, the rest following the lower leg. `y` is above the ground
 * and `z` from the heel. Only the collar bends: the top of the foot in front of it stays with the
 * sole, or a shin leaning over the toes pushed it down into the shoe.
 */
export function footShare(y: number, z: number): number {
  const collar = mix(mix(0.7, 0.5, smooth(z / 0.07)), 1, smooth((z - 0.095) / 0.05));
  if (y <= BEND.collar) return mix(1, collar, smooth((y - BEND.sole) / (BEND.collar - BEND.sole)));
  return collar * (1 - smooth((y - BEND.collar) / (BEND.top - BEND.collar)));
}

/** Triangles with shared, smoothed vertices. */
class Surface {
  readonly points: Vec3[] = [];
  readonly indices: number[] = [];

  add(p: Vec3): number {
    return this.points.push(p) - 1;
  }

  /** A band between two rings of vertices, facing outwards when they run anticlockwise. */
  band(low: readonly number[], high: readonly number[], closed: boolean) {
    const n = low.length;
    for (let k = 0; k < (closed ? n : n - 1); k++) {
      const j = (k + 1) % n;
      this.indices.push(low[k]!, high[j]!, low[j]!, low[k]!, high[k]!, high[j]!);
    }
  }
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Area-weighted normals, one per vertex. */
function normalsOf(points: readonly Vec3[], indices: readonly number[]): Vec3[] {
  const sum = points.map(() => [0, 0, 0] as [number, number, number]);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
    const n = cross(sub(points[b]!, points[a]!), sub(points[c]!, points[a]!));
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) sum[i]![k]! += n[k]!;
  }
  return sum.map(unit);
}

/** The parts of one left shoe, each smooth in itself with a crease between parts. */
export function buildShoe(shape: ShoeShape): {
  upper: Surface[];
  trim: Surface[];
  laces: Surface[];
} {
  const length = shape.toe - shape.heel;
  const at = (k: number, grow: number, y: number): Vec3 => {
    const [s, u] = LAST[k]!;
    // Outwards from the foot's long axis, which is near enough to the outline's own normal.
    const out = unit([u, 0, s < 0.2 ? (s - 0.2) * 5 : s > 0.75 ? (s - 0.75) * 5 : 0]);
    return [
      mix(shape.heelX, shape.ballX, clamp(s / 0.7)) + u * shape.half + out[0] * grow,
      y,
      shape.heel + s * length + out[2] * grow,
    ];
  };
  const spring = (s: number) => SHOE.toeSpring * smooth((s - 0.75) / 0.25);
  const soleTop = (s: number) =>
    mix(SHOE.heelSole, SHOE.ballSole, smooth(s / 0.6)) + spring(s) * 1.2 + shape.ground;
  const ring = (f: (k: number) => Vec3): Vec3[] => LAST.map((_, k) => f(k));

  const foot = ring((k) =>
    at(k, 0, shape.ground + spring(LAST[k]![0]) + (ARCH.includes(k) ? SHOE.arch : 0)),
  );
  const edge = ring((k) => at(k, SHOE.ledge, soleTop(LAST[k]![0])));
  const collarAt = (k: number): Vec3 => {
    const a = (k / N) * Math.PI * 2;
    const front = (1 - Math.cos(a)) / 2;
    const mid = (SHOE.openBack + SHOE.openFront) / 2;
    const reach = (SHOE.openFront - SHOE.openBack) / 2;
    const y =
      front < 0.5
        ? mix(SHOE.collarBack, SHOE.collarSide, smooth(front * 2))
        : mix(SHOE.collarSide, SHOE.collarFront, smooth(front * 2 - 1));
    return [
      mix(shape.heelX, shape.ballX, 0.25) + Math.sin(a) * SHOE.openHalf,
      shape.ground + y,
      shape.heel + mid - Math.cos(a) * reach,
    ];
  };
  const rings = PROFILE.map(([inward, up]) =>
    ring((k) => {
      const base = at(k, -SHOE.welt, soleTop(LAST[k]![0]) - 0.001);
      const c = collarAt(k);
      return [mix(base[0], c[0], inward), mix(base[1], c[1], up), mix(base[2], c[2], inward)];
    }),
  );

  // The leather, and the rubber patches that take some of its faces.
  const whole = new Surface();
  const ids = rings.map((r) => r.map((p) => whole.add(p)));
  const patches = { toe: [] as number[], heel: [] as number[] };
  const leather: number[] = [];
  for (let r = 0; r + 1 < ids.length; r++) {
    for (let k = 0; k < N; k++) {
      const j = (k + 1) % N;
      const [lk, lj, hk, hj] = [ids[r]![k]!, ids[r]![j]!, ids[r + 1]![k]!, ids[r + 1]![j]!];
      let lower = leather;
      let higher = leather;
      let falling = false;
      for (const name of ['toe', 'heel'] as const) {
        const span = PATCHES[name][r];
        if (!span) continue;
        const from = (k - span[0] + 1 + N) % N;
        const quads = span[1] - span[0];
        if (from > quads + 1) continue;
        lower = patches[name];
        if (from > 0 && from <= quads) higher = patches[name];
        falling = from === quads + 1;
      }
      // Each face is cut along the seam's slant: up towards the patch's middle.
      lower.push(...(falling ? [lk, hk, lj] : [lk, hj, lj]));
      higher.push(...(falling ? [hk, hj, lj] : [lk, hk, hj]));
    }
  }
  whole.indices.push(...leather, ...patches.toe, ...patches.heel);
  const part = (faces: readonly number[]): Surface => {
    const out = new Surface();
    const to = new Map<number, number>();
    for (const i of faces) {
      if (!to.has(i)) to.set(i, out.add(whole.points[i]!));
      out.indices.push(to.get(i)!);
    }
    return out;
  };

  // The sole's edge and the narrow step in to the leather, smooth as one: on its own the step
  // faced the sky and drew a pale line round the boot.
  const side = new Surface();
  const rim = edge.map((p) => side.add(p));
  side.band(
    foot.map((p) => side.add(p)),
    rim,
    true,
  );
  side.band(
    rim,
    rings[0]!.map((p) => side.add(p)),
    true,
  );
  // The tread: a strip across the outline, which a fan from one point would crease.
  const tread = new Surface();
  const t = foot.map((p) => tread.add(p));
  for (let i = 0, j = N - 1; j - i > 1;) {
    const [a, b] = [t[i]!, t[j]!];
    if (i <= N - 1 - j) tread.indices.push(a, t[++i]!, b);
    else tread.indices.push(a, t[--j]!, b);
  }

  const { tongue, cords } = laces(shape, whole);
  return {
    upper: [part(leather)],
    trim: [side, tread, tongue, part(patches.toe), part(patches.heel)],
    laces: cords,
  };
}

/** The tongue, and cords lying flat across it, following the curve of the upper. */
function laces(shape: ShoeShape, upper: Surface): { tongue: Surface; cords: Surface[] } {
  const heightAt = (x: number, z: number): number => {
    let best = -Infinity;
    for (let t = 0; t < upper.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => upper.points[upper.indices[t + k]!]!) as [
        Vec3,
        Vec3,
        Vec3,
      ];
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d;
      const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      best = Math.max(best, a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]));
    }
    if (best === -Infinity) throw new Error('A lace misses the shoe');
    return best;
  };
  const middle = (z: number) =>
    mix(shape.heelX, shape.ballX, clamp((z - shape.heel) / (shape.toe - shape.heel) / 0.7));
  const first = shape.heel + SHOE.openFront + 0.027;
  // A raised strip from under the hem to past the last cord.
  const tongue = new Surface();
  const strips = [-0.02, 0.016, 0.052].map((dz) =>
    [0.012, 0, -0.012].map((dx) => {
      const [x, z] = [middle(first + dz) + dx, first + dz];
      return tongue.add([x, heightAt(x, z) + (dx ? -0.0005 : SHOE.tongue), z]);
    }),
  );
  tongue.band(strips[1]!, strips[0]!, false);
  tongue.band(strips[2]!, strips[1]!, false);
  const lift = (dx: number) => Math.max(0, SHOE.tongue * (1 - Math.abs(dx) / 0.012));
  const cords = Array.from({ length: SHOE.laces }, (_, i) => {
    const cord = new Surface();
    const z = first + i * 0.017;
    const x = middle(z);
    const half = 0.015 + i * 0.0015;
    // Alternate cords slant, as crossed laces do.
    const slant = (i % 2 ? -1 : 1) * 0.002;
    const rows = [0.006, 0, -0.006].map((dz, r) =>
      [1, 0.5, 0, -0.5, -1].map((s) => {
        const [px, pz] = [x + s * half, z + dz * (1 - 0.4 * s * s) + s * slant];
        return cord.add([
          px,
          heightAt(px, pz) + (r === 1 ? lift(px - x) + SHOE.cord * (1 - s ** 4) : -0.0005),
          pz,
        ]);
      }),
    );
    // Rows run from the toe to the heel, columns outwards to inwards: both bands face up.
    cord.band(rows[0]!, rows[1]!, false);
    cord.band(rows[1]!, rows[2]!, false);
    return cord;
  });
  return { tongue, cords };
}

/** Vertex data in the bind pose, ready to be written to a primitive. */
interface Skinned {
  points: Vec3[];
  normals: Vec3[];
  foot: number[];
  sides: ('L' | 'R')[];
  indices: number[];
}

/** Both feet from the left one's parts. */
function pair(parts: readonly Surface[], shape: ShoeShape): Skinned {
  const out: Skinned = { points: [], normals: [], foot: [], sides: [], indices: [] };
  for (const side of ['L', 'R'] as const) {
    const m = side === 'L' ? 1 : -1;
    for (const part of parts) {
      const base = out.points.length;
      const normals = normalsOf(part.points, part.indices);
      part.points.forEach((p, i) => {
        const n = normals[i]!;
        out.points.push([p[0] * m, p[1], p[2]]);
        out.normals.push([n[0] * m, n[1], n[2]]);
        out.foot.push(footShare(p[1] - shape.ground, p[2] - shape.heel));
        out.sides.push(side);
      });
      for (let t = 0; t < part.indices.length; t += 3) {
        const [a, b, c] = part.indices.slice(t, t + 3) as [number, number, number];
        out.indices.push(...(m > 0 ? [a, b, c] : [a, c, b]).map((i) => i + base));
      }
    }
  }
  return out;
}

/** Write skinned vertices to a primitive that uses `g`'s skin and mesh space. */
function write(doc: Document, prim: Primitive, g: Garment, v: Skinned): void {
  const buffer = doc.getRoot().listBuffers()[0]!;
  const accessor = (
    type: 'VEC3' | 'VEC4' | 'SCALAR',
    array: Float32Array | Uint16Array | Uint32Array,
  ) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const zero = g.toMesh([0, 0, 0]);
  const joint = (name: string) => {
    const i = g.joints.indexOf(name);
    if (i < 0) throw new Error(`The skin has no joint ${name}`);
    return i;
  };
  const normal = (n: Vec3) => unit(sub(g.toMesh(n), zero));
  prim
    .setAttribute(
      'POSITION',
      accessor('VEC3', new Float32Array(v.points.flatMap((p) => g.toMesh(p)))),
    )
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(v.normals.flatMap(normal))))
    .setAttribute(
      'JOINTS_0',
      accessor(
        'VEC4',
        new Uint16Array(v.sides.flatMap((s) => [joint(`Foot.${s}`), joint(`LowerLeg.${s}`), 0, 0])),
      ),
    )
    .setAttribute(
      'WEIGHTS_0',
      accessor('VEC4', new Float32Array(v.foot.flatMap((f) => [f, 1 - f, 0, 0]))),
    )
    .setIndices(accessor('SCALAR', new Uint32Array(v.indices)));
}

function feetNode(doc: Document): Node {
  const node = doc
    .getRoot()
    .listNodes()
    .find((n) => n.getMesh() && n.getSkin() && n.getName().endsWith('_Feet'));
  if (!node) throw new Error('No feet mesh');
  return node;
}

/**
 * Linear base colours. The leather is darker than every skin tone, or from behind the boots read as
 * bare feet; the rubber is darker still. The laces are tinted in the game.
 */
const COLORS = {
  Shoes: [0.05, 0.022, 0.011, 1],
  ShoeTrim: [0.014, 0.012, 0.011, 1],
  ShoeLaces: [0.55, 0.36, 0.1, 1],
} as const;

function material(doc: Document, name: keyof typeof COLORS): Material {
  const own = doc
    .getRoot()
    .listMaterials()
    .find((m) => m.getName() === name);
  return (own ?? doc.createMaterial(name))
    .setBaseColorFactor([...COLORS[name]])
    .setMetallicFactor(0)
    .setRoughnessFactor(0.9);
}

/** Replace the body's feet (shoes, soles and bare ankles) with modelled shoes. Returns triangles. */
export function fitShoes(
  doc: Document,
  shape: ShoeShape,
  invert: (m: number[]) => number[],
): number {
  const old = garment(doc, 'Shoes', invert);
  const mesh = feetNode(doc).getMesh()!;
  const { upper, trim, laces } = buildShoe(shape);
  let count = 0;
  const made = [
    [upper, material(doc, 'Shoes')],
    [trim, material(doc, 'ShoeTrim')],
    [laces, material(doc, 'ShoeLaces')],
  ] as const;
  for (const prim of mesh.listPrimitives()) prim.dispose();
  for (const [parts, m] of made) {
    const prim = doc.createPrimitive().setMaterial(m);
    const v = pair(parts, shape);
    write(doc, prim, old, v);
    mesh.addPrimitive(prim);
    count += v.indices.length / 3;
  }
  return count;
}

const keyOf = (p: Vec3) => p.map((c) => Math.round(c * 2e4)).join();
/** The trousers are rebuilt from the first ring of vertices above this height (metres). */
const LEG_END = 0.17;

/** Lengthen the trousers over the shoes' collars, with a turned-in hem. Returns triangles added. */
export function lengthenTrousers(
  doc: Document,
  shape: ShoeShape,
  invert: (m: number[]) => number[],
): number {
  const g = garment(doc, 'Bottom', invert);
  const before = g.indices.length;
  // Open the legs: drop the ends of the source's trousers, which are closed and unevenly cut.
  const kept: number[] = [];
  for (let t = 0; t < g.indices.length; t += 3) {
    const ids = g.indices.slice(t, t + 3);
    if (ids.every((i) => g.points[i]![1] > LEG_END)) kept.push(...ids);
  }
  const loops = openLoops(g.points, kept);
  if (loops.length !== 2)
    throw new Error(`Expected two trouser legs, found ${loops.length} openings`);

  const old = g.points.length;
  const points = [...g.points];
  const indices = [...kept];
  const cuffs: { from: number; to: number; side: 'L' | 'R'; loop: number[] }[] = [];
  for (const loop of loops) {
    const m = loop.reduce((s, i) => s + points[i]![0], 0) > 0 ? 1 : -1;
    const cx = mix(shape.heelX, shape.ballX, 0.25);
    const [back, front] = [shape.heel + 0.005, shape.heel + SHOE.openFront + 0.012];
    const cz = (back + front) / 2;
    const from = points.length;
    // Evenly round the leg, turned to fit the source's ring: its own points are not in order of
    // angle, and columns that crossed folded the cloth over itself.
    const step = (Math.PI * 2) / loop.length;
    const way = windingOf(loop, points, cz, cx, m);
    let [cos, sin] = [0, 0];
    loop.forEach((i, k) => {
      const p = points[i]!;
      const off = Math.atan2(p[2] - cz, p[0] * m - cx) - k * step * way;
      cos += Math.cos(off);
      sin += Math.sin(off);
    });
    const start = Math.atan2(sin, cos);
    const hem = loop.map((_, k): Vec3 => {
      const a = start + k * step * way;
      const z = cz + Math.sin(a) * ((front - back) / 2 + SHOE.hemGap / 2);
      const y = mix(SHOE.hemBack, SHOE.hemFront, clamp((z - back) / (front - back)) ** 2);
      return [(cx + Math.cos(a) * (SHOE.openHalf + SHOE.hemGap)) * m, shape.ground + y, z];
    });
    const lerp = (along: (p: Vec3, hem: Vec3) => number, inset: number, rise: number) =>
      loop.map((i, k): number => {
        const [p, h] = [points[i]!, hem[k]!];
        // The leg's own width carries down, then draws in to the hem.
        const t = along(p, h);
        const w = smooth(t / 0.8);
        const shrink = (v: number, c: number) => c + (v - c) * (1 - inset);
        const q: Vec3 = [
          shrink(mix(p[0], h[0], w), cx * m),
          mix(p[1], h[1], t) + rise,
          shrink(mix(p[2], h[2], w), cz),
        ];
        return points.push(q) - 1;
      });
    const top = loop.map((i) => points.push([...points[i]!] as Vec3) - 1);
    const rings = [
      top,
      lerp(() => 0.5, 0, 0),
      // The width of the hem, straight up past the collar, so the heel stays inside it.
      lerp((p, h) => 1 - SHOE.cuff / (p[1] - h[1]), 0, 0),
      lerp(() => 1, 0, 0),
      lerp(() => 1, 0.12, 0.022),
    ];
    // The boundary runs along the kept faces' edges, so the new band runs the other way.
    for (let r = 0; r + 1 < rings.length; r++) {
      const [a, b] = [rings[r]!, rings[r + 1]!];
      for (let k = 0; k < loop.length; k++) {
        const j = (k + 1) % loop.length;
        indices.push(a[j]!, a[k]!, b[k]!, a[j]!, b[k]!, b[j]!);
      }
    }
    cuffs.push({ from, to: points.length, side: m > 0 ? 'L' : 'R', loop });
  }

  // Normals: smooth over the join, so shared positions share a normal there.
  const weldId = new Map<string, number>();
  const id = points.map((p) => {
    const k = keyOf(p);
    if (!weldId.has(k)) weldId.set(k, weldId.size);
    return weldId.get(k)!;
  });
  const welded: Vec3[] = [];
  points.forEach((p, i) => (welded[id[i]!] = p));
  const normals = normalsOf(
    welded,
    indices.map((i) => id[i]!),
  );

  const { prim } = g;
  const read = (name: string) => {
    const a = prim.getAttribute(name)!;
    return Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [] as number[]));
  };
  const [pos, nor, jnt, wgt] = ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'].map(read) as [
    number[][],
    number[][],
    number[][],
    number[][],
  ];
  const zero = g.toMesh([0, 0, 0]);
  const meshNormal = (n: Vec3) => unit(sub(g.toMesh(n), zero));
  const joined = new Set(cuffs.flatMap(({ from, to }) => id.slice(from, to)));
  for (let i = 0; i < old; i++) if (joined.has(id[i]!)) nor[i] = meshNormal(normals[id[i]!]!);
  for (const { from, to, side, loop } of cuffs) {
    const [foot, leg] = [`Foot.${side}`, `LowerLeg.${side}`].map((n) => g.joints.indexOf(n));
    if (foot! < 0 || leg! < 0) throw new Error('The trousers have no lower leg joints');
    for (let i = from; i < to; i++) {
      const p = points[i]!;
      const f = footShare(p[1] - shape.ground, p[2] - shape.heel);
      pos.push(g.toMesh(p));
      nor.push(meshNormal(normals[id[i]!]!));
      // The first ring is the source's own edge again: it bends with the knee as it did.
      const source = loop[i - from];
      jnt.push(source === undefined ? [foot!, leg!, 0, 0] : jnt[source]!);
      wgt.push(source === undefined ? [f, 1 - f, 0, 0] : wgt[source]!);
    }
  }
  const set = (name: string, rows: number[][]) => {
    const a = prim.getAttribute(name)!;
    const Kind = a.getArray()!.constructor as new (v: number[]) => Float32Array;
    a.setArray(new Kind(rows.flat()));
  };
  set('POSITION', pos);
  set('NORMAL', nor);
  set('JOINTS_0', jnt);
  set('WEIGHTS_0', wgt);
  prim.getIndices()!.setArray(new Uint32Array(indices));
  return (indices.length - before) / 3;
}

/** The boundary loops of a mesh whose vertices are welded by position, each in face order. */
function openLoops(points: readonly Vec3[], indices: readonly number[]): number[][] {
  const edges = new Map<string, [number, number]>();
  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [indices[t + k]!, indices[t + ((k + 1) % 3)]!];
      const [ka, kb] = [keyOf(points[a]!), keyOf(points[b]!)];
      if (ka === kb) continue;
      if (!edges.delete(`${kb}|${ka}`)) edges.set(`${ka}|${kb}`, [a, b]);
    }
  }
  const next = new Map([...edges.values()].map(([a, b]) => [keyOf(points[a]!), [a, b] as const]));
  const loops: number[][] = [];
  while (next.size) {
    const start = next.keys().next().value!;
    const loop: number[] = [];
    for (let key = start; next.has(key);) {
      const [a, b] = next.get(key)!;
      next.delete(key);
      loop.push(a);
      key = keyOf(points[b]!);
    }
    loops.push(loop);
  }
  return loops;
}

/** Which way a ring runs round the leg at (cx, cz), seen from above on the left side: 1 or -1. */
function windingOf(
  loop: readonly number[],
  points: readonly Vec3[],
  cz: number,
  cx: number,
  m: number,
): 1 | -1 {
  let area = 0;
  loop.forEach((i, k) => {
    const [p, q] = [points[i]!, points[loop[(k + 1) % loop.length]!]!];
    area += (p[0] * m - cx) * (q[2] - cz) - (q[0] * m - cx) * (p[2] - cz);
  });
  return area > 0 ? 1 : -1;
}
