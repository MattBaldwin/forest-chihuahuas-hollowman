import { createRng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { Builder, plank, tube } from './builder';

/** The built things in the trial (#315): the lookout tower and the hollowed campsite. */
const c = (hex: string) => new Color(hex);
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
/** One plain spot of any detail texture. */
const INSIDE_UV = 0.5;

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

/** An A-frame tent left open: sagging ridge, tight guy lines, a mouth with nothing in it. */
export function tent(liner = '#8f3524'): SetPiece {
  const cloth = new Builder();
  const wood = new Builder();
  const black = new Builder();
  const lit = c('#d8623a');
  const deep = c('#8f3524');
  const L = 2.5; // half length
  const W = 1.45;
  const H = 1.85;
  const rows = 16;
  const cols = 30;
  const color = new Color();
  // Pulled down at five pegs a side: it dips between them, and creases run up from each.
  const sheet = (s: number, u: number, v: number, lift = 0): Vector3 => {
    const sag = 0.2 * Math.sin(Math.PI * u);
    const hollow = 0.24 * Math.sin(Math.PI * v) * (0.6 + 0.4 * Math.sin(Math.PI * u));
    const peg = Math.abs(Math.sin(u * Math.PI * 4));
    const crease = 0.075 * v * v * peg ** 0.6 + 0.022 * Math.sin(u * 13 - v * 9);
    const x = s * (W * v ** 1.06 - hollow * 0.75 + crease - 0.05 * v * v + lift);
    const y = (H - sag) * (1 - v) + hollow * -0.18 + 0.02 + 0.09 * peg * v ** 4 + lift * 0.6;
    return V(x, Math.max(0.01, y), L * (1 - 2 * u));
  };
  for (const s of [-1, 1]) {
    const base = cloth.count;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const v = j / rows;
        const peg = Math.abs(Math.sin(u * Math.PI * 4));
        color.copy(deep).lerp(lit, 0.35 + 0.65 * (1 - v) + 0.1 * Math.sin(u * 9));
        // Dark along the creases and the hem, each panel dyed a little differently.
        color.multiplyScalar((1 - 0.4 * v * (1 - peg) ** 2) * (v > 0.95 ? 0.6 : 1));
        color.multiplyScalar([1, 0.9, 1.05, 0.94][Math.min(3, Math.floor(u * 4))]!);
        cloth.vertex(sheet(s, u, v), V(s, 0.6, 0).normalize(), color, u * 5, v * 2.4);
      }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const o = base + j * (cols + 1) + i;
        if (s > 0) cloth.quad(o, o + cols + 1, o + cols + 2, o + 1);
        else cloth.quad(o, o + 1, o + cols + 2, o + cols + 1);
      }
  }
  // Door flaps: one tied back, one hanging.
  for (const [s, open] of [
    [-1, 0.72],
    [1, 0.34],
  ] as const) {
    const base = cloth.count;
    for (let j = 0; j <= 6; j++)
      for (let i = 0; i <= 5; i++) {
        const u = i / 5;
        const v = j / 6;
        const edge = W * v;
        const inner = edge * open;
        const x = s * (edge - (edge - inner) * u);
        color.copy(lit).lerp(deep, 0.25 + 0.5 * u);
        cloth.vertex(
          V(x, (H - 0.02) * (1 - v) + 0.03, L + 0.03 + 0.12 * Math.sin(u * 7 + v * 2) * v),
          V(0, 0.2, 1).normalize(),
          color,
          u,
          v * 2,
        );
      }
    for (let j = 0; j < 6; j++)
      for (let i = 0; i < 5; i++) {
        const o = base + j * 6 + i;
        if (s < 0) cloth.quad(o, o + 6, o + 7, o + 1);
        else cloth.quad(o, o + 1, o + 7, o + 6);
      }
  }
  cloth.smoothNormals();
  // Sewn seams between the panels, and a rope along the hem: lines that stay crisp.
  const seam = (points: Vector3[], radius: number, k: Color) =>
    tube(
      wood,
      points.map((at) => ({ at, radius, color: k })),
      4,
    );
  const run = Array.from({ length: 9 }, (_, i) => i / 8);
  for (const s of [-1, 1]) {
    for (const u of [0.25, 0.5, 0.75])
      seam(
        run.map((v) => sheet(s, u, v, 0.008)),
        0.011,
        deep.clone().multiplyScalar(0.55),
      );
    seam(
      Array.from({ length: 17 }, (_, i) => sheet(s, i / 16, 0.96, 0.01)),
      0.012,
      c('#c9b58c'),
    );
  }
  // Inside, the canvas and the ground sheet show for an arm's length, then nothing does.
  const far = L - 1.35;
  const dim = c(liner);
  for (const part of [-1, 0, 1]) {
    const base = wood.count;
    for (let i = 0; i <= 5; i++)
      for (let j = 0; j <= 4; j++) {
        const [t, v] = [i / 5, j / 4];
        const z = L - 0.05 - (L - 0.05 - far) * t;
        const at = part
          ? sheet(part, (1 - z / L) / 2, 0.07 + 0.93 * v, -0.03)
          : V((2 * v - 1) * W * 0.93, 0.035, z);
        color
          .copy(part ? dim : c('#4d5145'))
          .multiplyScalar((part ? 0.62 : 0.7) * (1 - t) ** 1.7 * (part ? 0.6 + 0.4 * v : 1));
        wood.vertex(at, V(-part, part ? 0.2 : 1, 0).normalize(), color, INSIDE_UV, INSIDE_UV);
      }
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 4; j++) {
        const o = base + i * 5 + j;
        if (part > 0) wood.quad(o, o + 1, o + 6, o + 5);
        else wood.quad(o, o + 5, o + 6, o + 1);
      }
  }
  // A sleeping bag, still laid out, its head to the door.
  for (let k = 0; k < 2; k++)
    tube(
      wood,
      [
        [-0.12, 0.02],
        [-0.16, 0.13],
        [-0.4, 0.17],
        [-0.85, 0.16],
        [-1.3, 0.14],
      ].map(([z, radius], i) => ({
        at: V(k ? 0.5 : -0.42, 0.06, L + z!),
        radius: radius! * (k ? 0.9 : 1.1),
        color: c(k ? '#6f7f94' : '#c79a52').multiplyScalar([0.85, 0.8, 0.6, 0.28, 0][i]!),
      })),
      10,
      (a) => 1 + 0.35 * Math.abs(Math.cos(a)),
    );
  // Closed off along the canvas itself, which sags: a flat board would come through it.
  for (const z of [far, -L + 0.02]) {
    const n = V(0, 0, Math.sign(z));
    const u = (1 - z / L) / 2;
    // From just under the ridge: right at it, one side would come out through the other.
    const down = Array.from({ length: 9 }, (_, i) => 0.07 + (0.93 * i) / 8);
    const outline = [
      ...down.map((v) => sheet(-1, u, 1.07 - v, -0.035)),
      ...down.map((v) => sheet(1, u, v, -0.035)),
    ].map((p) => black.vertex(p, n, c('#ffffff'), 0, 0));
    const middle = black.vertex(V(0, 0.02, z), n, c('#ffffff'), 0, 0);
    for (let i = 0; i < outline.length - 1; i++)
      if (z > 0) black.index.push(middle, outline[i + 1]!, outline[i]!);
      else black.index.push(middle, outline[i]!, outline[i + 1]!);
  }
  const pole = c('#a5835a');
  const rope = c('#c9b58c');
  for (const z of [L + 0.02, -L - 0.02]) {
    const sign = Math.sign(z);
    plank(wood, V(0, -0.1, z), V(0, H + 0.2, z), 0.07, 0.07, pole);
    tube(
      wood,
      [V(0, H + 0.06, z), V(0.3, 0.02, z + sign * 1.7)].map((at) => ({
        at,
        radius: 0.013,
        color: rope,
      })),
      5,
    );
    for (const s of [-1, 1])
      tube(
        wood,
        [V(s * W, 0.06, z * 0.96), V(s * (W + 0.6), 0, z * 1.02)].map((at) => ({
          at,
          radius: 0.012,
          color: rope,
        })),
        5,
      );
  }
  return { wood: wood.geometry(), cloth: cloth.geometry(), black: black.geometry() };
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
          t,
          k * 0.3,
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
