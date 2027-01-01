import { createRng, type Rng } from '@fch/shared';
import type { PlaceholderShape } from '@fch/content';
import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The organic primitives of placeholder models (`PLACEHOLDER_SHAPES`): stones, ash, fallen and
 * hanging cloth, bent poles, trunks and clothes. Each fills a box of `size` metres centred on the origin, varies with
 * `seed`, and carries a grey `color` (its folds and hollows darker) for the part's colour to tint.
 */
type Size = readonly [number, number, number];
/** A point of a sheet, and how light it is, at (u, v) in 0..1. */
type Sheet = (u: number, v: number) => { p: Vector3; tone: number; uv?: readonly [number, number] };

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

function grid(
  nu: number,
  nv: number,
  at: Sheet,
  twoSided: boolean,
  /** Cells left out. */
  gone: (i: number, j: number) => boolean = () => false,
): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const tone: number[] = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const s = at(i / nu, j / nv);
      pos.push(s.p.x, s.p.y, s.p.z);
      uv.push(...(s.uv ?? [i / nu, j / nv]));
      tone.push(s.tone, s.tone, s.tone);
    }
  const index: number[] = [];
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      if (gone(i, j)) continue;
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

export interface Build {
  /** Sheets get a front and a back. False where the material draws both sides itself. */
  twoSided: boolean;
  /** False for the model seen from afar: the same shape in fewer pieces, without the small ones. */
  fine: boolean;
}
export const NEAR: Build = { twoSided: true, fine: true };

type Hole = NonNullable<PlaceholderShape['holes']>[number];

/** A sheet with ragged holes: the grid round each is drawn onto its outline, dark and frayed. */
function torn(
  nu: number,
  nv: number,
  wide: number,
  high: number,
  holes: readonly Hole[],
  rng: Rng,
  at: Sheet,
  twoSided: boolean,
): BufferGeometry {
  const fray = waves(rng, 5);
  const reach = (h: Hole, u: number, v: number) => {
    const [x, y] = [(u - h.at[0]) * wide, (v - h.at[1]) * high];
    const th = Math.atan2(y, x);
    return { far: Math.hypot(x, y), rim: h.r * (1 + 0.45 * fray(Math.cos(th), Math.sin(th))) };
  };
  const inside = (u: number, v: number) =>
    holes.some((h) => {
      const { far, rim } = reach(h, u, v);
      return far < rim;
    });
  const gone = (i: number, j: number) => inside((i + 0.5) / nu, (j + 0.5) / nv);
  return grid(
    nu,
    nv,
    (u, v) => {
      for (const h of holes) {
        const { far, rim } = reach(h, u, v);
        const cell = Math.max(wide / nu, high / nv);
        if (far > rim + 0.75 * cell || far < 1e-4) continue;
        const k = rim / far;
        const s = at(h.at[0] + (u - h.at[0]) * k, h.at[1] + (v - h.at[1]) * k);
        return { ...s, tone: s.tone * 0.6 };
      }
      return at(u, v);
    },
    twoSided,
    gone,
  );
}

/**
 * A sheet hung from `ties`. Weight goes to where it is held, so the folds fan out from each tie,
 * uneven in width, and between two ties the cloth hangs in a curve. The hem is torn and curls.
 */
function drape(s: PlaceholderShape, rng: Rng, { twoSided, fine }: Build): BufferGeometry {
  const [, h, d] = s.size;
  const held = s.ties!.map((t) => new Vector3(...t));
  const over = s.over ?? 0;
  const wide = waves(rng, 3.5);
  const ragged = waves(rng, 26);
  const fan = held.map(() => ({ n: rng.float(8, 12), p: rng.float(0, 6.28) }));
  const rips = Array.from({ length: 3 }, (_, i) => ({
    u: (i + rng.float(0.25, 0.75)) / 3,
    wide: rng.float(0.03, 0.06),
    deep: rng.float(0.12, 0.4),
  }));
  const spans = held.slice(1).map((p, i) => p.distanceTo(held[i]!));
  const whole = spans.reduce((a, b) => a + b, 0);
  /** A point of the top edge, sagging between its ties. */
  const top = (u: number) => {
    let left = u * whole;
    let k = 0;
    while (k < spans.length - 1 && left > spans[k]!) left -= spans[k++]!;
    const t = Math.min(1, left / spans[k]!);
    const p = held[k]!.clone().lerp(held[k + 1]!, t);
    p.y -= 4 * t * (1 - t) * 0.08 * spans[k]!;
    return p;
  };
  const slack = (v: number) =>
    0.09 * Math.sin(Math.PI * Math.min(1, v * 1.15)) + 0.03 * wide(v * 3, 9);
  const most = Math.min(40, Math.max(16, Math.round(whole / 0.04)));
  const columns = fine ? most : Math.round(most / 2);
  const back = over ? (fine ? 3 : 1) : 0;
  const rows = (fine ? 13 : 7) + back;
  return torn(
    columns,
    rows,
    whole,
    h,
    s.holes ?? [],
    rng,
    (u, t) => {
      const p = top(u);
      // Down behind the line first, then over it and down in front.
      const v = (t * rows - back) / (rows - back);
      if (v < 0) {
        const down = -v * ((rows - back) / back) * over * (0.8 + 0.3 * wide(u * 3, 7));
        return {
          p: new Vector3(p.x, p.y - down, p.z - 0.035 - 0.25 * down),
          tone: 0.6,
          uv: [u, 0.02],
        };
      }
      const full = p.y + h / 2;
      let rip = Math.max(0, ragged(u, 0.3)) * 0.1 + 0.05 * (1 + wide(u * 2, 4));
      for (const r of rips) rip = Math.max(rip, r.deep * (1 - Math.abs(u - r.u) / r.wide));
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
      const deep = d * 0.5 * (0.06 + 0.94 * Math.min(1, down / OPENS));
      const curl = Math.max(0, v - 0.82) / 0.18;
      return {
        p: new Vector3(
          p.x * (1 - 0.1 * v) +
            0.03 * wide(v * 2, u) * v +
            // Its free edges hang slack, drawn in by the cloth's own weight.
            slack(v) * ((1 - u) ** 6 - u ** 6),
          p.y - down + 0.05 * curl * curl * Math.max(0, wide(u * 4, 2)),
          p.z + 0.012 + fold * deep + 0.12 * curl * curl * wide(u * 3, 1),
        ),
        // Dirtier towards the hem, and dark where it has frayed.
        tone: (0.8 + 0.2 * fold) * (1 - 0.3 * v * v) * (v > 0.99 ? 0.65 : 1),
        uv: [u, Math.max(0.02, v)],
      };
    },
    twoSided,
  );
}

/** A sheet through the points of a net, slack between them: what is left of a tent's side. */
function panel(s: PlaceholderShape, rng: Rng, { twoSided, fine }: Build): BufferGeometry {
  const rows = s.net!.map((r) => new CatmullRomCurve3(r.map((p) => new Vector3(...p))));
  const wide = rows[0]!.getLength();
  const high = new CatmullRomCurve3(rows.map((r) => r.getPoint(0.5))).getLength();
  const slack = waves(rng, 5);
  const crease = waves(rng, 15);
  return torn(
    Math.min(30, Math.max(8, Math.round(wide / (fine ? 0.09 : 0.18)))),
    Math.min(24, Math.max(6, Math.round(high / (fine ? 0.09 : 0.18)))),
    wide,
    high,
    s.holes ?? [],
    rng,
    (u, v) => {
      const across = new CatmullRomCurve3(rows.map((r) => r.getPoint(u)));
      const p = across.getPoint(v);
      // Held at its edges, loose between them.
      const free = Math.min(1, 5 * u * (1 - u)) * Math.min(1, 5 * v * (1 - v));
      const fold = 1 - 2 * Math.abs(crease(u * 0.7 + v * 0.5, v * 0.4));
      p.y += free * (0.07 * slack(u, v) + 0.035 * fold);
      p.z += free * 0.05 * slack(v + 2, u);
      return { p, tone: 0.86 + 0.14 * fold };
    },
    twoSided,
  );
}

/** Buttons sewn on a loft's front: flat discs, each with a normal of its own. */
function buttons(at: readonly { p: Vector3; out: Vector3 }[], own: Color): BufferGeometry[] {
  const horn = new Color('#33271c');
  // The cloth's colour is laid over everything afterwards.
  const tone = [horn.r / own.r, horn.g / own.g, horn.b / own.b];
  return at.map(({ p, out }) => {
    const g = new CylinderGeometry(0.014, 0.017, 0.01, 8).toNonIndexed();
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), out));
    g.translate(p.x + out.x * 0.007, p.y + out.y * 0.007, p.z + out.z * 0.007);
    const n = g.attributes.position!.count;
    g.setAttribute(
      'color',
      new Float32BufferAttribute(
        Array.from({ length: n * 3 }, (_, i) => tone[i % 3]!),
        3,
      ),
    );
    // No part of the cloth's picture.
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2).fill(-1), 2));
    return g;
  });
}

/** One skin through `rings`: smooth between them, with folds that deepen towards the last. */
function loft(rng: Rng, s: PlaceholderShape, { fine }: Build = NEAR): BufferGeometry {
  const rings = s.rings!;
  const last = rings.length - 1;
  const bump = waves(rng, 3);
  const widest = Math.max(...rings.flatMap((r) => r.r));
  const stops = rings.map((r) => new Vector3(...r.at));
  if (s.crooked) {
    // It bends between where it was given, and once more: no branch is a pipe.
    for (let i = stops.length - 2; i > 0; i--)
      stops[i]!.add(
        new Vector3(rng.float(-1, 1), rng.float(-0.4, 0.4), rng.float(-1, 1)).multiplyScalar(
          s.crooked.by,
        ),
      );
  }
  const path = new CatmullRomCurve3(stops);
  const long = path.getLength();
  const n = s.folds?.count ?? 0;
  const knot = rng.float(0, 6.28);

  // Rows: even, closer together where a cuff begins.
  const along = fine
    ? Math.max(last * 3, Math.min(26, Math.round(long / (s.crooked ? 0.09 : 0.1))))
    : Math.max(last + 1, Math.min(12, Math.round(long / 0.2)));
  const cuff = s.cuff ? 1 - s.cuff / long : 2;
  const ts = Array.from({ length: along + 1 }, (_, i) => i / along)
    .filter((t) => t === 0 || t === 1 || Math.abs(t - cuff) > 0.02)
    .concat(s.cuff ? [cuff - 0.012, cuff + 0.004] : [])
    .sort((a, b) => a - b);
  // Columns, from the back round to it again: even, closer together where the front closes.
  const FRONT = 1.5 * Math.PI;
  const around = widest < 0.09 ? (fine ? 10 : 5) : fine ? 20 : 12;
  const ths = Array.from({ length: around + 1 }, (_, i) => Math.PI / 2 + (i / around) * 2 * Math.PI)
    .filter((th) => !s.front || Math.abs(th - FRONT) > 0.2)
    .concat(s.front ? [-0.16, -0.05, 0.012, 0.16, 0.3].map((o) => FRONT + o) : [])
    .sort((a, b) => a - b);

  const X = new Vector3(1, 0, 0);
  const at = (t: number, th: number, shrink = 1, beyond = 0) => {
    const k = Math.min(last - 1, Math.floor(t * last));
    const f = t * last - k;
    const e = f * f * (3 - 2 * f);
    const r = [0, 1].map((i) => rings[k]!.r[i]! + (rings[k + 1]!.r[i]! - rings[k]!.r[i]!) * e);
    const way = path.getTangent(t);
    const side = X.clone().addScaledVector(way, -way.x).normalize();
    const front = new Vector3().crossVectors(side, way);
    const off = th - FRONT;
    const [c, z] = [Math.cos(th), Math.sin(th)];
    let flat = s.front ? 1 - Math.exp(-((off / 0.45) ** 2)) : 1;
    // Nor does it fold under a pocket.
    for (const p of s.pockets ?? []) flat *= 1 - 0.9 * Math.exp(-(((off - p.round) / 0.5) ** 2));
    const wave = Math.sin(th * n + 1.8 * bump(c * 1.4, z * 1.4 + t * 0.5)) * flat;
    let out = 1 + 0.05 * bump(c + t * 3, z - t * 2);
    out += (s.folds?.depth ?? 0) * wave * (0.35 + 0.65 * t);
    if (s.crooked) out += 0.16 * Math.sin(t * 15 + knot) ** 3 + 0.12 * Math.sin(th * 3 + t * 9);
    // Turned up, it is a few millimetres thicker.
    if (t > cuff) out += Math.min(0.07, 0.005 / Math.max(r[0]!, 0.01));
    // One side of the front lies over the other.
    const lap = s.front && off > 0 && off < 0.5 ? 0.013 * (1 - (off / 0.5) ** 2) : 0;
    const dir = new Vector3()
      .addScaledVector(side, c * r[0]! * shrink * out)
      .addScaledVector(front, z * r[1]! * shrink * out);
    const wear = n ? 0.2 * wave * (0.3 + 0.7 * t) : 0.12 * bump(c * 3, z * 3 + t * 5);
    let tone = 0.86 + wear;
    if (n) tone *= 1 - 0.22 * t * t;
    if (s.front && off > -0.1 && off < 0.005) tone *= 0.7;
    if (s.cuff && Math.abs(t - cuff) < 0.014) tone *= t < cuff ? 0.75 : 1.03;
    return {
      p: path
        .getPoint(t)
        .add(dir)
        .addScaledVector(dir.clone().normalize(), lap)
        .addScaledVector(way, beyond),
      out: dir.normalize(),
      tone,
    };
  };

  // After the outside: round the rim, and back up inside.
  const LINING = [
    { t: 1, shrink: 1, beyond: 0.008, light: 1 },
    { t: 1, shrink: 0.94, beyond: 0.004, light: 0.9 },
    { t: 0.9, shrink: 0.9, beyond: 0, light: 0.5 },
    { t: 0.75, shrink: 0.8, beyond: 0, light: 0.12 },
    { t: 0.62, shrink: 0, beyond: 0, light: 0.01 },
  ];
  const lined = s.open ? LINING : [];
  const rows = ts.length - 1 + lined.length;
  const columns = ths.length - 1;
  const g = grid(
    columns,
    rows,
    (u, v) => {
      const th = ths[Math.round(u * columns)]!;
      const row = Math.round(v * rows);
      const turn = (th - Math.PI / 2) / (2 * Math.PI);
      const t = ts[row];
      if (t !== undefined) return { ...at(t, th), uv: [turn, t * long] };
      const l = lined[row - ts.length]!;
      return { p: at(l.t, th, l.shrink, l.beyond).p, tone: l.light, uv: [turn, l.t * long] };
    },
    false,
  );
  if (s.open) {
    const tone = g.attributes.color!;
    const [own, lining] = [new Color(s.color), new Color(s.open.lining)];
    const share = [lining.r / own.r, lining.g / own.g, lining.b / own.b] as const;
    for (let i = ts.length * (columns + 1); i < tone.count; i++)
      tone.setXYZ(i, tone.getX(i) * share[0], tone.getY(i) * share[1], tone.getZ(i) * share[2]);
  }
  // The skin closes: its first and last column are one edge, with one normal.
  const normal = g.attributes.normal!;
  const [a, b] = [new Vector3(), new Vector3()];
  for (let row = 0; row <= rows; row++) {
    const [i, j] = [row * (columns + 1), row * (columns + 1) + columns];
    a.fromBufferAttribute(normal, i).add(b.fromBufferAttribute(normal, j)).normalize();
    for (const k of [i, j]) normal.setXYZ(k, a.x, a.y, a.z);
  }

  const more: BufferGeometry[] = [];
  const count = fine ? (s.front?.buttons ?? 0) : 0;
  if (count)
    more.push(
      ...buttons(
        Array.from({ length: count }, (_, i) =>
          at(path.getUtoTmapping(0.16 + (0.6 * i) / (count - 1 || 1), 0), FRONT + 0.14),
        ),
        new Color(s.color),
      ),
    );
  for (const { along, round, size } of fine ? (s.pockets ?? []) : []) {
    // It lies on the coat's own folds, a finger's breadth proud of them, its mouth uppermost.
    const t0 = path.getUtoTmapping(along, 0);
    const t1 = path.getUtoTmapping(Math.min(1, along + size[1] / long), 0);
    const r = path.getPoint(t0).distanceTo(at(t0, FRONT + round).p);
    more.push(
      grid(
        6,
        6,
        (u, v) => {
          const { p, out, tone } = at(
            t0 + (t1 - t0) * v,
            FRONT + round + ((u - 0.5) * size[0]) / r,
          );
          const rim = u === 0 || u === 1 || v === 1;
          const mouth = v < 0.2;
          return {
            p: p.addScaledVector(out, rim ? 0.001 : mouth ? 0.016 : 0.011),
            tone: tone * (rim ? 0.6 : mouth ? 1.08 : 1),
            uv: [0.25 + 0.1 * (u - 0.5), (along + v * 0.1) * long],
          };
        },
        false,
      ),
    );
  }
  for (let i = 0; i < (s.crooked?.twigs ?? 0); i++) {
    const t = 0.35 + (0.5 * (i + rng.float(0.2, 0.8))) / s.crooked!.twigs;
    const from = path.getPoint(t);
    const way = path.getTangent(t);
    const aside = new Vector3(rng.float(-1, 1), rng.float(0, 1), rng.float(-1, 1)).normalize();
    const r = 0.5 * (rings[Math.round(t * last)]!.r[0] + 0.004);
    const l = rng.float(0.16, 0.3);
    const end = from
      .clone()
      .addScaledVector(way, l * 0.7)
      .addScaledVector(aside, l * 0.7);
    const mid = from
      .clone()
      .lerp(end, 0.5)
      .addScaledVector(way, l * 0.14);
    more.push(
      loft(rng, {
        shape: 'LOFT',
        size: s.size,
        at: s.at,
        color: s.color,
        rings: [from, mid, end].map((p, k) => ({
          at: p.toArray(),
          r: [r * [1, 0.6, 0.12][k]!, r * [1, 0.6, 0.12][k]!],
        })),
      } as PlaceholderShape),
    );
  }
  if (!more.length) return g;
  const all = [g, ...more].map((m) => (m.index ? m.toNonIndexed() : m));
  const merged = mergeGeometries(all, false);
  for (const m of [g, ...more, ...all]) m.dispose();
  return merged;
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
export type OrganicShape = keyof typeof BUILDERS | 'DRAPE' | 'LOFT' | 'PANEL';

/**
 * One organic primitive, `size` metres, centred on the origin.
 */
export function buildOrganicShape(
  s: PlaceholderShape & { shape: OrganicShape },
  seed: string,
  how: Build = NEAR,
): BufferGeometry {
  const rng = createRng(`prop-shape/${s.shape}/${seed}`);
  if (s.shape === 'DRAPE') return drape(s, rng, how);
  if (s.shape === 'PANEL') return panel(s, rng, how);
  if (s.shape === 'LOFT') return loft(rng, s, how);
  return BUILDERS[s.shape](s.size, rng);
}
