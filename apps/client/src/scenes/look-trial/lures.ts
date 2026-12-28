import { createRng, type Rng } from '@fch/shared';
import type { Tree } from './grove';
import { CAMP, CAMPSITE, CHAIRS, TOWER } from './layout';

/**
 * Something to walk towards (#315): wherever you stand, and nearly whichever way you look, a lamp,
 * a tent, a roof or a line of washing shows between the trees. A rule over positions alone, so a
 * generated forest keeps it as well as this one.
 */
export interface Sight {
  x: number;
  z: number;
}
export interface Lure extends Sight {
  /** How far off it still reads (m). */
  reach: number;
  /** Not there any nearer than this (m). */
  from?: number;
}

/** Half of what an upright phone shows across, less a margin at the edges (rad). */
export const HALF_VIEW = 0.25;

/** What stands where it does by hand and draws the eye. */
export const FIXED: readonly Lure[] = [
  { x: CAMP.x, z: CAMP.z, reach: 45 },
  { x: CAMPSITE.x, z: CAMPSITE.z, reach: 40 },
  { x: CHAIRS.x, z: CHAIRS.z, reach: 28 },
  { x: TOWER.x, z: TOWER.z, reach: 34 },
];

/** Half the width a tree hides at eye level: a conifer's boughs hang low, others are a trunk. */
const HIDES = [0.55, 0.55, 0.55, 0.25, 0.25, 1.5, 0.9, 1.1] as const;
const hides = (t: Tree) => HIDES[t.kind]! * t.size;

/** Whether `lure` can be seen from `eye`, past the trees. */
export function visible(eye: Sight, lure: Lure, trees: readonly Tree[]): boolean {
  const [dx, dz] = [lure.x - eye.x, lure.z - eye.z];
  const far = Math.hypot(dx, dz);
  if (far < (lure.from ?? 3) || far > lure.reach) return false;
  for (const t of trees) {
    const tx = t.x - eye.x;
    const tz = t.z - eye.z;
    const along = (tx * dx + tz * dz) / far;
    // A tree at the camera melts; one behind the lure hides nothing.
    if (along < 2 || along > far - 0.5) continue;
    if (Math.abs(tx * dz - tz * dx) / far < hides(t)) return false;
  }
  return true;
}

/** Whether a view from `eye` towards `heading` (0 is −z, turning to +x) has a lure in it. */
export function drawn(
  eye: Sight,
  heading: number,
  lures: readonly Lure[],
  trees: readonly Tree[],
  half = HALF_VIEW,
): boolean {
  return lures.some((l) => {
    const turn = Math.atan2(l.x - eye.x, -(l.z - eye.z)) - heading;
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < half && visible(eye, l, trees);
  });
}

/** The part of the forest the rule holds for. */
export const WOODS = { x0: -24, x1: 26, z0: -62, z1: 22 } as const;

/** Random spots and headings, clear of trunks. */
export function views(count: number, trees: readonly Tree[], rng: Rng): (Sight & { h: number })[] {
  const out: (Sight & { h: number })[] = [];
  while (out.length < count) {
    const at = { x: rng.float(WOODS.x0, WOODS.x1), z: rng.float(WOODS.z0, WOODS.z1) };
    if (trees.some((t) => Math.hypot(t.x - at.x, t.z - at.z) < 1)) continue;
    out.push({ ...at, h: rng.float(-Math.PI, Math.PI) });
  }
  return out;
}

/**
 * Looks round from many spots, and where a view has nothing in it asks for a lure ahead. `place`
 * puts one there if it fits, and says how far it reads.
 */
export function fillViews(
  lures: Lure[],
  trees: readonly Tree[],
  place: (x: number, z: number) => number | null,
  count = 700,
  rng: Rng = createRng('look-trial/lures'),
): void {
  for (const v of views(count, trees, rng)) {
    if (drawn(v, v.h, lures, trees)) continue;
    for (let i = 0; i < 40; i++) {
      const h = v.h + rng.float(-0.8, 0.8) * HALF_VIEW;
      const d = rng.float(8, 19);
      const at = { x: v.x + Math.sin(h) * d, z: v.z - Math.cos(h) * d };
      if (!visible(v, { ...at, reach: 99 }, trees)) continue;
      const reach = place(at.x, at.z);
      if (reach === null) continue;
      lures.push({ ...at, reach });
      break;
    }
  }
}
