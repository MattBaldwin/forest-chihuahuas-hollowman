import { createRng, type Rng } from '@fch/shared';
import {
  CAMP,
  CAMPSITE,
  clearing,
  darkness,
  rough,
  STANDING,
  TOWER,
  trailDistance,
} from './layout';
import { pastEdge } from './steer';

/** A tree by its kind: 0–2 broad, 3–4 birch, then conifers: 5 full, 6 old, 7 young. */
export interface Tree {
  kind: number;
  x: number;
  z: number;
  yaw: number;
  size: number;
  tint: number;
  /** Room it takes (m). */
  r: number;
}

/** A trunk's radius at size 1, by kind (m). */
export const GIRTH = [0.42, 0.47, 0.52, 0.17, 0.17, 0.36, 0.46, 0.08] as const;

/** How high a young one is, needles and all, at size 1 (m): over it one sees the player. */
export const YOUNG = GIRTH.map((_, kind) => (kind === 7 ? 3.4 : Infinity));

/** How near one another two young firs at the edge look like copies (m). */
const TWINS = 7;
/** No tree of the grove itself stands further behind the edge than this (m). */
const BEHIND = 22;

/** Where every tree of the look trial (#315) stands: the same each time for the same `rng`. */
export function grove(rng: Rng = createRng('look-trial/forest')): Tree[] {
  const all: Tree[] = [];
  // One broadleaf in fifteen has turned; the rest differ a little, some cooler, some warmer.
  const turned = (may: boolean) =>
    may && rng.next() < 1 / 15 ? rng.float(0.8, 1.05) : rng.float(-0.3, 0.16);
  const plant = (kind: number, x: number, z: number, size = 1, yaw = rng.float(0, 6.28)) => {
    const tint = turned(kind < 5);
    all.push({
      kind,
      x,
      z,
      yaw,
      size,
      tint,
      r: kind > 6 ? 1.7 : kind > 4 ? 2.6 : kind > 2 ? 2 : 3.4,
    });
  };
  // The trees that make the picture, by hand: a gateway, pale trunks for rhythm, dark flanks.
  plant(1, -5.4, -9.5, 1.05, 0.4);
  plant(3, -3.5, -15.6, 1, 2);
  // Whoever waits at the bend looks past this one, half hidden from the fire.
  plant(4, STANDING.x - 0.12, STANDING.z + 0.85, 1.08, 4);
  plant(0, 8.6, -9.4, 1, 1.1);
  plant(3, 9.9, -13.4, 0.92, 5);
  plant(2, 12.6, -15.5, 1.05, 2.2);
  plant(4, 5.6, -25.6, 1, 1);
  plant(5, -8.2, -19, 1, 0);
  plant(6, 11, -24.4, 1, 0);
  plant(0, -3.4, -27.5, 1.02, 3);
  plant(5, -6.4, -33, 1.1, 1);
  plant(1, 10.2, -33, 1.1, 1);
  plant(6, -4.6, -43, 0.95, 2);
  plant(5, 9.5, -42.5, 1.05, 2);
  plant(2, -10.5, -3.2, 1, 5);
  plant(5, 13.4, -3.5, 1, 5);
  let tries = 0;
  while (all.length < 460 && tries++ < 14000) {
    const x = rng.float(-62, 62);
    const z = rng.float(-112, 64);
    const dark = darkness(x, z);
    const far = Math.hypot(x, z + 10) > 45;
    const kind =
      dark > 0.25 || rough(x, z, 24) > 0.12
        ? rng.int(5, 7)
        : rng.next() < 0.3
          ? rng.int(3, 4)
          : rng.int(0, 2);
    const r = kind > 6 ? 1.7 : kind > 4 ? 2.6 : kind > 2 ? 2 : 3.6;
    if (trailDistance(x, z) < 3.4 + r * 0.55) continue;
    if (
      clearing(x, z, { ...CAMP, r: CAMP.r + 3 }, 1) > 0 ||
      clearing(x, z, { ...CAMPSITE, r: 5.6 }, 1) > 0
    )
      continue;
    if (Math.hypot(x - TOWER.x, z - TOWER.z) < 9) continue;
    // The way the eye goes, from behind the player to the tower, stays open.
    const open = Math.abs(x - (2.2 + (TOWER.x - 2.2) * (-z / 78)));
    if (z < -12 && z > TOWER.z + 4 && open < 3.6 + r * 0.7) continue;
    const gap = dark > 0.25 ? 0.62 : far ? 0.8 : 1.12;
    if (all.some((t) => Math.hypot(t.x - x, t.z - z) < (t.r + r) * gap)) continue;
    plant(kind, x, z, rng.float(0.82, 1.18));
  }
  return all;
}

/**
 * Up against the closed edge two young firs side by side before a hedge are the same fir twice:
 * only the first stands. Taken out last: whatever is laid out by the trees goes by the whole
 * `grove`, or one fir less would put everything people left somewhere else.
 */
export function thinned(trees: readonly Tree[]): Tree[] {
  const outmost = trees.filter((t) => t.kind === 7 && Math.abs(pastEdge(t.x, t.z)) < TWINS);
  const twins = new Set<Tree>();
  for (const [i, t] of outmost.entries())
    if (outmost.slice(0, i).some((o) => !twins.has(o) && Math.hypot(o.x - t.x, o.z - t.z) < TWINS))
      twins.add(t);
  // Far behind the hedge the plain rows of `edge.ts` stand instead.
  return trees.filter((t) => !twins.has(t) && pastEdge(t.x, t.z) < BEHIND);
}
