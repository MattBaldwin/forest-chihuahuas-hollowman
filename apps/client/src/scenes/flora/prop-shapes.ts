import { createRng, type Rng } from '@fch/shared';
import type { PlaceholderShape } from '@fch/content';
import {
  BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';

/**
 * The organic primitives of placeholder models (`PLACEHOLDER_SHAPES`): stones, ash, fallen and
 * hanging cloth, bent poles, trunks and clothes. Each fills a box of `size` metres centred on the origin, varies with
 * `seed`, and carries a grey `color` (its folds and hollows darker) for the part's colour to tint.
 */
type Size = readonly [number, number, number];
/** A point of a sheet, and how light it is, at (u, v) in 0..1. */
type Sheet = (u: number, v: number) => { p: Vector3; tone: number };

/** Smooth, seeded waves over the plane in about -1..1: folds need no finer noise. */
function waves(rng: Rng, scale: number): (x: number, y: number) => number {
  const w = Array.from({ length: 4 }, (_, i) => {
    const th = rng.float(0, Math.PI * 2);
    const k = scale * (0.7 + i * 0.55);
    return {
      x: Math.cos(th) * k,
      y: Math.sin(th) * k,
      p: rng.float(0, 6.28),
      a: 1 / (1 + i * 0.7),
    };
  });
  const sum = w.reduce((a, b) => a + b.a, 0);
  return (x, y) => w.reduce((s, o) => s + o.a * Math.sin(x * o.x + y * o.y + o.p), 0) / sum;
}

function grid(nu: number, nv: number, at: Sheet, twoSided: boolean): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const tone: number[] = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const s = at(i / nu, j / nv);
      pos.push(s.p.x, s.p.y, s.p.z);
      uv.push(i / nu, j / nv);
      tone.push(s.tone, s.tone, s.tone);
    }
  const index: number[] = [];
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + nu + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(tone, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  if (!twoSided) return g;
  // The back: the same sheet turned over, a little darker.
  const n = pos.length / 3;
  const normal = [...(g.attributes.normal!.array as Float32Array)];
  const back = index.slice();
  for (let i = 0; i < back.length; i += 3) {
    const t = back[i]!;
    back[i] = back[i + 1]!;
    back[i + 1] = t;
  }
  const both = new BufferGeometry();
  both.setAttribute('position', new Float32BufferAttribute([...pos, ...pos], 3));
  both.setAttribute('uv', new Float32BufferAttribute([...uv, ...uv], 2));
  both.setAttribute(
    'color',
    new Float32BufferAttribute([...tone, ...tone.map((t) => t * 0.72)], 3),
  );
  both.setAttribute('normal', new Float32BufferAttribute([...normal, ...normal.map((v) => -v)], 3));
  both.setIndex([...index, ...back.map((i) => i + n)]);
  g.dispose();
  return both;
}

/** A weathered stone: lumpy, flatter underneath. */
function rock([w, h, d]: Size, rng: Rng): BufferGeometry {
  const g = new SphereGeometry(0.5, w * h > 0.03 ? 10 : 7, w * h > 0.03 ? 7 : 5);
  const p = g.attributes.position!;
  const bump = waves(rng, 5);
  const tone: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 0.92 + 0.13 * bump(x + z * 0.6, y - z * 0.8);
    p.setXYZ(i, x * k * w, Math.max(y * k, -0.36) * h, z * k * d);
    const t = 0.62 + 0.4 * (y + 0.5) + 0.12 * bump(z * 2, x * 2);
    tone.push(t, t, t);
  }
  g.setAttribute('color', new Float32BufferAttribute(tone, 3));
  g.computeVertexNormals();
  return g;
}

/** Loose stuff heaped on the ground (ash, soil, leaves): thin and ragged at its edge. */
function mound([w, h, d]: Size, rng: Rng): BufferGeometry {
  const bump = waves(rng, 7);
  return grid(
    16,
    3,
    (u, v) => {
      const th = -u * Math.PI * 2;
      const [c, s] = [Math.cos(th), Math.sin(th)];
      const r = v * (0.43 + 0.07 * bump(c, s));
      const y = (1 - v * v) * (0.72 + 0.28 * bump(c * r * 3, s * r * 3)) - 0.5;
      return {
        p: new Vector3(c * r * w, y * h, s * r * d),
        tone: 0.8 + 0.3 * bump(c * r * 6, s * r * 6),
      };
    },
    false,
  );
}

/** Fabric fallen in a heap over whatever is under it: ridges, hollows and a trailing hem. */
function crumple([w, h, d]: Size, rng: Rng): BufferGeometry {
  const big = waves(rng, 6);
  const fine = waves(rng, 19);
  return grid(
    w * d > 1.5 ? 24 : 14,
    w * d > 1.5 ? 24 : 14,
    (u, v) => {
      const [x, z] = [u * 2 - 1, v * 2 - 1];
      // The square sheet pulled in to a rounded, uneven outline.
      const pull =
        Math.sqrt(1 - Math.min(1, (x * x * z * z) / 1.6) * 0.75) * (0.93 + 0.07 * big(x, z));
      const r = Math.min(1, Math.hypot(x, z) / 1.12);
      const dome = Math.pow(1 - r * r, 0.8);
      // Folds are creases: sharp along the top, wide between.
      const fold = 1 - Math.abs(fine(x, z)) * 1.6;
      const lump = 0.62 + 0.38 * big(x * 0.7, z * 0.7);
      const y = Math.max(0, dome * lump * (0.76 + 0.24 * fold) + 0.05 * (1 - r) * fold);
      return {
        p: new Vector3(x * 0.5 * pull * w, (Math.min(1, y) - 0.5) * h, z * 0.5 * pull * d),
        tone: 0.62 + 0.38 * Math.max(0, fold),
      };
    },
    false,
  );
}

/** Cloth hanging from its top edge: folds that open downwards, and an uneven hem. */
function cloth([w, h, d]: Size, rng: Rng): BufferGeometry {
  const hem = waves(rng, 6);
  const phase = rng.float(0, 6.28);
  const folds = rng.float(3.2, 4.4);
  return grid(
    18,
    5,
    (u, v) => {
      const down = v;
      const f = Math.sin(u * folds * Math.PI * 2 + phase + hem(u * 2, v) * 0.9);
      const x = (u - 0.5) * w * (1 - 0.1 * down + 0.03 * hem(v * 3, u));
      // Pinned at its corners, the top edge sags between them.
      const sag = Math.sin(u * Math.PI) * 0.06 * (1 - down);
      const y = 0.5 - sag - down * (0.94 + 0.06 * hem(u * 3, 1));
      return {
        p: new Vector3(x, y * h, f * 0.5 * d * (0.25 + 0.75 * down)),
        tone: 0.72 + 0.28 * f,
      };
    },
    true,
  );
}

/** A sheet stretched flat from its corners and sagging in the middle: a tarp, a hammock. */
function tarp([w, h, d]: Size, rng: Rng): BufferGeometry {
  const crease = waves(rng, 9);
  return grid(
    w * d > 1 ? 10 : 5,
    w * d > 1 ? 10 : 5,
    (u, v) => {
      const [x, z] = [u * 2 - 1, v * 2 - 1];
      const belly = (1 - x * x) * (1 - z * z);
      // Edges pull in between the corners that hold them.
      const [ex, ez] = [1 - 0.1 * (1 - z * z), 1 - 0.1 * (1 - x * x)];
      const edge = 0.35 * Math.max(1 - x * x, 1 - z * z);
      const c = crease(x, z);
      const y = 0.5 - Math.min(1, 0.62 * belly + edge + 0.03 * (1 + c));
      return { p: new Vector3(x * 0.5 * ex * w, y * h, z * 0.5 * ez * d), tone: 0.86 + 0.14 * c };
    },
    true,
  );
}

/** A springy pole bent into an arc `w` across and `h` high, `d` thick. */
function arc([w, h, d]: Size, rng: Rng): BufferGeometry {
  const points = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return new Vector3(
      (t - 0.5) * w,
      (Math.sin(t * Math.PI) - 0.5) * h + rng.float(-0.01, 0.01) * h,
      rng.float(-0.4, 0.4) * d,
    );
  });
  const g = new TubeGeometry(new CatmullRomCurve3(points), 12, d / 2, 4);
  const n = g.attributes.position!.count;
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return g;
}

/** A cut trunk that swells at the foot into tapering roots, all one skin. */
function stump([w, h, d]: Size, rng: Rng): BufferGeometry {
  const bump = waves(rng, 6);
  const roots = Array.from({ length: 5 }, (_, i) => ({
    th: ((i + rng.float(-0.28, 0.28)) / 5) * Math.PI * 2,
    reach: rng.float(0.7, 1),
    narrow: rng.float(11, 17),
  }));
  /** How far (0..1) a root runs out in direction `th`. */
  const root = (th: number) =>
    roots.reduce((most, r) => {
      const off = Math.atan2(Math.sin(th - r.th), Math.cos(th - r.th));
      return Math.max(most, r.reach * Math.exp(-off * off * r.narrow));
    }, 0.07);
  const straight = 0.4;
  return grid(
    30,
    9,
    (u, v) => {
      const th = -u * Math.PI * 2;
      const [c, s] = [Math.cos(th), Math.sin(th)];
      // Down the trunk first, then out along the roots, which sink as they thin.
      const out = Math.max(0, (v - straight) / (1 - straight));
      const flare = 0.52 * h;
      const y =
        out > 0
          ? -0.5 * h + flare * Math.pow(1 - out, 1.7)
          : 0.5 * h - ((h - flare) * Math.max(0, v - 1 / 9)) / (straight - 1 / 9);
      const trunk = 0.2 * (1 + 0.05 * bump(c * 2, s * 2 + v));
      // The first row closes the top.
      const r = v === 0 ? 0 : trunk + (0.5 - trunk) * root(th) * Math.pow(out, 1.25);
      return {
        p: new Vector3(c * r * w, y, s * r * d),
        // Dark in the clefts between roots, and furrowed bark above.
        tone: 0.78 + 0.16 * bump(c * 4, s * 4) - 0.3 * out * (1 - Math.min(1, root(th) * 1.6)),
      };
    },
    false,
  );
}

/** How far a drape's folds have opened at a distance below its ties, in metres. */
const OPENS = 0.5;

/**
 * A sheet hung from `ties`. Weight goes to where it is held, so the folds fan out from each tie,
 * uneven in width, and between two ties the cloth hangs in a curve. The hem is torn and curls.
 */
function drape(
  [, h, d]: Size,
  rng: Rng,
  ties: readonly (readonly [number, number, number])[],
): BufferGeometry {
  const held = ties.map((t) => new Vector3(...t));
  const wide = waves(rng, 3.5);
  const torn = waves(rng, 26);
  const fan = held.map(() => ({ n: rng.float(8, 12), p: rng.float(0, 6.28) }));
  const spans = held.slice(1).map((p, i) => p.distanceTo(held[i]!));
  const whole = spans.reduce((a, b) => a + b, 0);
  /** A point of the top edge, sagging between its ties. */
  const top = (u: number) => {
    let left = u * whole;
    let k = 0;
    while (k < spans.length - 1 && left > spans[k]!) left -= spans[k++]!;
    const t = Math.min(1, left / spans[k]!);
    const p = held[k]!.clone().lerp(held[k + 1]!, t);
    p.y -= 4 * t * (1 - t) * 0.1 * spans[k]!;
    return p;
  };
  const columns = Math.min(34, Math.max(16, Math.round(whole / 0.045)));
  return grid(
    columns,
    12,
    (u, v) => {
      const p = top(u);
      const full = p.y + h / 2;
      const rip = Math.max(0, torn(u, 0.3) - 0.1) * 0.3 + 0.07 * (1 + wide(u * 2, 4));
      const down = v * full * (1 - rip * v);
      let sum = 0;
      let fold = 0;
      held.forEach((tie, k) => {
        const off = p.x - tie.x + (p.z - tie.z);
        const below = tie.y - p.y + down + 0.16;
        const w = 1 / (0.04 + off * off + 0.15 * below * below);
        const th = Math.atan2(off, below);
        const f = fan[k]!;
        // Sharp ridges, wide hollows; every fold its own width.
        const wave = Math.sin(
          th * f.n + f.p + 2.2 * wide(th * 1.4 + k * 3, 0.5) + 0.5 * wide(u, v),
        );
        fold += w * (1 - 2 * Math.pow(0.5 - 0.5 * wave, 0.7));
        sum += w;
      });
      fold /= sum;
      const deep = d * 0.5 * (0.12 + 0.88 * Math.min(1, down / OPENS));
      const curl = Math.max(0, v - 0.82) / 0.18;
      return {
        p: new Vector3(
          p.x * (1 - 0.1 * v) + 0.03 * wide(v * 2, u) * v,
          p.y - down + 0.05 * curl * curl * Math.max(0, wide(u * 4, 2)),
          p.z + fold * deep + 0.12 * curl * curl * wide(u * 3, 1),
        ),
        tone: 0.76 + 0.24 * fold,
      };
    },
    true,
  );
}

/** One skin through `rings`: smooth between them, with folds that deepen towards the last. */
function loft(rng: Rng, s: Pick<PlaceholderShape, 'rings' | 'folds' | 'open'>): BufferGeometry {
  const rings = s.rings!;
  const bump = waves(rng, 3);
  const path = new CatmullRomCurve3(rings.map((r) => new Vector3(...r.at)));
  const last = rings.length - 1;
  const widest = Math.max(...rings.flatMap((r) => r.r));
  const around = widest < 0.09 ? 10 : 18;
  const along = Math.max(last * 3, Math.min(24, Math.round(path.getLength() / 0.12)));
  /** Rows after the outside, for looking into an open end. */
  const inside = s.open ? 3 : 0;
  const rows = along + inside;
  const X = new Vector3(1, 0, 0);
  const at = (t: number, th: number, shrink: number) => {
    const k = Math.min(last - 1, Math.floor(t * last));
    const f = t * last - k;
    const e = f * f * (3 - 2 * f);
    const r = [0, 1].map((i) => rings[k]!.r[i]! + (rings[k + 1]!.r[i]! - rings[k]!.r[i]!) * e);
    const way = path.getTangent(t);
    const side = X.clone().addScaledVector(way, -way.x).normalize();
    const front = new Vector3().crossVectors(side, way);
    const n = s.folds?.count ?? 0;
    const wave = Math.sin(th * n + 1.8 * bump(Math.cos(th) * 1.4, Math.sin(th) * 1.4 + t * 0.5));
    const fold = (s.folds?.depth ?? 0) * wave * (0.35 + 0.65 * t);
    const uneven = 1 + 0.05 * bump(Math.cos(th) + t * 3, Math.sin(th) - t * 2);
    const [a, b] = [Math.cos(th) * r[0]! * shrink, Math.sin(th) * r[1]! * shrink];
    return {
      p: path
        .getPoint(t)
        .addScaledVector(side, a * (uneven + fold))
        .addScaledVector(front, b * (uneven + fold)),
      tone:
        0.84 +
        (n
          ? 0.2 * wave * (0.3 + 0.7 * t)
          : 0.12 * bump(Math.cos(th) * 3, Math.sin(th) * 3 + t * 5)),
    };
  };
  const g = grid(
    around,
    rows,
    (u, v) => {
      const th = u * Math.PI * 2;
      const row = Math.round(v * rows);
      if (row <= along) return at(row / along, th, 1);
      // Over the edge, and back up inside to a point in the dark.
      const deep = (row - along - 1) / (inside - 1);
      return { p: at(1 - 0.3 * deep, th, 0.97 * (1 - deep)).p, tone: 0.1 - 0.08 * deep };
    },
    false,
  );
  // The skin closes: its first and last column are one edge, with one normal.
  const normal = g.attributes.normal!;
  const [n, m] = [new Vector3(), new Vector3()];
  for (let row = 0; row <= rows; row++) {
    const [i, j] = [row * (around + 1), row * (around + 1) + around];
    n.fromBufferAttribute(normal, i).add(m.fromBufferAttribute(normal, j)).normalize();
    for (const k of [i, j]) normal.setXYZ(k, n.x, n.y, n.z);
  }
  return g;
}

const BUILDERS = {
  ROCK: rock,
  MOUND: mound,
  CRUMPLE: crumple,
  CLOTH: cloth,
  TARP: tarp,
  ARC: arc,
  STUMP: stump,
};
export type OrganicShape = keyof typeof BUILDERS | 'DRAPE' | 'LOFT';

/** One organic primitive, `size` metres, centred on the origin. */
export function buildOrganicShape(
  s: Pick<PlaceholderShape, 'size' | 'ties' | 'rings' | 'folds' | 'open'> & { shape: OrganicShape },
  seed: string,
): BufferGeometry {
  const rng = createRng(`prop-shape/${s.shape}/${seed}`);
  if (s.shape === 'DRAPE') return drape(s.size, rng, s.ties!);
  if (s.shape === 'LOFT') return loft(rng, s);
  return BUILDERS[s.shape](s.size, rng);
}
