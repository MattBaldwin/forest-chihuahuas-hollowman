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
  /** The bodies under them, without a gap between one and the next. */
  walls: Slab[];
}

export const TRUNK = { length: 5.4, radius: 0.42 };
/** Too high to jump, and to see over at the height of the eyes. */
const HEIGHT = 2.6;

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
  const out: Edge = { trunks: [], stones: [], bushes: [], walls: [] };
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
      out.bushes.push({
        x,
        z,
        yaw: rng.float(0, 6.283),
        size: rng.float(1.25, 1.9),
        tint: rng.float(-0.25, 0.1),
      });
    }
  return out;
}
