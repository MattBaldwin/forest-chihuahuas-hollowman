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

/** A fire lookout, `H` metres to its deck, its legs spread, one side sagging. */
export function tower(H = 15): SetPiece {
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
  for (const z of [-2.2, 0, 2.2])
    plank(wood, top(-3.8, -0.02, z), top(3.8, -0.02, z), 0.3, 0.34, tone(dark));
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
  const under = dark.clone().multiplyScalar(0.55);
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
  // Someone stands at the lit window: a dark shape by day, a silhouette at night.
  const pane = top(0, 1.2, W * 0.97 + 0.03);
  const shape = [
    [0, 0.44],
    [0.6, 0.38],
    [0.76, 0.12],
    [0.92, 0.19],
    [1.14, 0.19],
    [1.3, 0.08],
  ] as const;
  const inky = c('#ffffff');
  const front = V(0, 0, 1);
  const ids = shape.map(([y, w]) =>
    [-1, 1].map((s) =>
      black.vertex(V(pane.x + s * w * 0.72 + y * 0.06, pane.y + y, pane.z), front, inky, 0, 0),
    ),
  );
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
  coarse = false,
): SetPiece {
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
    const y = (H - sag) * (1 - v) - belly * 0.5 + 0.012 + 0.035 * between * v ** 5 + lift * 0.6;
    return V(x, Math.max(0.012, y), L * (1 - 2 * u));
  };
  for (const s of [-1, 1])
    sheetOf(
      cloth,
      coarse ? 8 : 24,
      coarse ? 4 : 12,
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
    flat,
  );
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
      coarse ? 2 : 10,
      coarse ? 7 : 14,
      (u, v) => flap(s, s > 0 ? 1 - u : u, 1 - v, tie),
      (_, v) => shade(1 - 0.6 * v),
      flat,
    );
  // Cloth has an edge: a rolled hem all round, and a sleeve over the ridge rope.
  const line = (n: number, at: (t: number) => Vector3) =>
    Array.from({ length: n + 1 }, (_, i) => at(i / n));
  const roll = (points: Vector3[], radius: number, k: Color, sides = 5) => {
    if (coarse) return;
    const from = cloth.count;
    tube(
      cloth,
      points.map((at) => ({ at, radius, color: k })),
      sides,
    );
    for (let i = from; i < cloth.count; i++) cloth.uv[i * 2] = cloth.uv[i * 2 + 1] = CLOTH_UV;
  };
  const hem = low.clone().multiplyScalar(0.78);
  roll(
    line(12, (t) =>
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
      line(24, (t) => sheet(s, t, 1)),
      0.013,
      hem,
    );
    for (const u of [0, 1])
      roll(
        line(10, (t) => sheet(s, u, t)),
        0.015,
        hem,
      );
    for (const u of [0.25, 0.5, 0.75])
      roll(
        line(10, (t) => sheet(s, u, t, 0.004)),
        0.008,
        low.clone().lerp(high, 0.12),
        4,
      );
    roll(
      line(14, (t) => flap(s, 1, t, tie)),
      0.012,
      hem,
    );
    if (coarse) continue;
    // The tie goes round the gathered flap.
    const [a, z] = [flap(s, 0, tie, tie), flap(s, 1, tie, tie)];
    const mid = a.clone().add(z).multiplyScalar(0.5);
    tube(
      wood,
      line(8, (t) =>
        V(
          mid.x + Math.cos(t * 6.283) * 0.1,
          mid.y + 0.012 * Math.sin(t * 6.283),
          mid.z + 0.02 + Math.sin(t * 6.283) * 0.1,
        ),
      ).map((at) => ({ at, radius: 0.009, color: c('#c9b58c') })),
      4,
    );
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
  // The ground sheet turns up at its edges, like a tray.
  const tray = [1, 0.93, 0.86, 0.4, 0, -0.4, -0.86, -0.93, -1];
  const run = [front - 0.03, front - 0.06, front - 0.15, 1.4, 0.4, -0.8, back + 0.12, back + 0.03];
  sheetOf(
    wood,
    tray.length - 1,
    run.length - 1,
    (u, v) => {
      const x = -tray[Math.round(u * (tray.length - 1))]!;
      const j = Math.round(v * (run.length - 1));
      const lip = Math.max(
        Math.abs(x) > 0.9 ? (Math.abs(x) > 0.95 ? 0.1 : 0.07) : 0,
        [0.004, 0.06, 0.02, 0, 0, 0, 0.02, 0.1][j]!,
      );
      // Nobody pulled its front edge straight.
      const loose = j < 3 ? 1 : 0;
      return V(
        x * W * 0.9,
        0.035 + lip + loose * 0.014 * Math.sin(x * 9),
        run[j]! + loose * 0.05 * Math.sin(x * 5 + 1),
      );
    },
    (_, v) => c('#7d5a42').multiplyScalar(2 - 1.2 * v),
    indoors,
  );
  for (const [x, turn, k] of [
    [-0.5, 0.06, '#b08a4c'],
    [0.48, -0.05, '#62748a'],
  ] as const)
    if (!coarse) sleepingBag(wood, V(x, 0.055, L - 0.42), turn, c(k), (z) => 1.1 - 0.6 * deepAt(z));
  const pole = c('#a5835a');
  const rope = c('#c9b58c');
  const earth = c('#80623f');
  for (const z of [L + 0.05, -L - 0.05]) {
    const sign = Math.sign(z);
    plank(wood, V(0, -0.35, z), V(0, H + 0.14, z), 0.06, 0.06, pole);
    if (coarse) continue;
    mound(wood, V(0, 0, z), 0.15, earth);
    // Off to the side, out of the way of anyone coming in.
    tube(
      wood,
      [V(0, H + 0.05, z), V(1.25, 0.02, z + sign * 1.35)].map((at) => ({
        at,
        radius: 0.0065,
        color: rope,
      })),
      4,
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
 * A sleeping bag laid flat, its head at `at` and its foot 1.8 m away from the door: quilted across,
 * a zip down one side, and the top turned back on its paler lining.
 */
function sleepingBag(
  b: Builder,
  at: Vector3,
  turn: number,
  dye: Color,
  light: (z: number) => number,
): void {
  const LONG = 1.8;
  const QUILTS = 7;
  const lining = dye.clone().lerp(c('#c9b48c'), 0.5);
  const place = (x: number, y: number, along: number) =>
    V(
      at.x + x * Math.cos(turn) + along * Math.sin(turn),
      at.y + y,
      at.z - along * Math.cos(turn) + x * Math.sin(turn),
    );
  const half = (t: number) =>
    0.34 -
    0.06 * Math.max(0, 1 - t / 0.05) ** 2 -
    0.08 * t ** 2 -
    0.12 * Math.max(0, t - 0.9) * 8 * (t - 0.9);
  const over = (
    from: number,
    to: number,
    high: number,
    k: (u: number, t: number) => Color,
    rows: number,
  ) =>
    sheetOf(
      b,
      8,
      rows,
      (u, v) => {
        const t = from + (to - from) * v;
        const x = 2 * u - 1;
        // Plump between the seams, and flat where it lies on the ground.
        const quilt = Math.abs(Math.sin(t * Math.PI * QUILTS)) ** 0.5;
        const end = Math.min(1, (1 - t) * 9, (v + 0.02) * 12);
        const y = high * (1 - x ** 4) * (0.72 + 0.28 * quilt) * Math.sqrt(Math.max(0, end));
        return place(x * half(t), Math.max(0, y), t * LONG);
      },
      (u, v) => {
        const t = from + (to - from) * v;
        const p = place(0, 0, t * LONG);
        return k(u, t).multiplyScalar(light(p.z));
      },
      () => [ROOM_UV, ROOM_UV],
    );
  over(
    0.1,
    1,
    0.15,
    (u, t) => {
      const seam = Math.abs(Math.sin(t * Math.PI * QUILTS)) ** 0.5;
      return dye
        .clone()
        .multiplyScalar((0.55 + 0.45 * seam) * (1 - 0.35 * Math.abs(2 * u - 1) ** 3));
    },
    35,
  );
  // The lower half shows its lining at the head, and the upper is folded back over the first quilt.
  over(0, 0.14, 0.05, () => lining.clone().multiplyScalar(0.8), 4);
  over(0.1, 0.26, 0.185, (u) => lining.clone().multiplyScalar(1 - 0.2 * Math.abs(2 * u - 1)), 6);
  const zip = Array.from({ length: 9 }, (_, i) => {
    const t = 0.26 + (i / 8) * 0.66;
    return place(half(t) * 0.93, 0.045, t * LONG);
  });
  tube(
    b,
    zip.map((p) => ({ at: p, radius: 0.009, color: c('#c9b98f').multiplyScalar(light(p.z)) })),
    4,
  );
}

/** A folding camp chair, facing +Z. */
export function chair(canvasColor: string): SetPiece {
  const wood = new Builder();
  const cloth = new Builder();
  const metal = c('#8d6a48');
  const dark = c(canvasColor);
  const rod = (a: Vector3, b: Vector3, r = 0.026) =>
    tube(
      wood,
      [a, b].map((at) => ({ at, radius: r, color: metal })),
      7,
    );
  for (const s of [-1, 1]) {
    rod(V(s * 0.29, 0, 0.26), V(s * 0.27, 0.62, -0.24));
    rod(V(s * 0.29, 0, -0.28), V(s * 0.27, 0.44, 0.27));
    rod(V(s * 0.27, 0.36, -0.22), V(s * 0.28, 0.98, -0.42));
    rod(V(s * 0.28, 0.62, -0.28), V(s * 0.28, 0.63, 0.27), 0.034);
    rod(V(s * 0.28, 0.44, 0.27), V(s * 0.28, 0.63, 0.25));
  }
  rod(V(-0.31, 0.985, -0.425), V(0.31, 0.985, -0.425), 0.03);
  rod(V(-0.29, 0.03, 0.26), V(0.29, 0.03, 0.26));
  rod(V(-0.29, 0.03, -0.28), V(0.29, 0.03, -0.28));
  const sheet = (path: readonly Vector3[], w: number, sag: number) => {
    const base = cloth.count;
    path.forEach((p, k) => {
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const q = p.clone();
        q.x = (t - 0.5) * w;
        const dip = Math.sin(Math.PI * t) * sag * Math.sin((Math.PI * (k + 0.5)) / path.length);
        q.y -= dip * 0.8;
        q.z -= dip * 0.4;
        cloth.vertex(
          q,
          V(0, 1, 0),
          dark.clone().multiplyScalar(0.8 + 0.4 * Math.abs(t - 0.5) * 2),
          CLOTH_UV,
          CLOTH_UV,
        );
      }
    });
    for (let k = 0; k < path.length - 1; k++)
      for (let i = 0; i < 6; i++) {
        const o = base + k * 7 + i;
        cloth.quad(o, o + 7, o + 8, o + 1);
      }
  };
  sheet([V(0, 0.45, 0.28), V(0, 0.42, 0.1), V(0, 0.39, -0.08), V(0, 0.38, -0.22)], 0.54, 0.09);
  sheet([V(0, 0.4, -0.23), V(0, 0.58, -0.285), V(0, 0.78, -0.355), V(0, 0.98, -0.42)], 0.55, 0.08);
  cloth.smoothNormals();
  return { wood: wood.geometry(), cloth: cloth.geometry() };
}

/** A felled log to sit on: bark round it, pale rings at the sawn ends. */
export function log(length: number, radius: number, seed: string): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const bark = c('#7b6650');
  const cut = c('#d6ad74');
  const stops = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    stops.push({
      at: V((t - 0.5) * length, radius * 0.82 + 0.03 * Math.sin(t * 6), 0.05 * Math.sin(t * 4)),
      radius: radius * (1.06 - 0.12 * t) * rng.float(0.98, 1.03),
      color: bark,
    });
  }
  tube(b, stops, 16, (a) => 1 + 0.035 * Math.sin(a * 5) + 0.02 * Math.sin(a * 9 + 1), 2);
  for (const k of [0, 8]) {
    const s = stops[k]!;
    const n = V(k ? 1 : -1, 0, 0);
    const middle = b.vertex(s.at, n, cut.clone().multiplyScalar(0.7), 0, 0);
    let last = middle;
    for (const f of [0.3, 0.55, 0.8, 0.94, 1]) {
      const first = b.count;
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * 6.283;
        const p = s.at
          .clone()
          .add(V(0, Math.cos(a) * s.radius * f * 1.02, Math.sin(a) * s.radius * f * 1.02));
        b.vertex(p, n, f === 1 ? bark : cut.clone().multiplyScalar(f === 0.55 ? 0.8 : 1), 0, 0);
      }
      for (let i = 0; i < 16; i++) {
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
