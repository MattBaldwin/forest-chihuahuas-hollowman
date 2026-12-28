import type { ResourceNodeDef } from '@fch/content';
import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { MeshBuilder, shade } from '../flora/mesh-builder';
import { CARD } from '../flora/textures';

type Node = Pick<ResourceNodeDef, 'id' | 'form' | 'color' | 'colorAlt' | 'colorAccent'>;

/** Which material pair a node form is drawn with. */
export type NodeSurface = 'WOOD' | 'STONE' | 'METAL';

export function nodeSurface(form: ResourceNodeDef['form']): NodeSurface {
  switch (form) {
    case 'STONE_PILE':
    case 'BONE_PILE':
      return 'STONE';
    case 'SCRAP_HEAP':
      return 'METAL';
    default:
      return 'WOOD';
  }
}

/** Late-autumn leaf litter (oak, maple and beech browns), drifted against every node. */
const LITTER = ['#8c4f24', '#a8692c', '#6e4a2c', '#b98a3e', '#7a3a20', '#9a7a4a'].map(
  (h) => new Color(h),
);

// ---------------------------------------------------------------------------------------------
// Smooth noise in model space, for bark plates, moss, lichen, rust and paint (seeded; no
// Math.random, so every build of a model is the same).

export function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 1440662683) ^
    Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function valueNoise(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fx = s(x - xi);
  const fy = s(y - yi);
  const fz = s(z - zi);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, seed);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), fx), lerp(c(0, 1, 0), c(1, 1, 0), fx), fy),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), fx), lerp(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

/** Two octaves of value noise at `freq` cycles per model unit, in 0..1. */
export function fbm(p: Vector3, freq: number, seed: number): number {
  return (
    valueNoise(p.x * freq, p.y * freq, p.z * freq, seed) * 0.65 +
    valueNoise(p.x * freq * 2.3 + 7.1, p.y * freq * 2.3, p.z * freq * 2.3, seed + 1) * 0.35
  );
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------------------------
// Building blocks.

export type Paint = (p: Vector3, n: Vector3, t: number) => Color;

interface TubeOptions {
  sides: number;
  /** Colour of each vertex from its position, outward normal and distance along (0..1). */
  paint: Paint;
  /** Radius multiplier per vertex (bark plates, dents); 1 when absent. */
  bump?: (p: Vector3, t: number) => number;
  /** Close the far end with a point (twig tips); otherwise leave it open for a custom end. */
  tip?: boolean;
  /** Bark repeats per metre-ish of circumference (texel density). */
  density?: number;
}

export interface Ring {
  centre: Vector3;
  fwd: Vector3;
  side: Vector3;
  up: Vector3;
  radius: number;
  ids: number[];
}

/**
 * A tube along a polyline with per-vertex colour, so moss can sit on top of a log and rust run
 * along a pipe. Frames are parallel-transported, so a bent limb doesn't twist. Returns the rings,
 * for sawn or snapped ends.
 */
export function tube(
  b: MeshBuilder,
  path: readonly Vector3[],
  radii: readonly number[],
  o: TubeOptions,
) {
  const n = path.length;
  const rings: Ring[] = [];
  const meanR = radii.reduce((a, r) => a + r, 0) / radii.length;
  const uRepeat = Math.max(1, Math.round(2 * Math.PI * meanR * (o.density ?? 12)));
  const vRate = Math.min(40, uRepeat / Math.max(1e-4, 2 * Math.PI * meanR));
  let along = 0;
  let side = new Vector3();
  const fwd = new Vector3();
  const total = path.reduce((a, p, i) => (i === 0 ? 0 : a + p.distanceTo(path[i - 1]!)), 0);
  const p = new Vector3();
  const nrm = new Vector3();
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)]!;
    const c = path[Math.min(n - 1, i + 1)]!;
    fwd.subVectors(c, a).normalize();
    if (i === 0) {
      side.crossVectors(fwd, Math.abs(fwd.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0));
      side.normalize();
    } else {
      side = side.clone().addScaledVector(fwd, -side.dot(fwd)).normalize();
    }
    const up = new Vector3().crossVectors(side, fwd).normalize();
    if (i > 0) along += path[i]!.distanceTo(path[i - 1]!);
    const t = total > 0 ? along / total : 0;
    const ids: number[] = [];
    for (let s = 0; s <= o.sides; s++) {
      const th = (s / o.sides) * Math.PI * 2;
      nrm.copy(side).multiplyScalar(Math.cos(th)).addScaledVector(up, Math.sin(th));
      p.copy(path[i]!).addScaledVector(nrm, radii[i]!);
      const k =
        s === o.sides
          ? (o.bump?.(path[i]!.clone().addScaledVector(nrm, radii[i]!), t) ?? 1)
          : (o.bump?.(p, t) ?? 1);
      p.copy(path[i]!).addScaledVector(nrm, radii[i]! * k);
      // The seam vertex repeats the first one's colour and radius, so no line shows.
      const first = s === o.sides ? ids[0]! : -1;
      const col = first >= 0 ? b.colorOf(first) : o.paint(p, nrm, t);
      if (first >= 0) p.copy(b.positionOf(first));
      ids.push(b.vertex(p, col, (s / o.sides) * uRepeat, along * vRate));
    }
    rings.push({
      centre: path[i]!.clone(),
      fwd: fwd.clone(),
      side: side.clone(),
      up,
      radius: radii[i]!,
      ids,
    });
  }
  for (let i = 0; i + 1 < n; i++) {
    const r0 = rings[i]!.ids;
    const r1 = rings[i + 1]!.ids;
    // Wound so faces point outwards (counter-clockwise seen from outside).
    for (let s = 0; s < o.sides; s++) b.quad(r0[s]!, r1[s]!, r1[s + 1]!, r0[s + 1]!);
  }
  if (o.tip) {
    const last = rings[n - 1]!;
    const tipAt = last.centre.clone().addScaledVector(last.fwd, last.radius * 1.5);
    const tipId = b.vertex(
      tipAt,
      o.paint(tipAt, last.fwd, 1),
      uRepeat / 2,
      (along + last.radius) * vRate,
    );
    for (let s = 0; s < o.sides; s++) b.tri(last.ids[s]!, tipId, last.ids[s + 1]!);
  }
  return rings;
}

/**
 * A sawn end: growth rings (light earlywood, darker latewood) round an off-centre pith, with
 * the bark's edge as a dark rim. Faces along the ring's `fwd` (or against it with `flip`).
 */
export function endGrain(b: MeshBuilder, ring: Ring, wood: Color, rng: Rng, flip: boolean): void {
  const sides = ring.ids.length - 1;
  const dir = flip ? -1 : 1;
  const pith = ring.centre
    .clone()
    .addScaledVector(ring.side, ring.radius * rng.float(-0.12, 0.12))
    .addScaledVector(ring.up, ring.radius * rng.float(-0.12, 0.12))
    .addScaledVector(ring.fwd, dir * ring.radius * 0.01);
  // Fewer rings on a thin branch: they would be sub-pixel anyway.
  const bands = ring.radius < 0.05 ? [1, 0.8, 0.45] : [1, 0.9, 0.74, 0.58, 0.42, 0.26, 0.12];
  const rows: number[][] = [];
  const p = new Vector3();
  for (const [k, f] of bands.entries()) {
    const ids: number[] = [];
    // Outer band: the bark's inner edge; then alternating rings, darker towards the heart.
    const col =
      k === 0
        ? shade(wood, -4.5)
        : k === 1
          ? shade(wood, -1.6)
          : shade(wood, (k % 2 === 0 ? 0.6 : -0.9) - k * 0.25);
    for (let s = 0; s < sides; s++) {
      const rim = b.positionOf(ring.ids[s]!);
      const wobble = k === 0 ? 1 : 1 + (valueNoise(s * 0.7, k * 1.3, 0, 77) - 0.5) * 0.08;
      p.copy(pith).lerp(rim, f * wobble);
      p.addScaledVector(ring.fwd, dir * ring.radius * 0.01);
      const th = (s / sides) * Math.PI * 2;
      ids.push(b.vertex(p, col, 0.25 + Math.cos(th) * 0.04 * f, 0.25 + Math.sin(th) * 0.04 * f));
    }
    rows.push(ids);
  }
  const centre = b.vertex(pith, shade(wood, -2.5), 0.25, 0.25);
  const face = (a: number, c: number, d: number) => (flip ? b.tri(a, c, d) : b.tri(a, d, c));
  for (let k = 0; k + 1 < rows.length; k++) {
    const o = rows[k]!;
    const i = rows[k + 1]!;
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      face(o[s]!, o[s1]!, i[s1]!);
      face(o[s]!, i[s1]!, i[s]!);
    }
  }
  const inner = rows[rows.length - 1]!;
  for (let s = 0; s < sides; s++) face(inner[s]!, inner[(s + 1) % sides]!, centre);
}

/** A snapped end: splintered teeth of pale heartwood round a ragged hollow. */
export function snapped(b: MeshBuilder, ring: Ring, wood: Color, rng: Rng): void {
  const sides = ring.ids.length - 1;
  const teeth: number[] = [];
  const p = new Vector3();
  for (let s = 0; s < sides; s++) {
    const rim = b.positionOf(ring.ids[s]!);
    const out = rng.next() < 0.35 ? rng.float(0.5, 1.4) : rng.float(0.05, 0.35);
    p.copy(ring.centre)
      .lerp(rim, rng.float(0.55, 0.85))
      .addScaledVector(ring.fwd, ring.radius * out);
    teeth.push(b.vertex(p, shade(wood, rng.float(-0.4, 0.8)), s / sides, 0.5));
  }
  const core = ring.centre.clone().addScaledVector(ring.fwd, ring.radius * 0.15);
  const mid = b.vertex(core, shade(wood, -1.5), 0.5, 0.5);
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    b.quad(ring.ids[s]!, teeth[s]!, teeth[s1]!, ring.ids[s + 1]!);
    b.tri(teeth[s]!, mid, teeth[s1]!);
  }
}

/**
 * A bracket (shelf) fungus growing out of bark at `at`, reaching `reach` along `out`
 * (horizontal): a half-disc, wider than deep, domed on top with concentric growth bands, a
 * drooping rim and a flat, pale, pored underside. Its back is buried in the bark.
 */
export function bracket(
  b: MeshBuilder,
  at: Vector3,
  out: Vector3,
  reach: number,
  color: Color,
  rng: Rng,
) {
  const up = new Vector3(0, 1, 0);
  const across = new Vector3().crossVectors(up, out).normalize();
  const steps = 9;
  const thick = reach * 0.34;
  const under = shade(color.clone().lerp(new Color('#d8c9a8'), 0.7), 0.6);
  const top: number[] = [];
  const bottom: number[] = [];
  const rimTop = new Vector3();
  const rimBottom = new Vector3();
  // Winds each triangle to face `want`, so the shelf is lit from outside whatever its frame.
  const face = (i: number, j: number, k: number, want: Vector3) => {
    const pi = b.positionOf(i);
    const n = new Vector3()
      .subVectors(b.positionOf(j), pi)
      .cross(new Vector3().subVectors(b.positionOf(k), pi));
    if (n.dot(want) >= 0) b.tri(i, j, k);
    else b.tri(i, k, j);
  };
  const wobble = rng.float(0, 10);
  for (let s = 0; s <= steps; s++) {
    // −90°..90° round the front: the rim of the half-disc.
    const phi = (s / steps - 0.5) * Math.PI;
    const r = reach * (1 + (valueNoise(s * 0.7 + wobble, 0, 0, 77) - 0.5) * 0.25);
    const edge = at
      .clone()
      .addScaledVector(out, Math.cos(phi) * r)
      .addScaledVector(across, Math.sin(phi) * r * 1.35);
    rimTop.copy(edge).addScaledVector(up, -thick * 0.15);
    rimBottom.copy(edge).addScaledVector(up, -thick * 0.45);
    // The rim is the newest growth: a pale band, then darker bands towards the bark.
    top.push(b.vertex(rimTop, shade(color, 1.8), 0, 0));
    bottom.push(b.vertex(rimBottom, under, 0, 0));
  }
  // Two inner rows of the dome (growth bands), then the crown where it meets the bark.
  const rows = [
    { f: 0.66, h: 0.55, col: shade(color, -0.6) },
    { f: 0.33, h: 0.9, col: shade(color, 0.5) },
  ];
  let prev = top;
  for (const row of rows) {
    const ids: number[] = [];
    for (let s = 0; s <= steps; s++) {
      const rim = b.positionOf(top[s]!);
      const p = at.clone().lerp(rim, row.f);
      p.y = at.y + thick * row.h;
      ids.push(b.vertex(p, row.col, 0, 0));
    }
    for (let s = 0; s < steps; s++) {
      const o = b.positionOf(prev[s]!).sub(at).setY(0).normalize().addScaledVector(up, 0.6);
      face(prev[s]!, prev[s + 1]!, ids[s + 1]!, o);
      face(prev[s]!, ids[s + 1]!, ids[s]!, o);
    }
    prev = ids;
  }
  const crown = b.vertex(at.clone().addScaledVector(up, thick), shade(color, -1.4), 0, 0);
  for (let s = 0; s < steps; s++) face(prev[s]!, prev[s + 1]!, crown, up);
  // The rim's edge, and the flat underside.
  for (let s = 0; s < steps; s++) {
    const o = b.positionOf(top[s]!).sub(at).setY(0).normalize();
    face(top[s]!, top[s + 1]!, bottom[s + 1]!, o);
    face(top[s]!, bottom[s + 1]!, bottom[s]!, o);
  }
  const base = b.vertex(at.clone().addScaledVector(up, -thick * 0.3), under, 0, 0);
  const down = new Vector3(0, -1, 0);
  for (let s = 0; s < steps; s++) face(bottom[s]!, bottom[s + 1]!, base, down);
}

/**
 * A closed, lumpy shell (a stone, a moss cushion, a bone's knuckle): a subdivided octahedron
 * pushed out by smooth noise, with a flattened underside so it sits on the ground.
 */
function shell(
  b: MeshBuilder,
  centre: Vector3,
  size: Vector3,
  detail: number,
  shape: (dir: Vector3) => number,
  paint: (p: Vector3, dir: Vector3) => Color,
  flatBelow = -1,
): void {
  const verts: Vector3[] = [
    new Vector3(1, 0, 0),
    new Vector3(-1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, -1, 0),
    new Vector3(0, 0, 1),
    new Vector3(0, 0, -1),
  ];
  let faces: [number, number, number][] = [
    [0, 2, 4],
    [4, 2, 1],
    [1, 2, 5],
    [5, 2, 0],
    [4, 3, 0],
    [1, 3, 4],
    [5, 3, 1],
    [0, 3, 5],
  ];
  for (let d = 0; d < detail; d++) {
    const mids = new Map<string, number>();
    const mid = (a: number, c: number) => {
      const key = a < c ? `${a}:${c}` : `${c}:${a}`;
      let m = mids.get(key);
      if (m === undefined) {
        m = verts.length;
        verts.push(new Vector3().addVectors(verts[a]!, verts[c]!).normalize());
        mids.set(key, m);
      }
      return m;
    };
    faces = faces.flatMap(([a, c, e]) => {
      const ac = mid(a, c);
      const ce = mid(c, e);
      const ea = mid(e, a);
      return [
        [a, ac, ea],
        [ac, c, ce],
        [ea, ce, e],
        [ac, ce, ea],
      ] as [number, number, number][];
    });
  }
  const ids = verts.map((v) => {
    const k = shape(v);
    const y = Math.max(flatBelow, v.y);
    const q = new Vector3(
      centre.x + v.x * size.x * k,
      centre.y + y * size.y * (y === flatBelow ? 1 : k),
      centre.z + v.z * size.z * k,
    );
    return b.vertex(q, paint(q, v), (q.x + q.z * 0.6) * 1.6, (q.y + q.z * 0.6) * 1.6);
  });
  for (const [a, c, e] of faces) b.tri(ids[a]!, ids[c]!, ids[e]!);
}

/** A fallen leaf lying on the litter (or on a log) at `at`, `size` across. */
function leaf(b: MeshBuilder, rng: Rng, at: Vector3, size: number): void {
  const th = rng.float(0, Math.PI * 2);
  const dir = new Vector3(Math.cos(th), 0, Math.sin(th));
  const across = new Vector3(-dir.z, 0, dir.x);
  const col = shade(LITTER[rng.int(0, LITTER.length - 1)]!, rng.float(-0.8, 0.8));
  const base = at.clone().addScaledVector(dir, -size / 2);
  const tip = at.clone().addScaledVector(dir, size / 2);
  tip.y += rng.float(0, size * 0.25);
  b.card(CARD.LEAF, base, tip, across, size * rng.float(0.8, 1), col);
}

/** A scatter of leaves on the ground round a node, inside `radius` (a ring, or a disc). */
function litter(b: MeshBuilder, rng: Rng, count: number, inner: number, radius: number): void {
  for (let i = 0; i < count; i++) {
    const th = rng.float(0, Math.PI * 2);
    const d = rng.float(inner, radius);
    leaf(b, rng, new Vector3(Math.cos(th) * d, 0.006, Math.sin(th) * d), rng.float(0.06, 0.1));
  }
}

/**
 * Bark: the species colour broken up by plates and furrows, with moss on the top where the rain
 * sits and a damp, darker band where it meets the ground.
 */
function barkPaint(bark: Color, moss: Color, seed: number, mossAmount: number): Paint {
  return (p, n) => {
    const plates = fbm(p, 9, seed);
    let c = shade(bark, (plates - 0.5) * 3.2);
    const m = smooth(0.35, 0.85, n.y) * smooth(0.5, 0.66, fbm(p, 6, seed + 9)) * mossAmount;
    if (m > 0) c = c.lerp(shade(moss, (fbm(p, 22, seed + 3) - 0.5) * 1.6), m * 0.85);
    if (n.y < -0.2) c = shade(c, n.y * 2.2);
    return c;
  };
}

/** Rust over steel: warm rust in patches and streaks, old paint flaking off, bare metal edges. */
function rustPaint(rust: Color, steel: Color, paint: Color, seed: number, painted: number): Paint {
  const deep = shade(rust, -3).offsetHSL(0.01, 0.05, 0);
  const warm = rust.clone().offsetHSL(0.01, 0.08, 0.06);
  return (p, n) => {
    const field = fbm(p, 7, seed);
    const flakes = fbm(p, 26, seed + 5);
    // Rust runs down from the top and pools low.
    const streak = valueNoise(p.x * 30, p.y * 3, p.z * 30, seed + 11);
    let c = warm.clone().lerp(deep, smooth(0.35, 0.75, streak) * 0.8);
    c = shade(c, (flakes - 0.5) * 2.4);
    const paintLeft = smooth(0.62 - painted, 0.7 - painted, field + (flakes - 0.5) * 0.35);
    if (paintLeft > 0) c = c.lerp(shade(paint, (fbm(p, 12, seed + 2) - 0.5) * 2), paintLeft);
    // A rim of bare steel where the paint has just chipped.
    const edge = 1 - Math.abs(paintLeft - 0.5) * 2;
    if (edge > 0.6 && painted > 0) c = c.lerp(steel, (edge - 0.6) * 1.6);
    if (n.y < -0.3) c = shade(c, -1.5);
    return c;
  };
}

// ---------------------------------------------------------------------------------------------
// The forms.

interface Palette {
  base: Color;
  alt: Color;
  accent: Color;
}

/**
 * A fallen hardwood trunk lying in the leaves: round, with plated bark, moss along the top, a
 * sawn end showing its growth rings, a snapped end of splinters, and broken limbs.
 */
function buildLog(b: MeshBuilder, rng: Rng, c: Palette): void {
  const r = 0.085;
  const rings = 14;
  const bend = rng.float(-0.03, 0.03);
  const path: Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    const x = -0.5 + t;
    // A gentle sag and sideways bow; it has settled into the litter.
    const ri = r * (1.06 - t * 0.22) * (1 + (valueNoise(t * 6, 0, 0, 5) - 0.5) * 0.08);
    path.push(new Vector3(x, ri * 0.82, Math.sin(t * Math.PI) * bend));
    radii.push(ri);
  }
  const paint = barkPaint(c.base, c.accent, 31, 1);
  const body = tube(b, path, radii, {
    sides: 18,
    paint,
    // Deep furrows between bark plates, running along the trunk.
    bump: (p, t) => {
      const th = Math.atan2(p.y - r * 0.82, p.z);
      const furrow = Math.abs(Math.sin(th * 9 + valueNoise(t * 8, 0, 0, 3) * 2.5));
      return 1 + (furrow - 0.5) * 0.07 + (fbm(p, 14, 4) - 0.5) * 0.08;
    },
    density: 10,
  });
  endGrain(b, body[0]!, c.alt, rng, true);
  snapped(b, body[body.length - 1]!, c.alt, rng);
  // Broken limbs: stubs and one longer dead branch reaching up.
  const limbs = [
    { t: 0.32, up: 0.12, side: 0.6, len: 0.07, r: 0.022 },
    { t: 0.55, up: 0.3, side: -0.9, len: 0.05, r: 0.018 },
    { t: 0.7, up: 0.8, side: 0.35, len: 0.26, r: 0.02 },
  ];
  for (const l of limbs) {
    const i = Math.round(l.t * (rings - 1));
    const at = body[i]!;
    const out = new Vector3(0, l.up, l.side).normalize();
    const from = at.centre.clone().addScaledVector(out, at.radius * 0.7);
    const dir = out
      .clone()
      .add(new Vector3(rng.float(0.1, 0.4), 0, 0))
      .normalize();
    const mid = from
      .clone()
      .addScaledVector(dir, l.len * 0.55)
      .add(new Vector3(0.02, 0.01, 0));
    const end = from.clone().addScaledVector(dir, l.len);
    const limb = tube(b, [from, mid, end], [l.r, l.r * 0.85, l.r * 0.7], {
      sides: 8,
      paint: barkPaint(c.base, c.accent, 41, 0.6),
    });
    snapped(b, limb[limb.length - 1]!, c.alt, rng);
    if (l.len > 0.2) {
      const twig = end.clone().add(new Vector3(0.05, 0.06, rng.float(-0.04, 0.04)));
      tube(b, [mid, mid.clone().lerp(twig, 0.5), twig], [0.009, 0.007, 0.004], {
        sides: 5,
        paint: () => shade(c.base, -0.5),
        tip: true,
      });
    }
  }
  // Moss cushions along the top, and a shelf fungus on the shaded side.
  for (let i = 0; i < 4; i++) {
    const ring = body[Math.round(rng.float(0.1, 0.8) * (rings - 1))]!;
    const at = ring.centre
      .clone()
      .addScaledVector(ring.up, 0)
      .add(new Vector3(0, ring.radius * 0.92, rng.float(-0.02, 0.02)));
    const s = rng.float(0.016, 0.028);
    shell(
      b,
      at,
      new Vector3(s * 1.6, s * 0.45, s),
      1,
      (d) => 1 + (valueNoise(d.x * 3, d.y * 3, d.z * 3 + i, 9) - 0.5) * 0.5,
      (p) => shade(c.accent, (fbm(p, 40, 12) - 0.5) * 1.6 - 0.4),
      -0.2,
    );
  }
  // Bracket fungus in two clusters, each a few overlapping shelves stepping down the bark.
  for (let i = 0; i < 2; i++) {
    const ring = body[3 + i * 4]!;
    const tiers = i === 0 ? 3 : 2;
    for (let k = 0; k < tiers; k++) {
      const along = (k - (tiers - 1) / 2) * 0.026 + rng.float(-0.006, 0.006);
      const lift = ring.radius * (0.32 - k * 0.24);
      // Out of the bark on the shaded (−Z) side; the bark's surface sits at about one radius.
      const out = new Vector3(0, 0, -1);
      const at = ring.centre
        .clone()
        .add(new Vector3(along, lift, 0))
        .addScaledVector(out, Math.sqrt(Math.max(0, ring.radius ** 2 - lift ** 2)) * 0.9);
      bracket(b, at, out, 0.034 - k * 0.006 + rng.float(-0.003, 0.003), c.alt, rng);
    }
  }
  // Leaves drifted against both sides and caught on top.
  for (let i = 0; i < 22; i++) {
    const t = rng.float(0.03, 0.97);
    const ring = body[Math.round(t * (rings - 1))]!;
    const side = rng.next() < 0.5 ? -1 : 1;
    const onTop = i % 4 === 0;
    const at = onTop
      ? ring.centre.clone().add(new Vector3(0, ring.radius * 0.97, rng.float(-0.02, 0.02)))
      : ring.centre
          .clone()
          .setY(0.006)
          .add(new Vector3(0, 0, side * (ring.radius + rng.float(0.01, 0.09))));
    leaf(b, rng, at, rng.float(0.035, 0.05));
  }
}

/**
 * Deadfall: a tangle of dead branches blown down and crossed over each other, forked and
 * snapped, with fine twigs and leaves caught in it.
 */
function buildDeadfall(b: MeshBuilder, rng: Rng, c: Palette): void {
  const branches = 11;
  const grey = c.base.clone().lerp(new Color('#8d877d'), 0.45);
  for (let i = 0; i < branches; i++) {
    // Crossed at all angles; later branches lie on the earlier ones, so the heap rises.
    const th = (i / branches) * Math.PI * 1.7 + rng.float(-0.35, 0.35);
    const dir = new Vector3(Math.cos(th), 0, Math.sin(th));
    const len = rng.float(0.55, 0.95);
    const r = rng.float(0.018, 0.034) * (i < 4 ? 1.15 : 0.9);
    const centre = new Vector3(rng.float(-0.12, 0.12), 0, rng.float(-0.12, 0.12));
    const lift = Math.min(0.24, 0.03 + i * 0.022);
    const lean = rng.float(-1, 1) * lift;
    const pts: Vector3[] = [];
    const radii: number[] = [];
    const segs = 6;
    const wob = new Vector3(-dir.z, 0, dir.x);
    for (let k = 0; k < segs; k++) {
      const t = k / (segs - 1);
      const p = centre.clone().addScaledVector(dir, (t - 0.5) * len);
      // One end on the ground, the middle resting on the heap, gently bowed and kinked.
      p.y = r + Math.max(0, lift * Math.sin(t * Math.PI) + lean * (t - 0.5));
      p.addScaledVector(wob, Math.sin(t * 5 + i) * 0.025 + rng.float(-0.012, 0.012));
      pts.push(p);
      radii.push(r * (1 - t * 0.55));
    }
    const col = i % 3 === 0 ? grey : c.base;
    const paint = barkPaint(col, c.accent, 50 + i, 0.35);
    const body = tube(b, pts, radii, { sides: 7, paint });
    snapped(b, body[body.length - 1]!, c.alt, rng);
    endGrain(b, body[0]!, c.alt, rng, true);
    // A fork or two off each branch, thinner, ending in a point.
    const forks = rng.int(1, 2);
    for (let f = 0; f < forks; f++) {
      const k = rng.int(1, segs - 2);
      const from = pts[k]!.clone();
      const out = dir
        .clone()
        .multiplyScalar(rng.float(0.4, 0.8))
        .addScaledVector(wob, rng.next() < 0.5 ? -0.8 : 0.8)
        .add(new Vector3(0, rng.float(0.1, 0.6), 0))
        .normalize();
      const flen = rng.float(0.16, 0.3);
      const fr = radii[k]! * 0.55;
      const mid = from
        .clone()
        .addScaledVector(out, flen * 0.5)
        .add(new Vector3(0, 0.015, 0));
      const end = from.clone().addScaledVector(out, flen);
      end.y = Math.max(0.01, end.y);
      tube(b, [from, mid, end], [fr, fr * 0.7, fr * 0.35], {
        sides: 5,
        paint: barkPaint(col, c.accent, 70 + i, 0.2),
        tip: true,
      });
    }
  }
  // Fine twig sprays caught in the tangle (alpha-tested cards, never solid blocks).
  for (let i = 0; i < 9; i++) {
    const th = rng.float(0, Math.PI * 2);
    const base = new Vector3(
      Math.cos(th) * rng.float(0.05, 0.3),
      rng.float(0.03, 0.14),
      Math.sin(th) * rng.float(0.05, 0.3),
    );
    const out = new Vector3(Math.cos(th), rng.float(0.2, 0.9), Math.sin(th)).normalize();
    const tip = base.clone().addScaledVector(out, rng.float(0.2, 0.32));
    const across = new Vector3(-out.z, 0, out.x).normalize();
    b.card(
      CARD.TWIGS,
      base,
      tip,
      across,
      rng.float(0.16, 0.24),
      shade(c.base, rng.float(-0.3, 0.6)),
    );
  }
  for (let i = 0; i < 16; i++) {
    const th = rng.float(0, Math.PI * 2);
    const d = rng.float(0, 0.4);
    leaf(
      b,
      rng,
      new Vector3(
        Math.cos(th) * d,
        rng.next() < 0.3 ? rng.float(0.04, 0.12) : 0.006,
        Math.sin(th) * d,
      ),
      rng.float(0.05, 0.08),
    );
  }
}

/** Loose stones heaped where frost pushed them up: rounded, lichen-spotted, half in the leaves. */
function buildStones(b: MeshBuilder, rng: Rng, c: Palette): void {
  const stones: { at: Vector3; s: number }[] = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    const th = (i / count) * Math.PI * 2 + rng.float(-0.3, 0.3);
    const d = i === 0 ? 0 : i < 3 ? rng.float(0.06, 0.14) : rng.float(0.2, 0.36);
    const s = i === 0 ? 0.2 : i < 3 ? rng.float(0.1, 0.13) : rng.float(0.06, 0.11);
    const y = i === 0 ? s * 0.45 : i < 3 ? 0.2 * 0.7 + s * 0.2 : s * 0.4;
    stones.push({ at: new Vector3(Math.cos(th) * d, y, Math.sin(th) * d), s });
  }
  for (const [i, st] of stones.entries()) {
    const seed = 200 + i;
    // A little lighter than the litter around it, so a heap reads in the flashlight (#212).
    const tone = shade(c.base.clone().lerp(c.alt, rng.next() * 0.8), rng.float(-1, 1) + 1.2);
    shell(
      b,
      st.at,
      new Vector3(
        st.s * rng.float(1, 1.25),
        st.s * rng.float(0.6, 0.8),
        st.s * rng.float(0.85, 1.05),
      ),
      2,
      // Rounded but faceted, like field stone: broad flats from low-frequency noise.
      (d) => 1 + (valueNoise(d.x * 1.6 + i, d.y * 1.6, d.z * 1.6, seed) - 0.5) * 0.45,
      (p, d) => {
        let col = shade(tone, (fbm(p, 18, seed) - 0.5) * 2.5);
        // Lichen on the upper faces, moss-dark where it meets the ground.
        const lichen = smooth(0.64, 0.7, fbm(p, 16, seed + 3)) * smooth(0.1, 0.6, d.y) * 0.8;
        if (lichen > 0) col = col.lerp(shade(c.accent, (fbm(p, 50, seed) - 0.5) * 2), lichen);
        if (d.y < -0.1) col = shade(col, d.y * 3);
        return col;
      },
      -0.55,
    );
  }
  litter(b, rng, 16, 0.12, 0.45);
}

/**
 * Dry reeds and cattails: a dense clump of straw-coloured blades, some bent over, with brown
 * seed heads on stiff stalks above them.
 */
function buildReeds(b: MeshBuilder, rng: Rng, c: Palette, stout: boolean): void {
  const blades = stout ? 0 : 26;
  if (stout) reedBlades(b, rng, c);
  for (let i = 0; i < blades; i++) {
    const th = rng.float(0, Math.PI * 2);
    const at = new Vector3(
      Math.cos(th) * rng.float(0, 0.12),
      -0.02,
      Math.sin(th) * rng.float(0, 0.12),
    );
    const out = new Vector3(Math.cos(th), 0, Math.sin(th));
    const across = new Vector3(-out.z, 0, out.x);
    const h = rng.float(0.55, 1);
    const lean = rng.float(0.05, 0.35) * h;
    const broken = i % 6 === 0;
    const tip = at
      .clone()
      .addScaledVector(out, broken ? h * 0.6 : lean)
      .setY(broken ? h * 0.35 : h);
    const bend = new Vector3(0, 0, 0)
      .addScaledVector(out, broken ? h * 0.15 : lean * 0.2)
      .setY(broken ? h * 0.12 : 0.02);
    const col = shade(c.base.clone().lerp(c.alt, rng.next()), rng.float(-0.9, 0.7));
    b.card(CARD.BLADES, at, tip, across, rng.float(0.18, 0.3), col, bend);
  }
  // Cattails: stalk, seed head and the bare spike above it.
  for (let i = 0; i < 6; i++) {
    const th = rng.float(0, Math.PI * 2);
    const foot = new Vector3(Math.cos(th) * rng.float(0, 0.1), 0, Math.sin(th) * rng.float(0, 0.1));
    const top = foot
      .clone()
      .add(
        new Vector3(
          Math.cos(th) * rng.float(0.04, 0.14),
          rng.float(0.85, 1.15),
          Math.sin(th) * rng.float(0.04, 0.14),
        ),
      );
    const stalk = stout ? c.base.clone().lerp(GROWING, 0.6) : c.base.clone().lerp(c.alt, 0.4);
    const thick = stout ? [0.017, 0.015, 0.013] : [0.007, 0.006, 0.005];
    tube(b, [foot, foot.clone().lerp(top, 0.5), top], thick, {
      sides: 5,
      paint: () => stalk,
    });
    const axis = top.clone().sub(foot).normalize();
    const head = top.clone().addScaledVector(axis, 0.07);
    const headPath = [
      top.clone().addScaledVector(axis, -0.005),
      head.clone().addScaledVector(axis, -0.05),
      head,
      head.clone().addScaledVector(axis, 0.06),
    ];
    const hr = rng.float(0.02, 0.026) * (stout ? 1.35 : 1);
    tube(b, headPath, [0.006, hr, hr * 0.95, 0.006], {
      sides: 8,
      paint: (p) => shade(c.accent, (fbm(p, 60, 90 + i) - 0.5) * 2.2),
    });
    tube(
      b,
      [headPath[3]!, headPath[3]!.clone().addScaledVector(axis, 0.07)],
      stout ? [0.009, 0.004] : [0.004, 0.002],
      {
        sides: 4,
        paint: () => stalk,
        tip: true,
      },
    );
  }
  litter(b, rng, 10, 0.1, 0.38);
}

/** Green still at the foot: how the look trial (#315) has them, in late summer. */
const GROWING = new Color('#5d6b31');
/**
 * Their blades as shapes, not pictures on cards, whose thin strokes come and go with the distance:
 * the seed heads then hang in the air.
 */
function reedBlades(b: MeshBuilder, rng: Rng, c: Palette): void {
  for (let i = 0; i < 22; i++) {
    const th = i * 2.39996 + rng.float(-0.3, 0.3);
    const out = new Vector3(Math.cos(th), 0, Math.sin(th));
    const foot = out.clone().multiplyScalar(rng.float(0.01, 0.13)).setY(-0.02);
    const h = rng.float(0.5, 1.02);
    const lean = h * rng.float(0.08, 0.34);
    // Every sixth has snapped, and its end hangs.
    const bent = i % 6 === 0;
    const point = (t: number, y: number) =>
      foot
        .clone()
        .addScaledVector(out, lean * t)
        .setY(h * y);
    const path = bent
      ? [foot, point(0.5, 0.42), point(1, 0.62), point(2.1, 0.4)]
      : [foot, point(0.25, 0.4), point(0.6, 0.76), point(1.15, 1)];
    const dry = shade(c.base, rng.float(-1.2, 0.3));
    const green = GROWING.clone().lerp(dry, rng.float(0, 0.35));
    tube(b, path, [0.013, 0.014, 0.01, 0.002], {
      sides: 3,
      paint: (p) => green.clone().lerp(dry, Math.min(1, Math.max(0, p.y / h)) ** 1.5),
      tip: true,
    });
  }
}

/**
 * Dumped scrap: an oil drum on its side, a sheet of corrugated roofing curled over it, a bent
 * pipe and a paint can. Warm rust over steel, with old paint flaking in patches.
 */
function buildScrap(b: MeshBuilder, rng: Rng, c: Palette): void {
  // The drum: a lathe with rolling hoops and rolled rims, dented, on its side.
  const R = 0.15;
  const L = 0.46;
  const axis = new Vector3(Math.cos(0.4), 0, Math.sin(0.4));
  const start = new Vector3(-0.08, R * 0.97, -0.06).addScaledVector(axis, -L / 2);
  const profile: [number, number][] = [
    [0, 0.93],
    [0.006, 1.03],
    [0.014, 1],
    [0.3, 1],
    [0.32, 1.035],
    [0.34, 1],
    [0.66, 1],
    [0.68, 1.035],
    [0.7, 1],
    [0.986, 1],
    [0.994, 1.03],
    [1, 0.93],
  ];
  const drumPaint = rustPaint(c.base, c.alt, c.accent, 300, 0.12);
  const drum = tube(
    b,
    profile.map(([x]) => start.clone().addScaledVector(axis, x * L)),
    profile.map(([, r]) => r * R),
    {
      sides: 20,
      paint: drumPaint,
      // A big dent on one side, where it was dropped.
      bump: (p) => {
        const d = p.distanceTo(new Vector3(-0.02, R * 1.6, 0.05));
        return 1 - Math.max(0, 0.14 - d) * 0.9;
      },
      density: 6,
    },
  );
  lid(b, drum[0]!, true, drumPaint);
  lid(b, drum[drum.length - 1]!, false, drumPaint);
  // Corrugated sheet, curled, half over the drum and half on the ground.
  sheet(b, {
    centre: new Vector3(0.12, 0.09, 0.12),
    yaw: -0.5,
    tilt: 0.28,
    width: 0.5,
    length: 0.62,
    waves: 7,
    curl: 0.1,
    paint: rustPaint(c.base, c.alt, c.alt, 320, 0.25),
  });
  sheet(b, {
    centre: new Vector3(-0.2, 0.03, 0.2),
    yaw: 1.1,
    tilt: 0.04,
    width: 0.38,
    length: 0.44,
    waves: 5,
    curl: 0.035,
    paint: rustPaint(c.base, c.alt, c.accent, 330, 0.3),
  });
  // A bent length of pipe.
  const pipe = [
    new Vector3(-0.42, 0.02, -0.18),
    new Vector3(-0.2, 0.025, -0.3),
    new Vector3(-0.04, 0.03, -0.34),
    new Vector3(0.06, 0.1, -0.33),
    new Vector3(0.1, 0.2, -0.32),
  ];
  const pipePaint = rustPaint(c.base, c.alt, c.alt, 340, 0);
  const pr = tube(b, pipe, [0.018, 0.018, 0.018, 0.018, 0.018], {
    sides: 10,
    paint: pipePaint,
    density: 30,
  });
  lid(b, pr[0]!, true, () => shade(c.base, -3));
  lid(b, pr[pr.length - 1]!, false, () => shade(c.base, -3));
  // A paint can on its side.
  const can = new Vector3(0.32, 0.045, -0.12);
  const canAxis = new Vector3(Math.cos(2.2), 0, Math.sin(2.2));
  const canPaint = rustPaint(c.base, c.alt, new Color('#7d3a2e'), 350, 0.35);
  const cr = tube(
    b,
    [can.clone().addScaledVector(canAxis, -0.06), can, can.clone().addScaledVector(canAxis, 0.06)],
    [0.045, 0.046, 0.045],
    { sides: 12, paint: canPaint, density: 20 },
  );
  lid(b, cr[0]!, true, canPaint);
  lid(b, cr[cr.length - 1]!, false, canPaint);
  litter(b, rng, 14, 0.15, 0.48);
}

/** Close a tube's end with a flat fan (drum and can lids). */
function lid(b: MeshBuilder, ring: Ring, flip: boolean, paint: Paint): void {
  const sides = ring.ids.length - 1;
  const n = ring.fwd.clone().multiplyScalar(flip ? -1 : 1);
  const centre = ring.centre.clone().addScaledVector(n, -ring.radius * 0.04);
  const rim: number[] = [];
  const p = new Vector3();
  for (let s = 0; s < sides; s++) {
    p.copy(b.positionOf(ring.ids[s]!)).lerp(centre, 0.12);
    rim.push(b.vertex(p, paint(p, n, 0), p.x * 3, p.z * 3));
  }
  const mid = b.vertex(centre, paint(centre, n, 0), centre.x * 3, centre.z * 3);
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    if (flip) {
      b.quad(ring.ids[s]!, ring.ids[s + 1]!, rim[s1]!, rim[s]!);
      b.tri(rim[s]!, rim[s1]!, mid);
    } else {
      b.quad(ring.ids[s]!, rim[s]!, rim[s1]!, ring.ids[s + 1]!);
      b.tri(rim[s]!, mid, rim[s1]!);
    }
  }
}

interface SheetOptions {
  centre: Vector3;
  yaw: number;
  tilt: number;
  width: number;
  length: number;
  waves: number;
  curl: number;
  paint: Paint;
}

/** A corrugated metal sheet: two faces a few millimetres apart, waved across and curled along. */
function sheet(b: MeshBuilder, o: SheetOptions): void {
  const nx = o.waves * 4;
  const nz = 8;
  const amp = 0.012;
  const ct = Math.cos(o.tilt);
  const st = Math.sin(o.tilt);
  const cy = Math.cos(o.yaw);
  const sy = Math.sin(o.yaw);
  const place = (x: number, y: number, z: number) => {
    const y1 = y * ct - z * st;
    const z1 = y * st + z * ct;
    return new Vector3(
      o.centre.x + x * cy + z1 * sy,
      o.centre.y + y1,
      o.centre.z - x * sy + z1 * cy,
    );
  };
  for (const face of [1, -1]) {
    const ids: number[][] = [];
    for (let j = 0; j <= nz; j++) {
      const v = j / nz;
      const row: number[] = [];
      for (let i = 0; i <= nx; i++) {
        const u = i / nx;
        const x = (u - 0.5) * o.width;
        const z = (v - 0.5) * o.length;
        const y = Math.sin(u * o.waves * Math.PI * 2) * amp + o.curl * v * v + face * 0.002;
        const p = place(x, y, z);
        const up = face > 0 ? new Vector3(0, 1, 0) : new Vector3(0, -1, 0);
        row.push(b.vertex(p, o.paint(p, up, v), u * o.width * 9, v * o.length * 9));
      }
      ids.push(row);
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = ids[j]![i]!;
        const c2 = ids[j]![i + 1]!;
        const d = ids[j + 1]![i + 1]!;
        const e = ids[j + 1]![i]!;
        if (face > 0) b.quad(a, e, d, c2);
        else b.quad(a, c2, d, e);
      }
    }
  }
}

/**
 * Old bones in the leaves: a deer's skull with its antlers, scattered long bones with their
 * knuckled ends, a run of vertebrae and the arch of a few ribs. Pale, so they catch the light.
 */
function buildBones(b: MeshBuilder, rng: Rng, c: Palette): void {
  const bone: Paint = (p) => {
    const stain = smooth(0.5, 0.8, fbm(p, 9, 400));
    return shade(c.base.clone().lerp(c.alt, stain * 0.7), (fbm(p, 40, 401) - 0.5) * 1.6);
  };
  const knuckle = (at: Vector3, along: Vector3, r: number) => {
    const across = new Vector3(-along.z, 0, along.x).normalize();
    for (const s of [-1, 1]) {
      shell(
        b,
        at.clone().addScaledVector(across, s * r * 0.55),
        new Vector3(r, r * 0.9, r),
        1,
        () => 1,
        (p) => bone(p, new Vector3(0, 1, 0), 0),
      );
    }
  };
  // The skull, lying on its side, snout towards +X.
  const skull = new Vector3(0.1, 0.055, -0.06);
  shell(
    b,
    skull,
    new Vector3(0.075, 0.055, 0.06),
    2,
    (d) => 1 + (valueNoise(d.x * 2, d.y * 2, d.z * 2, 410) - 0.5) * 0.12,
    (p, d) => bone(p, d, 0),
    -0.6,
  );
  tube(
    b,
    [
      skull.clone().add(new Vector3(0.05, -0.005, 0)),
      skull.clone().add(new Vector3(0.12, -0.02, 0.005)),
      skull.clone().add(new Vector3(0.19, -0.03, 0.01)),
    ],
    [0.04, 0.03, 0.017],
    { sides: 10, paint: bone, tip: true },
  );
  for (const s of [-1, 1]) {
    // Eye sockets: dark hollows either side of the brow.
    shell(
      b,
      skull.clone().add(new Vector3(0.045, 0.012, s * 0.045)),
      new Vector3(0.014, 0.013, 0.008),
      1,
      () => 1,
      () => shade(c.accent, -4),
    );
    // Antlers: a curved beam with two tines.
    const base = skull.clone().add(new Vector3(-0.03, 0.045, s * 0.03));
    const beam = [
      base,
      base.clone().add(new Vector3(-0.04, 0.06, s * 0.05)),
      base.clone().add(new Vector3(-0.02, 0.13, s * 0.1)),
      base.clone().add(new Vector3(0.04, 0.18, s * 0.12)),
    ];
    const antler: Paint = (p) => shade(c.accent, (fbm(p, 30, 420) - 0.5) * 2 + 1);
    tube(b, beam, [0.011, 0.009, 0.007, 0.004], { sides: 6, paint: antler, tip: true });
    for (const [k, len] of [
      [1, 0.06],
      [2, 0.05],
    ] as const) {
      const from = beam[k]!;
      const to = from.clone().add(new Vector3(0.04, len, s * 0.01));
      tube(b, [from, to], [0.006, 0.003], { sides: 5, paint: antler, tip: true });
    }
  }
  // Long bones, crossed in the leaves.
  for (let i = 0; i < 5; i++) {
    const th = rng.float(0, Math.PI) + i * 0.6;
    const len = rng.float(0.26, 0.4);
    const dir = new Vector3(Math.cos(th), 0, Math.sin(th));
    const at = new Vector3(rng.float(-0.28, 0.12), 0.016 + i * 0.006, rng.float(-0.05, 0.3));
    const a = at.clone().addScaledVector(dir, -len / 2);
    const e = at.clone().addScaledVector(dir, len / 2);
    tube(
      b,
      [a, a.clone().lerp(e, 0.15), at, e.clone().lerp(a, 0.15), e],
      [0.02, 0.014, 0.012, 0.014, 0.02],
      {
        sides: 8,
        paint: bone,
      },
    );
    knuckle(a, dir, 0.017);
    knuckle(e, dir, 0.017);
  }
  // A curve of vertebrae.
  for (let i = 0; i < 6; i++) {
    const at = new Vector3(-0.32 + i * 0.05, 0.016, -0.22 + Math.sin(i * 0.6) * 0.04);
    shell(
      b,
      at,
      new Vector3(0.018, 0.016, 0.026),
      1,
      () => 1,
      (p) => bone(p, new Vector3(0, 1, 0), 0),
      -0.5,
    );
    tube(
      b,
      [at.clone().add(new Vector3(0, 0.012, 0)), at.clone().add(new Vector3(-0.005, 0.04, 0))],
      [0.006, 0.003],
      {
        sides: 4,
        paint: bone,
        tip: true,
      },
    );
  }
  // The arch of a few ribs.
  for (let i = 0; i < 5; i++) {
    const x = -0.3 + i * 0.05;
    tube(
      b,
      [
        new Vector3(x, 0.01, -0.19),
        new Vector3(x + 0.01, 0.1, -0.12),
        new Vector3(x + 0.025, 0.12, -0.02),
        new Vector3(x + 0.04, 0.07, 0.07),
        new Vector3(x + 0.05, 0.01, 0.12),
      ],
      [0.008, 0.008, 0.007, 0.006, 0.004],
      { sides: 5, paint: bone, tip: true },
    );
  }
  litter(b, rng, 18, 0.05, 0.45);
}

/**
 * A resource node's model, one unit across (instances scale it by the node's size), generated
 * in code from its form and colours (art direction: stylized, low-to-mid poly, strong readable
 * shapes, painted-feel PBR over the vegetation's own bark, stone and card textures). Group 0 is
 * solid, group 1 alpha-tested cards (leaves, twigs, reed blades).
 * `stout` draws thin things thick enough to hold from a distance (`look=trial`, #315).
 */
export function buildNodeGeometry(def: Node, stout = false): BufferGeometry {
  const b = new MeshBuilder();
  const rng = createRng(`node-model/${def.id}`);
  const base = new Color(def.color);
  const alt = new Color(def.colorAlt ?? def.color);
  const accent = new Color(def.colorAccent ?? def.colorAlt ?? def.color);
  const palette = { base, alt, accent };
  switch (def.form) {
    case 'WOOD_PILE':
      buildDeadfall(b, rng, palette);
      break;
    case 'LOG':
      buildLog(b, rng, palette);
      break;
    case 'STONE_PILE':
      buildStones(b, rng, palette);
      break;
    case 'FIBER_PATCH':
      buildReeds(b, rng, palette, stout);
      break;
    case 'SCRAP_HEAP':
      buildScrap(b, rng, palette);
      break;
    case 'BONE_PILE':
      buildBones(b, rng, palette);
      break;
  }
  return b.build();
}
