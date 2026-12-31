import { Color } from 'three';
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/** Collects vertices for one mesh of the trial: position, normal, colour, uv and wind weight. */
export class Builder {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly uv: number[] = [];
  readonly wind: number[] = [];
  /** A leaf card's corner, metres from its middle; for wood that sways, (0, `TubeStop.bough`). */
  readonly card: number[] = [];
  readonly index: number[] = [];

  /** `plain`: the same shape in few triangles, for far away and for shadows (`sticks.ts`). */
  readonly plain: boolean;

  constructor(plain = false) {
    this.plain = plain;
  }

  get count(): number {
    return this.position.length / 3;
  }

  vertex(p: Vector3, n: Vector3, c: Color, u: number, v: number, wind = 0): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.color.push(c.r, c.g, c.b);
    this.uv.push(u, v);
    this.wind.push(wind);
    this.card.push(0, 0);
    return this.count - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }

  /** Smooth normals from the faces, for shapes that have no formula for theirs. */
  smoothNormals(from = 0): void {
    const { index, position, normal } = this;
    // Rounded as the mesh will hold them, or the same shape would get slightly other normals.
    const p = Float32Array.from({ length: position.length - from * 3 }, (_, i) =>
      Number(position[from * 3 + i]),
    );
    const sum = new Float32Array(p.length);
    // Only what was added since `from`: a shape is made of many parts, and each one asks for this.
    let first = index.length;
    while (first > 0 && Math.max(index[first - 1]!, index[first - 2]!, index[first - 3]!) >= from)
      first -= 3;
    for (let i = first; i < index.length; i += 3) {
      const a = (index[i]! - from) * 3;
      const b = (index[i + 1]! - from) * 3;
      const c = (index[i + 2]! - from) * 3;
      const [ax, ay, az] = [p[c]! - p[b]!, p[c + 1]! - p[b + 1]!, p[c + 2]! - p[b + 2]!];
      const [bx, by, bz] = [p[a]! - p[b]!, p[a + 1]! - p[b + 1]!, p[a + 2]! - p[b + 2]!];
      const x = ay * bz - az * by;
      const y = az * bx - ax * bz;
      const z = ax * by - ay * bx;
      for (let k = 0; k < 3; k++) {
        const o = k === 0 ? a : k === 1 ? b : c;
        sum[o]! += x;
        sum[o + 1]! += y;
        sum[o + 2]! += z;
      }
    }
    for (let i = 0; i < sum.length; i += 3) {
      const [x, y, z] = [sum[i]!, sum[i + 1]!, sum[i + 2]!];
      const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      normal[from * 3 + i] = Math.fround(x * k);
      normal[from * 3 + i + 1] = Math.fround(y * k);
      normal[from * 3 + i + 2] = Math.fround(z * k);
    }
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    const f = (a: number[], size: number) => new BufferAttribute(Float32Array.from(a), size);
    g.setAttribute('position', f(this.position, 3));
    g.setAttribute('normal', f(this.normal, 3));
    g.setAttribute('color', f(this.color, 3));
    g.setAttribute('uv', f(this.uv, 2));
    g.setAttribute('aWind', f(this.wind, 1));
    g.setAttribute('aCard', f(this.card, 2));
    g.setIndex(this.index);
    return g;
  }
}

const X = new Vector3();
const Y = new Vector3();
const Z = new Vector3();

/** Two unit vectors square to `dir`. */
export function frame(dir: Vector3, x = X, y = Y): [Vector3, Vector3] {
  Z.set(0, 1, 0);
  if (Math.abs(dir.y) > 0.95) Z.set(1, 0, 0);
  x.crossVectors(Z, dir).normalize();
  y.crossVectors(dir, x).normalize();
  return [x, y];
}

/** Steps in which a bough is written down: heights and lengths (m), ways it may point, and slopes. */
export const BOUGH_STEPS = { high: 0.25, long: 0.6, ways: 32, slope: 0.35, down: -0.45 } as const;

/** The uv of a leaf lying on the ground: solid, but known to the shader (`LYING`). */
export const FALLEN = { u: 0.2494, v: 0.75 } as const;
/**
 * Marks a tall flower in `aCard.y`, its height in `aCard.x`: it folds down between the camera and the
 * player, however far from the lens (`ltAside`).
 */
export const STALK = -20;
/**
 * One whole number for a bough that leaves the trunk at height `y` and ends at `tip` (in the tree's
 * own space). All that is part of it carries the same, so near the camera it goes as one (`ltHeld`).
 * A `stout` one, bare and overhead, hides nobody: it goes only where the lens would be inside it.
 */
export function boughOf(y: number, tip: Vector3, stout = false): number {
  const { high, long, ways, slope, down } = BOUGH_STEPS;
  const to = (v: number, most: number) => Math.min(most, Math.max(0, Math.round(v)));
  const len = Math.hypot(tip.x, tip.z) || 1e-3;
  const way = Math.round((Math.atan2(tip.z, tip.x) / (2 * Math.PI) + 1) * ways) % ways;
  const rise = to(((tip.y - y) / len - down) / slope, 3);
  return (
    1 + to(y / high, 63) + 64 * (way + 32 * (to(len / long - 1, 7) + 8 * (rise + (stout ? 4 : 0))))
  );
}

export interface TubeStop {
  at: Vector3;
  radius: number;
  color: Color;
  wind?: number;
  /** The bough this is part of (`boughOf`): it goes with all it carries. */
  bough?: number;
}

/**
 * A limb: rings along `stops`, each ring's radius shaped by `lobes(angle, k)` (roots at a foot,
 * ridges in the bark). `v` runs in metres, `u` once or more round.
 */
export function tube(
  b: Builder,
  stops: readonly TubeStop[],
  sides: number,
  lobes: (angle: number, k: number) => number = () => 1,
  uRepeat = 1,
): void {
  const first = b.count;
  const dir = new Vector3();
  const x = new Vector3();
  const y = new Vector3();
  const ref = new Vector3();
  const p = new Vector3();
  const n = new Vector3();
  let v = 0;
  stops.forEach((s, k) => {
    const prev = stops[Math.max(0, k - 1)]!.at;
    const next = stops[Math.min(stops.length - 1, k + 1)]!.at;
    dir.subVectors(next, prev).normalize();
    if (k === 0) ref.copy(frame(dir)[0]);
    // Carried along the limb, so the bark never twists.
    x.copy(ref).addScaledVector(dir, -ref.dot(dir)).normalize();
    ref.copy(x);
    y.crossVectors(dir, x);
    if (k > 0) v += s.at.distanceTo(prev);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      n.copy(x).multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a));
      p.copy(s.at).addScaledVector(n, s.radius * lobes(a, k));
      const id = b.vertex(p, n, s.color, (i / sides) * uRepeat, v, s.wind ?? 0);
      b.card[id * 2 + 1] = s.bough ?? 0;
    }
  });
  const w = sides + 1;
  for (let k = 0; k < stops.length - 1; k++)
    for (let i = 0; i < sides; i++) {
      const o = first + k * w + i;
      b.quad(o, o + 1, o + w + 1, o + w);
    }
  // Normals follow the shaped surface; the seam's two columns are made one.
  b.smoothNormals(first);
  for (let k = 0; k < stops.length; k++) {
    const i = (first + k * w) * 3;
    const j = i + sides * 3;
    n.set(
      b.normal[i]! + b.normal[j]!,
      b.normal[i + 1]! + b.normal[j + 1]!,
      b.normal[i + 2]! + b.normal[j + 2]!,
    ).normalize();
    for (const q of [i, j]) [b.normal[q], b.normal[q + 1], b.normal[q + 2]] = [n.x, n.y, n.z];
  }
}

/**
 * A sawn or hewn length from `a` to `z`: `w` by `h`, chamfered, each face with its own normal. Its
 * grain is drawn across `w`, so a board's broad face is `w` (turn it with `up`). `along` is where
 * on the grain it was cut from (m), so that boards side by side are not all the same one.
 */
export function plank(
  b: Builder,
  a: Vector3,
  z: Vector3,
  w: number,
  h: number,
  color: Color,
  up = new Vector3(0, 1, 0),
  taper = 1,
  bevel = 0.18,
  along = 0,
): void {
  const dir = new Vector3().subVectors(z, a).normalize();
  const side = new Vector3().crossVectors(up, dir);
  if (side.lengthSq() < 1e-4) side.crossVectors(new Vector3(1, 0, 0), dir);
  side.normalize();
  const top = new Vector3().crossVectors(dir, side).normalize();
  const c = Math.min(w, h) * bevel;
  const ring: [number, number][] = [
    [w / 2 - c, h / 2],
    [-w / 2 + c, h / 2],
    [-w / 2, h / 2 - c],
    [-w / 2, -h / 2 + c],
    [-w / 2 + c, -h / 2],
    [w / 2 - c, -h / 2],
    [w / 2, -h / 2 + c],
    [w / 2, h / 2 - c],
  ];
  const at = (o: Vector3, [x, y]: [number, number], k: number) =>
    o
      .clone()
      .addScaledVector(side, x * k)
      .addScaledVector(top, y * k);
  const len = a.distanceTo(z);
  const shade = color.clone();
  for (let i = 0; i < 8; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % 8]!;
    const n = new Vector3()
      .addScaledVector(side, q[1] - p[1])
      .addScaledVector(top, p[0] - q[0])
      .normalize()
      .negate();
    // Edges catch a little more light: worn corners, drawn on.
    shade.copy(color).multiplyScalar(i % 2 ? 1.28 : 1);
    const v = [
      b.vertex(at(a, p, 1), n, shade, p[0], along),
      b.vertex(at(a, q, 1), n, shade, q[0], along),
      b.vertex(at(z, q, taper), n, shade, q[0], along + len),
      b.vertex(at(z, p, taper), n, shade, p[0], along + len),
    ] as const;
    b.quad(v[0], v[3], v[2], v[1]);
  }
  for (const [o, k, n] of [
    [a, 1, dir.clone().negate()],
    [z, taper, dir],
  ] as const) {
    const ids = ring.map((r) =>
      b.vertex(at(o, r, k), n, shade.copy(color).multiplyScalar(1.15), r[0], r[1]),
    );
    for (let i = 1; i < 7; i++)
      if (n === dir) b.index.push(ids[0]!, ids[i]!, ids[i + 1]!);
      else b.index.push(ids[0]!, ids[i + 1]!, ids[i]!);
  }
}

/** A grid of `cols` by `rows`: `at(u, v)` places it. Its front is where u to the right and v away show. */
export function sheetOf(
  b: Builder,
  cols: number,
  rows: number,
  at: (u: number, v: number) => Vector3,
  color: (u: number, v: number) => Color,
  uv: (u: number, v: number) => readonly [number, number],
): void {
  const from = b.count;
  const n = new Vector3(0, 1, 0);
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const [u, v] = [i / cols, j / rows];
      b.vertex(at(u, v), n, color(u, v), ...uv(u, v));
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const o = from + j * (cols + 1) + i;
      b.quad(o, o + 1, o + cols + 2, o + cols + 1);
    }
  b.smoothNormals(from);
}

/**
 * Earth heaped round the foot of a post, so that it stands in the ground and not on it: low,
 * lopsided, going over into `ground`, with a few small stones in it.
 */
export function mound(
  b: Builder,
  at: Vector3,
  radius: number,
  color: Color,
  ground = color,
  stones = 0,
  SIDES = 11,
): void {
  const from = b.count;
  const n = new Vector3(0, 1, 0);
  const rings = [
    [0.2, 0.3],
    [0.5, 0.21],
    [0.8, 0.07],
    [1.15, -0.2],
  ] as const;
  const seed = at.x * 9 + at.z * 5;
  for (const [r, y] of rings)
    for (let i = 0; i <= SIDES; i++) {
      const a = ((i % SIDES) / SIDES) * Math.PI * 2;
      const lump = 1 + 0.16 * Math.sin(a * 2 + seed) + 0.05 * Math.sin(a * 3 + 2 + seed);
      const p = new Vector3(Math.cos(a) * r * lump, y * lump, Math.sin(a) * r * lump);
      const k = color
        .clone()
        .lerp(ground, Math.max(0, r - 0.35) * 1.4)
        .multiplyScalar((0.6 + 0.4 * Math.min(1, r)) * (1 + 0.12 * Math.sin(a * 4 + r * 9)));
      b.vertex(p.multiplyScalar(radius).add(at), n, k, 0.5, 0.5);
    }
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < SIDES; i++) {
      const o = from + k * (SIDES + 1) + i;
      b.quad(o, o + 1, o + SIDES + 2, o + SIDES + 1);
    }
  b.smoothNormals(from);
  for (let i = 0; i < stones; i++) {
    const a = seed + i * 2.4;
    const out = radius * (0.65 + 0.13 * (i % 4));
    const size = radius * (0.12 + 0.05 * (i % 3));
    const foot = new Vector3(Math.cos(a) * out, 0, Math.sin(a) * out).add(at);
    tube(
      b,
      [
        [-0.5, 0.9],
        [0.4, 0.95],
        [0.9, 0.5],
        [1, 0.05],
      ].map(([y, r]) => ({
        at: foot.clone().add(new Vector3(0, y! * size, 0)),
        radius: r! * size,
        color: STONE,
      })),
      6,
      (t) => 1 + 0.2 * Math.sin(t * 2 + i),
    );
  }
}
const STONE = new Color('#8a8379');
