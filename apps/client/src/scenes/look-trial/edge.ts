import { createRng } from '@fch/shared';
import type { Slab } from './steer';

interface Placed {
  x: number;
  z: number;
  yaw: number;
  size: number;
  tint?: number;
}

/** An oval: its middle and how far it reaches along x and z, metres. */
export interface Oval {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

/** What closes a wood off (#315): fallen trunks end to end, stones at their joints, thicket over all. */
export interface Edge {
  /** Trunks lying along the edge, `size` 1 for one `TRUNK.length` long. */
  trunks: Placed[];
  stones: Placed[];
  bushes: Placed[];
  /** The hedge behind them, and the young firs in it. */
  hedge: Placed[];
  firs: Placed[];
  /** Where the hedge opens: the middle of the gap, and which way is out. */
  gaps: { x: number; z: number; nx: number; nz: number }[];
  /** The wood that goes on out there, row behind row: trees by `Tree.kind`, and thickets. */
  beyond: (Placed & { kind: number })[];
  thickets: Placed[];
  /** What grows on the ground one sees through the gaps. */
  ferns: Placed[];
  /** The bodies under them, without a gap between one and the next. */
  walls: Slab[];
}

export const TRUNK = { length: 5.4, radius: 0.42 };
/** Too high to jump, and to see over at the height of the eyes. */
const HEIGHT = 2.6;

/** The rows of the hedge: how far behind the trunks (m), how far apart, how big. */
const HEDGE = [
  { back: 3.6, gap: 2, size: [1.7, 2.3], to: 'hedge' },
  { back: 5.8, gap: 3, size: [2.2, 2.9], to: 'hedge' },
  { back: 4.8, gap: 6.5, size: [0.9, 1.9], to: 'firs' },
  { back: 7.6, gap: 11, size: [1.3, 2.5], to: 'firs' },
] as const;
/** It opens this often (m from one gap to the next), so wide (m). */
const OPENS = { every: [13, 27], wide: [3, 8.5] } as const;
/**
 * What stands behind it, in plain models: through the gaps and over the hedge one looks into rows of
 * trees, each paler than the one before, down to a thicket that ends the view.
 */
const ROWS = [
  { back: 10, gap: 6, size: [0.8, 1.15], to: 'beyond' },
  { back: 13, gap: 6.5, size: [1.2, 2], to: 'thickets' },
  { back: 17, gap: 4.4, size: [0.8, 1.15], to: 'beyond' },
  { back: 21, gap: 3.6, size: [1.4, 2.3], to: 'thickets' },
  { back: 26, gap: 3.4, size: [0.85, 1.2], to: 'beyond' },
  { back: 32, gap: 2.4, size: [2.2, 3.2], to: 'thickets' },
] as const;
/** Of the trees out there: broad, birch, and mostly the old conifers, which show their trunks. */
const KINDS = [0, 2, 3, 5, 6, 6] as const;

/** Closes `oval` all round, but where `closed` says that something already does. */
export function edgeOf(oval: Oval, closed: (x: number, z: number) => boolean, seed: string): Edge {
  const rng = createRng(`${seed}/edge`);
  // Even steps along it, whatever its shape.
  const around = 720;
  const at = (i: number) => {
    const a = (i / around) * 2 * Math.PI;
    return { x: oval.x + oval.rx * Math.cos(a), z: oval.z + oval.rz * Math.sin(a) };
  };
  const long = [0];
  for (let i = 1; i <= around; i++) {
    const [p, q] = [at(i - 1), at(i)];
    long.push(long[i - 1]! + Math.hypot(q.x - p.x, q.z - p.z));
  }
  const all = long[around]!;
  const spot = (d: number) => {
    const want = ((d % all) + all) % all;
    let i = 1;
    while (long[i]! < want) i++;
    const t = (want - long[i - 1]!) / (long[i]! - long[i - 1]!);
    return at(i - 1 + t);
  };
  const out: Edge = {
    trunks: [],
    stones: [],
    bushes: [],
    hedge: [],
    firs: [],
    gaps: [],
    beyond: [],
    thickets: [],
    ferns: [],
    walls: [],
  };
  /** The spot `back` metres behind the edge, `d` metres along it, and which way is out. */
  const behind = (d: number, back: number) => {
    const p = spot(d);
    const [nx, nz] = [(p.x - oval.x) / oval.rx ** 2, (p.z - oval.z) / oval.rz ** 2];
    const n = Math.hypot(nx, nz);
    return { x: p.x + (nx * back) / n, z: p.z + (nz * back) / n, nx: nx / n, nz: nz / n };
  };
  // Gaps from a seed of their own, no two alike.
  const gapRng = createRng(`${seed}/gaps`);
  const fernRng = createRng(`${seed}/gap-ferns`);
  const open: { d: number; half: number }[] = [];
  for (let d = gapRng.float(4, 12); d < all - 8; d += gapRng.float(...OPENS.every)) {
    open.push({ d, half: gapRng.float(...OPENS.wide) / 2 });
    const at = behind(d, 8.5);
    if (closed(at.x, at.z)) continue;
    out.gaps.push(at);
    // Fewer the further in, over a floor that widens the way the view does.
    for (let i = 0; i < 26; i++) {
      const back = 1.2 + 21 * fernRng.next() ** 1.5;
      const half = OPENS.wide[1] / 2 + 0.5 * back;
      const p = behind(d + fernRng.float(-half, half), back);
      if (closed(p.x, p.z)) continue;
      const [yaw, size] = [fernRng.float(0, 6.283), fernRng.float(0.9, 1.6)];
      out.ferns.push({ x: p.x, z: p.z, yaw, size, tint: fernRng.float(-0.45, -0.1) });
    }
  }
  const inGap = (d: number) => open.some((g) => Math.abs(g.d - d) < g.half);
  const n = Math.round(all / (TRUNK.length * 0.88));
  const step = all / n;
  for (let i = 0; i < n; i++) {
    const [a, m, b] = [spot(i * step), spot((i + 0.5) * step), spot((i + 1) * step)];
    if (closed(a.x, a.z) && closed(b.x, b.z)) continue;
    // Its length along the edge: a shape's x turns to (cos yaw, −sin yaw).
    const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    const w = Math.hypot(b.x - a.x, b.z - a.z) / 2 + 0.35;
    out.walls.push({ x: m.x, z: m.z, yaw, w, d: 0.55, h: HEIGHT });
    out.trunks.push({
      x: m.x,
      z: m.z,
      // Every other one lies the other way: a flare never meets a flare.
      yaw: yaw + rng.float(-0.09, 0.09) + (i % 2) * Math.PI,
      size: rng.float(0.95, 1.12) * (i % 2 ? 0.94 : 1.04),
      tint: rng.float(-0.2, 0.1),
    });
    out.stones.push({
      x: a.x + rng.float(-0.3, 0.3),
      z: a.z + rng.float(-0.3, 0.3),
      yaw: rng.float(0, 6.283),
      size: rng.float(0.8, 1.35),
      tint: rng.float(-0.15, 0.1),
    });
  }
  // Thicket in two loose rows, on the trunks and behind them.
  for (const [back, gap] of [
    [0.35, 1.9],
    [1.9, 3.4],
  ] as const)
    for (let d = 0; d < all; d += gap) {
      const p = spot(d + rng.float(-0.4, 0.4));
      const [nx, nz] = [(p.x - oval.x) / oval.rx ** 2, (p.z - oval.z) / oval.rz ** 2];
      const k = (back + rng.float(-0.3, 0.3)) / Math.hypot(nx, nz);
      const [x, z] = [p.x + nx * k, p.z + nz * k];
      if (closed(x, z)) continue;
      const bush = {
        x,
        z,
        yaw: rng.float(0, 6.283),
        size: rng.float(1.25, 1.9),
        tint: rng.float(-0.25, 0.1),
      };
      if (!inGap(d)) out.bushes.push(bush);
      // In a gap only low growth is left on the trunks.
      else if (back < 1) out.bushes.push({ ...bush, size: 0.45 * bush.size });
    }
  // And behind it a hedge from a seed of its own, higher than the eye of the camera: nobody can go
  // there, and what nobody sees need not be there. Its firs stand up out of it, never evenly.
  const own = createRng(`${seed}/hedge`);
  for (const { back, gap, size, to } of HEDGE)
    for (let d = own.float(0, gap); d < all; d += gap * own.float(0.75, 1.25)) {
      const { x, z } = behind(d, back + own.float(-0.6, 0.6));
      if (closed(x, z) || inGap(d)) continue;
      // It rises and falls along the way, or its top would be a ruled line; darker further in.
      const tall = 0.86 + 0.24 * Math.sin(d * 0.31) + 0.14 * Math.sin(d * 0.83 + 1);
      const tint = own.float(-0.3, 0) - (back > 5 ? 0.3 : 0);
      const grown = own.float(size[0], size[1]) * (to === 'hedge' ? tall : 1);
      out[to].push({ x, z, yaw: own.float(0, 6.283), size: grown, tint });
    }
  const far = createRng(`${seed}/beyond`);
  for (const { back, gap, size, to } of ROWS)
    for (let d = far.float(0, gap); d < all; d += gap * far.float(0.6, 1.4)) {
      const { x, z } = behind(d, back + far.float(-1.6, 1.6));
      if (closed(x, z)) continue;
      const one = {
        x,
        z,
        yaw: far.float(0, 6.283),
        size: far.float(size[0], size[1]),
        tint: far.float(-0.5, -0.2),
      };
      if (to === 'beyond') out.beyond.push({ ...one, kind: far.pick([...KINDS]) });
      else out.thickets.push(one);
    }
  return out;
}
