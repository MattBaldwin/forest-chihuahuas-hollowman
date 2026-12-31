import { createRng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { Builder, mound, plank, sheetOf, tube } from './builder';
import { CLOTH_UV, PEG_UV, ROOM_UV } from './material';

/** The built things in the trial (#315): the lookout tower and the hollowed campsite. */
const c = (hex: string) => new Color(hex);
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

export interface SetPiece {
  /** Timber and metal: the wood material. */
  wood: BufferGeometry;
  /** Canvas and cloth. */
  cloth?: BufferGeometry;
  /** Openings that show nothing at all. */
  black?: BufferGeometry;
  /** Panes: lit at night. */
  glass?: BufferGeometry;
}

/** What the deck shows to someone right below it: its boards, the joists they lie on, two beams. */
function underside(
  b: Builder,
  top: (x: number, y: number, z: number) => Vector3,
  dark: Color,
  pale: Color,
): void {
  const rng = createRng('look-trial/tower/under');
  const tone = (k: Color, m: number) => k.clone().multiplyScalar(m * rng.float(0.75, 1.2));
  for (let i = 0; i < 15; i++) {
    const x = -3.64 + i * 0.52;
    // Only their lower faces show.
    const [k, up] = [tone(pale, 0.62), V(0, -1, 0)];
    const at = (dx: number, z: number) => b.vertex(top(x + dx, 0.05, z), up, k, dx * 2, z * 0.6);
    b.quad(at(-0.235, -3.86), at(0.235, -3.86), at(0.235, 3.86), at(-0.235, 3.86));
  }
  for (let i = 0; i < 9; i++) {
    const z = -3.7 + i * 0.925;
    plank(b, top(-3.9, -0.12, z), top(3.9, -0.12, z), 0.15, 0.28, tone(pale, 0.95));
  }
  for (const x of [-2.15, 2.15])
    plank(b, top(x, -0.42, -4), top(x, -0.42, 4), 0.32, 0.34, tone(dark, 1.15));
}

/** A fire lookout, `H` metres to its deck, its legs spread, one side sagging. */
export function tower(H = 18.2): SetPiece {
  const rng = createRng('look-trial/tower');
  const wood = new Builder();
  const black = new Builder();
  const glass = new Builder();
  const dark = c('#5b4334');
  const pale = c('#8b6a4c');
  const roofA = c('#6a4032');
  const tone = (k: Color) => k.clone().multiplyScalar(rng.float(0.85, 1.15));
  const lean = (y: number) => 0.022 * y * (y / H); // the top hangs a little to one side
  const leg = (sx: number, sz: number, y: number) => {
    const w = 3.5 - 1.35 * (y / H);
    return V(sx * w + lean(y), y, sz * w);
  };
  const sides = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  for (const [x, z] of sides) plank(wood, leg(x, z, -1.5), leg(x, z, H), 0.42, 0.42, tone(dark));
  const levels = [0.4, H * 0.27, H * 0.52, H * 0.76, H];
  for (let k = 0; k < levels.length; k++)
    for (let i = 0; i < 4; i++) {
      const [ax, az] = sides[i]!;
      const [bx, bz] = sides[(i + 1) % 4]!;
      if (k > 0)
        plank(wood, leg(ax, az, levels[k]!), leg(bx, bz, levels[k]!), 0.26, 0.3, tone(dark));
      if (k < levels.length - 1) {
        // One brace has gone from the side that faces the camp.
        if (!(i === 2 && k === 2))
          plank(wood, leg(ax, az, levels[k]!), leg(bx, bz, levels[k + 1]!), 0.2, 0.2, tone(pale));
        plank(wood, leg(bx, bz, levels[k]!), leg(ax, az, levels[k + 1]!), 0.2, 0.2, tone(pale));
      }
    }
  const top = (x: number, y: number, z: number) => V(x + lean(H), H + y, z);
  // Deck, on joists, with a rail that has lost a length.
  for (let i = 0; i < 13; i++) {
    const x = -3.6 + i * 0.6;
    plank(
      wood,
      top(x, 0.2, -3.75 - rng.float(0, 0.15)),
      top(x, 0.2, 3.75 + rng.float(0, 0.18)),
      0.55,
      0.12,
      tone(pale),
    );
  }
  // The rest of the tower keeps the tones it had when there were three more beams here.
  for (let i = 0; i < 3; i++) rng.next();
  underside(wood, top, dark, pale);
  // Black behind them, or the sky shows through every gap.
  const shut = [
    [-3.88, -3.88],
    [3.88, -3.88],
    [3.88, 3.88],
    [-3.88, 3.88],
  ].map(([x, z]) =>
    wood.vertex(top(x!, 0.1, z!), V(0, -1, 0), dark.clone().multiplyScalar(0.16), x!, z!),
  );
  wood.quad(shut[0]!, shut[1]!, shut[2]!, shut[3]!);
  wood.quad(shut[3]!, shut[2]!, shut[1]!, shut[0]!);
  for (let i = 0; i < 4; i++) {
    const [ax, az] = sides[i]!;
    const [bx, bz] = sides[(i + 1) % 4]!;
    for (let k = 0; k < 5; k++) {
      const t = k / 5;
      const x = (ax + (bx - ax) * t) * 3.6;
      const z = (az + (bz - az) * t) * 3.6;
      plank(wood, top(x, 0.2, z), top(x, 1.28, z), 0.14, 0.14, tone(dark));
    }
    const gone = i === 2;
    for (const y of [0.75, 1.24])
      plank(
        wood,
        top(ax * 3.6, y, az * 3.6),
        top(gone ? ax * 3.6 + (bx - ax) * 2.1 : bx * 3.6, gone ? y - 0.32 : y, bz * 3.6),
        0.13,
        0.11,
        tone(pale),
      );
  }
  // The cab: boarded to the sill, windows all round, a wide hipped roof with a broken corner.
  const W = 2.3;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = sides[i]!;
    const [bx, bz] = sides[(i + 1) % 4]!;
    plank(wood, top(ax * W, 0.2, az * W), top(ax * W, 3.1, az * W), 0.24, 0.24, tone(dark));
    for (let k = 0; k < 8; k++) {
      const t = (k + 0.5) / 8;
      const x = (ax + (bx - ax) * t) * W;
      const z = (az + (bz - az) * t) * W;
      plank(
        wood,
        top(x, 0.2, z),
        top(x, 1.18 + rng.float(-0.03, 0.03), z),
        0.54,
        0.08,
        tone(pale),
        V(az + bz, 0, -(ax + bx))
          .normalize()
          .cross(V(0, 1, 0)),
      );
    }
    for (const y of [1.2, 2.98])
      plank(
        wood,
        top(ax * W * 1.03, y, az * W * 1.03),
        top(bx * W * 1.03, y, bz * W * 1.03),
        0.18,
        0.16,
        tone(dark),
      );
    for (const t of [0.333, 0.666]) {
      const x = (ax + (bx - ax) * t) * W;
      const z = (az + (bz - az) * t) * W;
      plank(wood, top(x, 1.2, z), top(x, 3, z), 0.11, 0.11, tone(dark));
    }
    const n = V((ax + bx) / 2, 0, (az + bz) / 2).normalize();
    for (let k = 0; k < 3; k++) {
      const p = (t: number, y: number) =>
        top((ax + (bx - ax) * t) * W * 0.97, y, (az + (bz - az) * t) * W * 0.97);
      const [t0, t1] = [k / 3, (k + 1) / 3];
      // Every pane is dead black but the one that looks down the trail.
      const b = i === 2 && k === 1 ? glass : black;
      const white = c('#ffffff');
      const id = [p(t0, 1.2), p(t1, 1.2), p(t1, 3), p(t0, 3)].map((q, j) =>
        b.vertex(q, n, white, j % 3 ? 1 : 0, j > 1 ? 1 : 0),
      );
      b.quad(id[0]!, id[3]!, id[2]!, id[1]!);
    }
  }
  const eave = 3.35;
  const peak = top(0, 5.1, 0);
  for (let i = 0; i < 4; i++) {
    const [ax, az] = sides[i]!;
    const [bx, bz] = sides[(i + 1) % 4]!;
    const rows = 9;
    for (let r = 0; r < rows; r++) {
      const f0 = r / rows;
      const f1 = (r + 1.25) / rows;
      const at = (t: number, f: number, lift: number) => {
        const w = eave * (1 - f);
        return V(
          (ax + (bx - ax) * t) * w + lean(H),
          H + 2.95 + (peak.y - H - 2.95) * (f + 0.12 * Math.sin(Math.PI * f)) + lift,
          (az + (bz - az) * t) * w,
        );
      };
      const cols = Math.max(2, Math.round(12 * (1 - f0)));
      for (let k = 0; k < cols; k++) {
        if (i === 2 && r < 2 && k >= cols - 2 - (1 - r)) continue; // lost shingles
        const t0 = k / cols;
        const t1 = (k + 0.94) / cols;
        const kk = roofA.clone().multiplyScalar(rng.float(0.92, 1.08) * (1 - 0.03 * r));
        const a = at(t0, f0, 0.07 + rng.float(0, 0.05));
        const b0 = at(t1, f0, 0.07 + rng.float(0, 0.05));
        const d = at(Math.min(1, t1), Math.min(1, f1), 0);
        const e = at(t0, Math.min(1, f1), 0);
        const n = V().crossVectors(V().subVectors(b0, a), V().subVectors(e, a)).normalize();
        if (n.y < 0) n.negate();
        const id = [a, b0, d, e].map((q) => wood.vertex(q, n, kk, q.x, q.y));
        wood.quad(id[0]!, id[1]!, id[2]!, id[3]!);
        wood.quad(id[3]!, id[2]!, id[1]!, id[0]!);
      }
    }
  }
  // Boarded underneath: from the ground the shingles' backs showed, with sky between them.
  // Dark, both here and below the deck: as pale as the walls, the eaves looked like a wall that
  // slants and the joists like striped awnings.
  const under = dark.clone().multiplyScalar(0.16);
  const foot = sides.map(([x, z]) => top(x * eave * 0.97, 2.93, z * eave * 0.97));
  const tip = V(peak.x, peak.y - 0.12, 0);
  for (let i = 0; i < 4; i++) {
    const [p, q] = [foot[i]!, foot[(i + 1) % 4]!];
    const n = V((p.x + q.x) / 2 - peak.x, 1.2, (p.z + q.z) / 2).normalize();
    const id = [p, q, tip].map((at) => wood.vertex(at, n, under, at.x, at.y));
    wood.index.push(id[0]!, id[1]!, id[2]!, id[2]!, id[1]!, id[0]!);
  }
  const deck = foot.map((at) => wood.vertex(at, V(0, -1, 0), under, at.x, at.z));
  wood.quad(deck[0]!, deck[1]!, deck[2]!, deck[3]!);
  wood.quad(deck[3]!, deck[2]!, deck[1]!, deck[0]!);
  plank(wood, top(-W - 1, 2.93, -W - 1), top(W + 1, 2.93, -W - 1), 0.16, 0.2, tone(dark));
  plank(wood, top(-W - 1, 2.93, W + 1), top(W + 1, 2.93, W + 1), 0.16, 0.2, tone(dark));
  plank(wood, top(-W - 1, 2.93, -W - 1), top(-W - 1, 2.93, W + 1), 0.16, 0.2, tone(dark));
  plank(wood, top(W + 1, 2.93, -W - 1), top(W + 1, 2.93, W + 1), 0.16, 0.2, tone(dark));
  tube(
    wood,
    [0, 1].map((t) => ({
      at: V(peak.x, peak.y - 0.1 + t * 2.4, 0),
      radius: 0.06 * (1 - 0.6 * t),
      color: dark,
    })),
    6,
  );
  // Stairs: two flights up the camp side.
  for (const [y0, y1, x0, x1] of [
    [0, H * 0.5, 3.1, -2.6],
    [H * 0.5, H, -2.6, 2.4],
  ] as const) {
    for (const z of [3.75, 4.6])
      plank(wood, V(x0 + lean(y0), y0, z), V(x1 + lean(y1), y1 + 0.1, z), 0.12, 0.3, tone(dark));
    const steps = 16;
    for (let k = 0; k <= steps; k++) {
      if (k === 9 && y0 > 0) continue;
      const t = k / steps;
      const x = x0 + (x1 - x0) * t + lean(y0 + (y1 - y0) * t);
      const y = y0 + (y1 - y0) * t;
      plank(wood, V(x, y, 3.7), V(x, y, 4.65), 0.36, 0.08, tone(pale));
    }
  }
  // Someone stands at the lit window: a dark shape by day, a silhouette at night. Head and shoulders
  // clear the rail even from the foot of the trail; the head is bent a little to one side.
  const pane = top(0, 1.2, W * 0.97 + 0.03);
  const shape = [
    [0, 0.24],
    [0.35, 0.22],
    [0.6, 0.265],
    [0.78, 0.31],
    [0.88, 0.315],
    [0.95, 0.285],
    [1, 0.215],
    [1.04, 0.14],
    [1.08, 0.095],
    [1.12, 0.086],
    [1.16, 0.1],
    [1.23, 0.122],
    [1.31, 0.135],
    [1.39, 0.128],
    [1.45, 0.1],
    [1.5, 0.05],
  ] as const;
  const inky = c('#ffffff');
  const front = V(0, 0, 1);
  const ids = shape.map(([y, w]) => {
    const bent = 0.01 + 0.09 * Math.max(0, y - 1);
    // One shoulder hangs lower than the other.
    const drop = y > 0.7 && y < 1.02 ? 0.03 : 0;
    return [-1, 1].map((s) =>
      black.vertex(
        V(pane.x + s * w + bent, pane.y + y - (s > 0 ? drop : 0), pane.z),
        front,
        inky,
        0,
        0,
      ),
    );
  });
  for (let k = 0; k < ids.length - 1; k++)
    black.quad(ids[k]![0]!, ids[k]![1]!, ids[k + 1]![1]!, ids[k + 1]![0]!);
  return { wood: wood.geometry(), black: black.geometry(), glass: glass.geometry() };
}

/**
 * An A-frame tent left open: canvas drawn tight from a rope ridge to five pegs a side, hanging a
 * little between them; both door flaps tied back; lined inside, down to the back wall, with a
 * ground sheet and two sleeping bags. `coarse` is for far off and for its shadow. `dye` runs from the cloth in shade to the sun-bleached ridge.
 */
export function tent(
  deep = '#8a3a26',
  lit = '#cf6a42',
  liner = '#7a3a28',
  /** 1: the same to the eye from 14 m on, in a sixth of the triangles. 2: for its shadow and far off. */
  less: 0 | 1 | 2 = 0,
): SetPiece {
  const coarse = less > 0;
  const bare = less > 1;
  const cloth = new Builder();
  const wood = new Builder();
  const [low, high] = [c(deep), c(lit)];
  const L = 2.5; // half length
  const W = 1.45;
  const H = 1.85;
  const PEGS = 4;
  const flat = () => [CLOTH_UV, CLOTH_UV] as const;
  const indoors = () => [ROOM_UV, ROOM_UV] as const;
  const shade = (v: number) => low.clone().lerp(high, (1 - v) ** 1.4 * 0.85 + 0.15);
  const sheet = (s: number, u: number, v: number, lift = 0): Vector3 => {
    const sag = 0.16 * Math.sin(Math.PI * u);
    const between = Math.sin(u * Math.PI * PEGS) ** 2;
    // The whole side hangs in a little, and a little more between the pegs.
    const belly = Math.sin(Math.PI * v) * (0.07 + 0.05 * Math.sin(Math.PI * u) + 0.05 * between);
    const x = s * (W * v - belly * 0.8 - 0.07 * between * v ** 3 + lift);
    const y = (H - sag) * (1 - v) - belly * 0.5 + 0.012 + 0.022 * between * v ** 5 + lift * 0.6;
    return V(x, Math.max(0.012, y), L * (1 - 2 * u));
  };
  for (const s of [-1, 1])
    sheetOf(
      cloth,
      // Enough across for the curve of the hem between two pegs.
      bare ? 16 : coarse ? 24 : 32,
      bare ? 4 : coarse ? 5 : 12,
      (u, v) => sheet(s, s > 0 ? u : 1 - u, 1 - v),
      (_, v) => shade(1 - v),
      (u, v) => [PEG_UV + (s > 0 ? u : 1 - u) * PEGS, 1 - v],
    );
  // The back wall, from outside.
  const wall = (z: number, lift: number) => (u: number, v: number) => {
    const at = sheet(1, (1 - z / L) / 2, 1 - 0.97 * v, lift);
    return V(Math.max(0.004, at.x) * (2 * u - 1), at.y, z);
  };
  sheetOf(
    cloth,
    4,
    6,
    (u, v) => wall(-L, 0)(1 - u, v),
    (_, v) => shade(1 - v * 0.7),
    (u, v) => [PEG_UV + 2 * u, 1 - v],
  );
  // Mended once: a square of other cloth, sewn on by hand.
  const rng = createRng(`tent/${deep}`);
  const mended = rng.next() < 0.5 ? -1 : 1;
  const [pu, pv] = [rng.float(0.3, 0.62), rng.float(0.45, 0.6)];
  const patch = (u: number, v: number, lift = 0.006) =>
    sheet(mended, pu + 0.075 * u + 0.008 * v, pv + 0.2 * v - 0.015 * u, lift);
  if (!bare) {
    const other = low.clone().lerp(c('#8d8468'), 0.6);
    sheetOf(
      cloth,
      coarse ? 2 : 4,
      coarse ? 2 : 4,
      (u, v) => patch(mended > 0 ? u : 1 - u, 1 - v),
      () => other,
      flat,
    );
    const sides = [
      (t: number, d: number) => patch(t, d, 0.009),
      (t: number, d: number) => patch(t, 1 - d, 0.009),
      (t: number, d: number) => patch(d, t, 0.009),
      (t: number, d: number) => patch(1 - d, t, 0.009),
    ];
    for (const at of sides)
      for (let i = 0; i < 7 && !coarse; i++)
        tube(
          wood,
          [-0.06, 0.1].map((d) => ({
            at: at((i + 0.5) / 7, d),
            radius: 0.0035,
            color: c('#c9b58c'),
          })),
          3,
        );
  }
  // Door flaps, gathered by a tie at the height of a hand.
  const flap = (s: number, u: number, v: number, tie: number) => {
    const edge = sheet(s, 0, v);
    const pinch = 1 - 0.72 * Math.exp(-(((v - tie) / 0.13) ** 2));
    const wide = (0.05 + 0.36 * Math.min(1, v * 2.2)) * pinch;
    const pleat = 0.035 * Math.sin(u * Math.PI * 5) * Math.min(1, v * 4) * (0.45 + 0.55 * pinch);
    return V(
      edge.x - s * wide * u,
      edge.y + 0.004,
      L + 0.035 + 0.05 * Math.sin(Math.PI * u) + pleat,
    );
  };
  const TIES = [
    [-1, 0.6],
    [1, 0.52],
  ] as const;
  for (const [s, tie] of TIES)
    sheetOf(
      cloth,
      bare ? 2 : coarse ? 5 : 10,
      bare ? 7 : coarse ? 15 : 26,
      (u, v) => flap(s, s > 0 ? 1 - u : u, 1 - v, tie),
      (_, v) => shade(1 - 0.6 * v),
      flat,
    );
  // Cloth has an edge: a rolled hem all round, and a sleeve over the ridge rope.
  const line = (n: number, at: (t: number) => Vector3) =>
    Array.from({ length: n + 1 }, (_, i) => at(i / n));
  const roll = (points: Vector3[], radius: number, k: Color, sides = 5) => {
    if (bare) return;
    const from = cloth.count;
    tube(
      cloth,
      points.map((at) => ({ at, radius, color: k })),
      coarse ? 3 : sides,
    );
    for (let i = from; i < cloth.count; i++) cloth.uv[i * 2] = cloth.uv[i * 2 + 1] = CLOTH_UV;
  };
  const hem = low.clone().multiplyScalar(0.78);
  roll(
    line(coarse ? 8 : 12, (t) =>
      sheet(1, t, 0)
        .setX(0)
        .add(V(0, 0.004, 0)),
    ),
    0.03,
    high.clone().multiplyScalar(0.94),
    7,
  );
  for (const [s, tie] of TIES) {
    roll(
      line(coarse ? 24 : 32, (t) => sheet(s, t, 1)),
      0.013,
      hem,
    );
    for (const u of [0, 1])
      roll(
        line(coarse ? 5 : 20, (t) => sheet(s, u, t)),
        0.015,
        hem,
      );
    // Double seams, raised.
    for (const u of [0.25, 0.5, 0.75])
      for (const d of coarse ? [0] : [-0.0035, 0.0035])
        roll(
          line(coarse ? 5 : 10, (t) => sheet(s, u + d, t, 0.003)),
          coarse ? 0.011 : 0.0075,
          low.clone().lerp(high, 0.3),
          4,
        );
    roll(
      line(coarse ? 15 : 40, (t) => flap(s, 1, t, tie)),
      0.012,
      hem,
    );
    if (bare) continue;
    // The tie goes round the gathered flap, twice, and hangs down from its knot.
    const [a, z] = [flap(s, 0, tie, tie), flap(s, 1, tie, tie)];
    const mid = a.clone().add(z).multiplyScalar(0.5);
    // Closed at its ends, or a cut end shows as an empty ring.
    const cord = (points: Vector3[], radius = 0.008) =>
      tube(
        wood,
        [points[0]!, ...points, points.at(-1)!].map((at, i) => ({
          at: i === 0 || i > points.length ? at.clone().add(V(0, i ? -0.002 : 0.002, 0)) : at,
          radius: i === 0 || i > points.length ? 0.0004 : radius,
          color: c('#c9b58c'),
        })),
        coarse ? 3 : 6,
      );
    cord(
      line(coarse ? 14 : 28, (t) =>
        V(
          mid.x + Math.cos(t * 12.566) * 0.074,
          mid.y + 0.018 * (t - 0.5) + 0.008 * Math.sin(t * 12.566),
          mid.z + 0.012 + Math.sin(t * 12.566) * 0.062,
        ),
      ),
    );
    const knot = V(mid.x + 0.02 * s, mid.y, mid.z + 0.078);
    for (const d of [-1, 1]) {
      cord(
        line(coarse ? 2 : 6, (t) =>
          V(
            knot.x + d * (0.008 + 0.03 * Math.sin(t * 2)),
            knot.y - t * (0.13 + 0.03 * d),
            knot.z + 0.012 * Math.sin(t * 3),
          ),
        ),
        0.006,
      );
      // One loop of the bow each side.
      cord(
        line(coarse ? 5 : 12, (t) =>
          V(
            knot.x + d * 0.055 * Math.sin(Math.PI * t),
            knot.y + 0.022 * Math.sin(2 * Math.PI * t) - 0.02 * Math.sin(Math.PI * t),
            knot.z + 0.008,
          ),
        ),
        0.006,
      );
    }
  }
  // Lined inside. Little light gets in at the mouth and some comes through the cloth, most of it
  // high up: every part can be made out, and only the far corners go dark.
  const dim = c(liner);
  const glow = (depth: number, up: number) =>
    dim
      .clone()
      .multiplyScalar((3.6 - 1.7 * depth) * (0.62 + 0.55 * up) * (1 - 0.3 * depth * (1 - up)));
  const back = -L + 0.12;
  const front = L - 0.02;
  const deepAt = (z: number) => (front - z) / (front - back);
  for (const s of [-1, 1])
    sheetOf(
      wood,
      8,
      6,
      (u, v) => {
        const z = front + (back - front) * (s < 0 ? u : 1 - u);
        return sheet(s, (1 - z / L) / 2, 1 - 0.96 * v, -0.045);
      },
      (u, v) => glow(s < 0 ? u : 1 - u, v),
      indoors,
    );
  sheetOf(
    wood,
    6,
    6,
    wall(back, -0.045),
    (u, v) => glow(1, v).multiplyScalar(1.1 - 0.5 * Math.abs(2 * u - 1)),
    indoors,
  );
  if (!coarse) {
    // The seams of the panels, seen from inside.
    const seam = dim.clone().multiplyScalar(0.75);
    const lines = [
      ...[-1, 1].flatMap((s) =>
        [0.25, 0.5, 0.75].map((u) => line(8, (t) => sheet(s, u, 0.04 + 0.92 * t, -0.052))),
      ),
      line(6, (t) => wall(back + 0.008, -0.045)(0.5, 1 - t)),
    ];
    for (const points of lines) {
      const from = wood.count;
      tube(
        wood,
        points.map((at) => ({ at, radius: 0.011, color: seam })),
        4,
      );
      for (let i = from; i < wood.count; i++) wood.uv[i * 2] = wood.uv[i * 2 + 1] = ROOM_UV;
    }
  }
  // Two people slept here, and neither made the bed: where each bag lies, how it is turned.
  const BAGS = [
    { x: -0.56, z: L - 0.5, turn: 0.13, k: '#b08a4c', open: true },
    { x: 0.44, z: L - 0.72, turn: -0.2, k: '#62748a', open: false },
  ] as const;
  /** How dark the floor is: right up against a bag no light gets in. */
  const contact = (x: number, z: number) => {
    let d = 1;
    for (const o of BAGS) {
      const along = Math.min(1.75, Math.max(0, (o.z - z) / Math.cos(o.turn)));
      const mid = o.x + along * Math.sin(o.turn);
      const past = Math.max(0, o.z - 1.75 - z, z - o.z);
      d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - mid) - 0.29), past) / 0.16);
    }
    return 0.34 + 0.66 * Math.min(1, d);
  };
  // The ground sheet turns up at its edges, like a tray.
  const [nx, nz] = coarse ? [6, 6] : [20, 20];
  const floor = c('#86603f');
  const lay = (u: number, v: number) => {
    const x = 2 * u - 1;
    const z = front - 0.03 + (back + 0.03 - front + 0.03) * v;
    const lip = Math.max(
      0.1 * Math.max(0, (Math.abs(x) - 0.86) / 0.14),
      0.06 * Math.exp(-(((front - 0.09 - z) / 0.05) ** 2)),
      0.1 * Math.max(0, 1 - (z - back) / 0.14),
    );
    // Nobody pulled its front edge straight.
    const loose = Math.max(0, 1 - (front - z) / 0.4);
    const y = 0.035 + lip + 0.012 * loose * Math.sin(x * 9);
    // Inside the lining at its own height, and at the slackest place near by.
    const v1 = Math.min(1, 1 - y / H);
    const wide = Math.min(
      ...[-0.03, 0, 0.03].map((d) => {
        const w = Math.min(1, Math.max(0, (1 - z / L) / 2 + d));
        return sheet(1, w, v1, -0.045).x;
      }),
    );
    return V(
      x * Math.min(W * 0.9, wide - 0.035),
      y,
      z - 0.05 * loose * (0.5 + 0.5 * Math.sin(x * 5 + 1)),
    );
  };
  sheetOf(
    wood,
    nx!,
    nz!,
    lay,
    (u, v) => {
      const p = lay(u, v);
      // Creased where it was folded up, and trodden pale in the middle.
      const crease = (q: number) => 0.2 * Math.exp(-(((q - Math.round(q)) / 0.07) ** 2));
      const worn = 1 - crease(p.x * 1.6 + 0.3) - crease(p.z * 1.5) + 0.12 * Math.cos(p.x * 2.2);
      return floor
        .clone()
        .multiplyScalar((1.7 - 1.1 * v) * (coarse ? 0.7 : worn * contact(p.x, p.z)));
    },
    indoors,
  );
  const cosy = (z: number) => 1.25 - 0.55 * deepAt(z);
  for (const o of bare ? [] : BAGS)
    sleepingBag(wood, V(o.x, 0.04, o.z), o.turn, c(o.k), o.open, cosy, coarse);
  const pole = c('#a5835a');
  const rope = c('#c9b58c');
  for (const z of [L + 0.05, -L - 0.05]) {
    const sign = Math.sign(z);
    // A trimmed sapling, a little crooked, lashed where the ridge rope crosses it.
    tube(
      wood,
      [-0.35, 0.4, 1.1, H + 0.02, H + 0.15].map((y, i) => ({
        at: V([0, 0.012, -0.01, 0, 0.004][i]!, y, z),
        radius: [0.036, 0.034, 0.031, 0.029, 0.024][i]!,
        color: pole.clone().multiplyScalar([0.55, 0.95, 1, 1, 1.15][i]!),
      })),
      coarse ? 5 : 9,
    );
    for (let i = 0; i < 4 && !coarse; i++)
      tube(
        wood,
        line(8, (t) =>
          V(
            Math.cos(t * 6.283) * 0.037,
            H + 0.035 + i * 0.017 + 0.006 * Math.sin(t * 6.283),
            z + Math.sin(t * 6.283) * 0.037,
          ),
        ).map((at) => ({ at, radius: 0.009, color: rope })),
        4,
      );
    if (!coarse) mound(wood, V(0, 0, z), 0.13, c('#5e4a30'), c('#77603d'), 4);
    if (bare) continue;
    // Off to the side, out of the way of anyone coming in.
    tube(
      wood,
      [V(0, H + 0.05, z), V(1.25, 0.02, z + sign * 1.35)].map((at) => ({
        at,
        radius: 0.0065,
        color: rope,
      })),
      coarse ? 3 : 4,
    );
  }
  for (const s of [-1, 1])
    for (let i = 0; i <= PEGS && !coarse; i++) {
      const at = sheet(s, i / PEGS, 1);
      tube(
        wood,
        [V(at.x - s * 0.03, 0.1, at.z), V(at.x + s * 0.05, -0.1, at.z)].map((p) => ({
          at: p,
          radius: 0.014,
          color: pole,
        })),
        5,
      );
    }
  return { wood: wood.geometry(), cloth: cloth.geometry() };
}

/**
 * A sleeping bag laid flat, its head at `at` and its foot 1.8 m further in: quilted across, a zip
 * down its edge, a pillow, and the top turned back on its lining: a strip of it, or a whole corner.
 */
function sleepingBag(
  b: Builder,
  at: Vector3,
  turn: number,
  dye: Color,
  open: boolean,
  light: (z: number) => number,
  coarse = false,
): void {
  const LONG = 1.8;
  const lining = dye.clone().lerp(c('#d8b98c'), 0.55);
  const room = () => [ROOM_UV, ROOM_UV] as const;
  const place = (x: number, y: number, along: number) =>
    V(
      at.x + x * Math.cos(turn) + along * Math.sin(turn),
      at.y + y,
      at.z - along * Math.cos(turn) + x * Math.sin(turn),
    );
  const lit = (k: Color, along: number) => k.multiplyScalar(light(place(0, 0, along).z));
  const half = (t: number) => 0.33 - 0.09 * t ** 2 - 1.1 * Math.max(0, t - 0.9) ** 1.5;
  // The quilting is uneven: seams wander, and the down has slipped about between them.
  const seams = (x: number, t: number) =>
    t * 7.3 + 0.12 * Math.sin(t * 11 + 1) + 0.1 * x * Math.sin(t * 5);
  const plump = (x: number, t: number) => Math.abs(Math.sin(Math.PI * seams(x, t))) ** 0.6;
  const puff = (x: number, t: number) => {
    const full = 0.85 + 0.2 * Math.sin(Math.floor(seams(x, t)) * 2.4 + 1 + x * 1.5);
    const round = Math.max(0, 1 - Math.abs(x) ** 2.4) ** 0.5;
    return 0.17 * round * (0.6 + 0.4 * plump(x, t)) * full * Math.min(1, (1 - t) * 8) ** 0.5;
  };
  /** Where the cover begins: straight across, or cut back from one corner. */
  const from = (x: number) => (open ? 0.2 + 0.2 * Math.max(0, x + 0.25) : 0.2);
  const sheet = (
    rows: number,
    spot: (x: number, v: number) => Vector3,
    k: (x: number, v: number) => Color,
  ) =>
    sheetOf(
      b,
      coarse ? 4 : 12,
      coarse ? Math.ceil(rows / 5) : rows,
      (u, v) => spot(2 * u - 1, v),
      (u, v) => k(2 * u - 1, v),
      room,
    );
  const cover = (x: number, v: number) => from(x) + (1 - from(x)) * v;
  sheet(
    34,
    (x, v) => {
      const t = cover(x, v);
      return place(x * half(t), puff(x, t), t * LONG);
    },
    (x, v) => {
      const t = cover(x, v);
      return lit(
        dye.clone().multiplyScalar((0.5 + 0.5 * plump(x, t)) * (1 - 0.45 * Math.abs(x) ** 4)),
        t * LONG,
      );
    },
  );
  // The half one lies on, padded and round at the head, its lining showing up to the cover.
  sheet(
    12,
    (x, v) => {
      const t = (from(x) + 0.04) * v;
      const round = Math.sqrt(1 - (1 - Math.min(1, v * 2.2 + 0.02)) ** 2);
      const pad = 0.055 * Math.max(0, 1 - x ** 6) ** 0.5 * round ** 0.7;
      return place(
        x * half(t) * (0.72 + 0.28 * round),
        pad + 0.008 * Math.sin(v * 9 + x * 3) * round,
        (t + 0.03 * x * x * (1 - v)) * LONG,
      );
    },
    (x, v) => {
      const rim = Math.max(Math.abs(x) ** 5, Math.max(0, 1 - v * 7));
      return lit(
        lining
          .clone()
          .multiplyScalar(0.72 - 0.25 * v)
          .lerp(dye.clone().multiplyScalar(0.45), rim),
        v * 0.4,
      );
    },
  );
  // The turned-back edge: a soft roll that lies on the cover, broad where the corner is folded.
  sheet(
    6,
    (x, v) => {
      const wide = open ? 0.07 + 0.14 * Math.max(0, x + 0.25) : 0.1;
      const t = from(x) + wide * v;
      const over =
        Math.max(puff(x, t), 0.1 * Math.max(0, 1 - Math.abs(x) ** 2.4) ** 0.5) +
        0.022 +
        0.03 * Math.sin(Math.PI * Math.min(1, v * 1.25 + 0.05));
      return place(
        x * half(t) * 0.99,
        v === 0 ? 0.062 * Math.max(0, 1 - x ** 6) ** 0.5 : over,
        t * LONG,
      );
    },
    (x, v) =>
      lit(
        lining.clone().multiplyScalar(0.7 + 0.35 * Math.sin(Math.PI * v) - 0.1 * Math.abs(x)),
        0.4,
      ),
  );
  // A pillow, dented where a head lay.
  sheet(
    10,
    (x, v) => {
      const y = 2 * v - 1;
      const edge = Math.max(0, (1 - Math.abs(x) ** 3) * (1 - Math.abs(y) ** 3)) ** 0.55;
      const dent = 0.045 * Math.exp(-((x - 0.1) ** 2 + y ** 2) * 5);
      const w = 0.23 * (1 - 0.06 * y * y);
      return place(x * w + 0.03, 0.04 + 0.12 * edge - dent, 0.17 + y * 0.14 * (1 - 0.08 * x * x));
    },
    (x, v) =>
      lit(
        c('#a79a80').multiplyScalar(
          0.62 + 0.34 * (1 - Math.max(Math.abs(x), Math.abs(2 * v - 1)) ** 3),
        ),
        0.2,
      ),
  );
  // The zip runs down the edge itself, half sunk between the two halves.
  const zip = Array.from({ length: 15 }, (_, i) => {
    const t = from(1) + (i / 14) * (0.93 - from(1));
    return place(half(t) * 0.985, 0.034 + 0.008 * plump(1, t), t * LONG);
  });
  const first = b.count;
  tube(
    b,
    zip.map((p) => ({
      at: p,
      radius: 0.007,
      color: dye.clone().multiplyScalar(0.42 * light(p.z)),
    })),
    4,
  );
  for (let i = first; i < b.count; i++) b.uv[i * 2] = b.uv[i * 2 + 1] = ROOM_UV;
}

/** What the camp chairs are covered in: faded and dirty, or it glares under a lantern. */
export const CANVAS = '#a3977a';
/**
 * A folding camp chair, facing +Z: canvas slung between rails, sewn down the middle, slack and
 * stained from years outside. With someone in it (`taken`) it hangs under them.
 */
export function chair(canvasColor: string, taken = false): SetPiece {
  const wood = new Builder();
  const cloth = new Builder();
  const rng = createRng(`chair/${taken}`);
  const metal = c('#8d6a48');
  const worn = metal.clone().multiplyScalar(0.8);
  /** Closed at both ends: they stick out past what they hold, some at eye level. */
  const rod = (a: Vector3, b: Vector3, r = 0.026) => {
    const sides = 7;
    const first = wood.count;
    tube(
      wood,
      [a, b].map((at) => ({ at, radius: r, color: metal })),
      sides,
    );
    const along = b.clone().sub(a).normalize();
    for (const end of [0, 1]) {
      const rim = Array.from({ length: sides }, (_, i) => {
        const at = V().fromArray(wood.position, (first + end * (sides + 1) + i) * 3);
        return wood.vertex(at, along.clone().multiplyScalar(end * 2 - 1), worn, 0, 0);
      });
      for (let i = 1; i < sides - 1; i++)
        wood.index.push(rim[0]!, rim[end ? i : i + 1]!, rim[end ? i + 1 : i]!);
    }
  };
  // The seat's edge from front to back: height by z. It stops short of the sitter's calves.
  const EDGE = [
    [0.232, 0.442],
    [0.1, 0.42],
    [-0.08, 0.39],
    [-0.22, 0.38],
  ] as const;
  const RAIL = 0.262;
  for (const s of [-1, 1]) {
    rod(V(s * 0.29, 0, 0.26), V(s * 0.27, 0.62, -0.24));
    rod(V(s * 0.29, 0, -0.28), V(s * 0.27, 0.44, 0.27));
    rod(V(s * 0.27, 0.36, -0.22), V(s * 0.28, 0.98, -0.42));
    rod(V(s * 0.28, 0.62, -0.28), V(s * 0.28, 0.63, 0.27), 0.034);
    rod(V(s * 0.28, 0.42, 0.27), V(s * 0.28, 0.63, 0.25));
    // The canvas is wrapped round these, corners and all.
    tube(
      wood,
      [[0.262, 0.447] as const, ...EDGE, [-0.25, 0.38] as const].map(([z, y]) => ({
        at: V(s * RAIL, y, z),
        radius: 0.019,
        color: metal,
      })),
      6,
    );
  }
  rod(V(-0.31, 0.985, -0.425), V(0.31, 0.985, -0.425), 0.03);
  rod(V(-0.29, 0.03, 0.26), V(0.29, 0.03, 0.26));
  rod(V(-0.29, 0.03, -0.28), V(0.29, 0.03, -0.28));
  // Where rain stood and rust ran: soft blotches with a darker rim, in the sheet's own measure.
  const blots = Array.from({ length: 9 }, () => ({
    x: rng.float(-1, 1),
    y: rng.float(0, 2),
    r: rng.float(0.16, 0.42),
    k: rng.float(0.35, 1),
  }));
  const clean = c(canvasColor);
  const stain = clean.clone().multiply(c('#b58f62'));
  const canvas = (x: number, y: number, foul: number) => {
    let much = foul;
    for (const q of blots) {
      const d = Math.hypot(x - q.x, (y - q.y) * 1.2) / q.r;
      much += q.k * (0.4 * Math.exp(-d * d * 1.6) + 0.35 * Math.exp(-(((d - 1) / 0.2) ** 2)));
    }
    return clean
      .clone()
      .lerp(stain, Math.min(1, much))
      .multiplyScalar(0.86 + 0.2 * x * x);
  };
  const height = (z: number) => {
    const k = EDGE.findIndex(([at], i) => i > 0 && at <= z + 1e-6);
    const [[z0, y0], [z1, y1]] = [EDGE[k - 1]!, EDGE[k]!];
    return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
  };
  // Three pegs across: a seam down the middle, folds from its ends and the corners (`PEG_UV`).
  sheetOf(
    cloth,
    12,
    7,
    (u, v) => {
      const z = -0.22 + (EDGE[0][0] + 0.22) * v;
      const x = 2 * u - 1;
      const back = Math.min(1, 0.3 + (0.7 * (z + 0.22)) / 0.08);
      // Pressed down evenly under a sitter, and steep at the rails; empty, it only sags.
      const dip = taken
        ? 0.068 * (1 - Math.abs(x) ** 7) * back
        : 0.05 * (1 - x * x) * (0.45 + 0.55 * Math.sin(Math.PI * v)) + 0.006 * Math.sin(x * 5 + 1);
      return V(RAIL * x, height(z) - dip, z);
    },
    (u, v) => canvas(2 * u - 1, 1 + v, 0.1 + 0.3 * (1 - Math.abs(v - 0.5) * 2)),
    (u, v) => [PEG_UV + 2 * u, v],
  );
  // Weighed down it hangs past the seat's edge: through the slot between them the sitter's clothes showed.
  const BACK = [
    taken ? V(0, 0.345, -0.23) : V(0, 0.4, -0.23),
    V(0, 0.58, -0.285),
    V(0, 0.78, -0.355),
    V(0, 0.98, -0.42),
  ];
  sheetOf(
    cloth,
    10,
    9,
    (u, v) => {
      const x = 1 - 2 * u;
      const t = Math.min(2.999, (1 - v) * 3);
      const at = BACK[Math.floor(t)]!.clone().lerp(BACK[Math.floor(t) + 1]!, t % 1);
      // Slack: lowest and deepest in the middle, a little lower on one side; leant on, more so.
      const slack = (1 - x * x) * Math.sin(Math.PI * (0.12 + 0.8 * v));
      at.x = 0.275 * x;
      at.y -= 0.05 * slack * (1 + 0.35 * x);
      at.z -= (taken ? 0.062 : 0.042) * slack + (taken ? 0.03 * (1 - x ** 4) * v * v : 0);
      return at;
    },
    (u, v) => canvas(1 - 2 * u, v, 0.55 * Math.max(0, v - 0.55)),
    (u, v) => [PEG_UV + 2 * u, v],
  );
  return { wood: wood.geometry(), cloth: cloth.geometry() };
}

/**
 * A tree that came down by itself, along x: a flare with the stubs of its roots at one end, torn
 * off and hollow at the other, moss where the rain stays. Its bark closes round it without a seam.
 */
export function windfall(length: number, radius: number, seed: string, plain = false) {
  const rng = createRng(seed);
  const b = new Builder(plain);
  const bark = c('#7d6952');
  const moss = c('#6d8a3c');
  const rot = c('#3a2a1c');
  const sides = plain ? 7 : 16;
  // Where along it, and how thick there: the flare, the even stem, the break.
  const shape: [number, number][] = plain
    ? [
        [-0.5, 1.22],
        [-0.36, 1.02],
        [0.5, 0.78],
      ]
    : [
        [-0.5, 1.34],
        [-0.45, 1.16],
        [-0.37, 1.04],
        [-0.22, 1],
        [-0.05, 1.03],
        [0.12, 0.96],
        [0.28, 0.98],
        [0.41, 0.9],
        [0.5, 0.8],
      ];
  tube(
    b,
    shape.map(([t, r]) => ({
      at: V(t * length, radius * 0.82 + 0.035 * Math.sin(t * 7), 0.06 * Math.sin(t * 5)),
      radius: radius * r,
      color: bark,
    })),
    sides,
    (a, k) =>
      1 +
      0.045 * Math.sin(a * 3 + 1) +
      0.025 * Math.sin(a * 7) +
      (k < 2 ? (0.2 - 0.12 * k) * Math.max(0, Math.sin(a * 4 + 0.6)) : 0),
    WINDFALL_TILES,
  );
  const ring = sides + 1;
  for (let i = 0; i < b.count; i++) {
    // The bark's own scale along it, as much finer as it is round it.
    b.uv[i * 2 + 1]! *= 1.7;
    const [x, y, z] = [b.position[i * 3]!, b.position[i * 3 + 1]!, b.position[i * 3 + 2]!];
    // Moss along its back in islands, and a dark, damp underside.
    const up = (y - radius * 0.82) / radius;
    const some =
      0.5 + 0.5 * Math.sin(x * 2.3 + 1.4 * Math.sin(z * 5 + x)) * Math.cos(x * 0.9 + 0.4);
    const grown = Math.min(1, Math.max(0, (up - 0.15) * 1.5)) * Math.min(1, some * 1.5);
    const k = bark.clone().multiplyScalar(0.72 + 0.28 * Math.min(1, up + 1));
    k.lerp(moss, 0.75 * grown);
    [b.color[i * 3], b.color[i * 3 + 1], b.color[i * 3 + 2]] = [k.r, k.g, k.b];
  }
  // Both ends: splinters or root stubs of uneven length round a hollow of rotten wood.
  for (const end of [0, shape.length - 1]) {
    const first = end * ring;
    const way = end ? 1 : -1;
    const ragged = Array.from({ length: sides }, () => rng.float(-0.06, end ? 0.3 : 0.12));
    for (let i = 0; i <= sides; i++) b.position[(first + i) * 3]! += way * ragged[i % sides]!;
    const face = V(way, 0, 0);
    const heart = V((way * length) / 2 - way * 0.16, radius * 0.82, 0);
    const middle = b.vertex(heart, face, rot.clone().multiplyScalar(0.5), 0, 0);
    const lip = b.count;
    for (let i = 0; i <= sides; i++) {
      const at = (first + i) * 3;
      const p = V(b.position[at], b.position[at + 1], b.position[at + 2]);
      b.vertex(p, face, i % 3 ? rot : c('#a07a4c'), 0, 0);
    }
    for (let i = 0; i < sides; i++)
      if (end) b.index.push(middle, lip + i, lip + i + 1);
      else b.index.push(middle, lip + i + 1, lip + i);
  }
  return b.geometry();
}
/** So many of the bark's pictures go round a windfall, in the wood material's scale: all whole. */
const WINDFALL_TILES = 3 / 0.62;

/** A felled log to sit on: bark round it, pale rings at the sawn ends. */
export function log(length: number, radius: number, seed: string, sides = 16): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const bark = c('#7b6650');
  const cut = c('#d6ad74');
  const stops = [];
  // Seen from afar it is straight, with plain ends.
  const n = sides < 16 ? 2 : 8;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    stops.push({
      at: V((t - 0.5) * length, radius * 0.82 + 0.03 * Math.sin(t * 6), 0.05 * Math.sin(t * 4)),
      radius: radius * (1.06 - 0.12 * t) * rng.float(0.98, 1.03),
      color: bark,
    });
  }
  tube(b, stops, sides, (a) => 1 + 0.035 * Math.sin(a * 5) + 0.02 * Math.sin(a * 9 + 1), 2);
  for (const k of [0, n]) {
    const s = stops[k]!;
    const face = V(k ? 1 : -1, 0, 0);
    const middle = b.vertex(s.at, face, cut.clone().multiplyScalar(0.7), 0, 0);
    let last = middle;
    for (const f of sides < 16 ? [0.3, 1] : [0.3, 0.55, 0.8, 0.94, 1]) {
      const first = b.count;
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * 6.283;
        const p = s.at
          .clone()
          .add(V(0, Math.cos(a) * s.radius * f * 1.02, Math.sin(a) * s.radius * f * 1.02));
        b.vertex(p, face, f === 1 ? bark : cut.clone().multiplyScalar(f === 0.55 ? 0.8 : 1), 0, 0);
      }
      for (let i = 0; i < sides; i++) {
        const q = f === 0.3 ? null : last + i;
        const o = first + i;
        const tri = (x: number, y: number, z: number) =>
          k ? b.index.push(x, y, z) : b.index.push(x, z, y);
        if (q === null) tri(middle, o, o + 1);
        else {
          tri(q, o, o + 1);
          tri(q, o + 1, q + 1);
        }
      }
      last = first;
    }
  }
  return b.geometry();
}
