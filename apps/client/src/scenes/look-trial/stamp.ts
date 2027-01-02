import { createRng } from '@fch/shared';
import type { WorldStamp } from '@fch/worldgen';
import type { BufferGeometry } from 'three';
import { drawnHeight } from './ground';
import { TRAIL_LINE, trailDistance } from './layout';
import { modelsOf, type Standing } from './solids';
import { type Post, type Slab, WOOD } from './steer';

/** What a part of a site is drawn as, by its id. */
export type DrawnAs = (part: string) => BufferGeometry;

/** The world's own height grid: a point every so many metres. */
const CELL = 4;
/** What the trial draws as ground, in whole cells: beyond it the generated world goes on. */
const AREA = { x0: -92, x1: 92, z0: -128, z1: 56 };

type Kind = 'deadfall-pile' | 'loose-stones' | 'dry-reeds' | 'rusted-scrap' | 'fallen-hardwood';
/** What can be gathered, and how many of each there are to come upon. */
const NODES: readonly (readonly [Kind, number])[] = [
  ['deadfall-pile', 5],
  ['loose-stones', 4],
  ['dry-reeds', 4],
  ['fallen-hardwood', 2],
  ['rusted-scrap', 2],
];
/** What can be searched: the part, its slot, its loot rolls and how far it keeps from the rest (m). */
const FINDS = [
  ['poi-part.supply-crate', 'LOOT', 2, 0.42],
  ['poi-part.overturned-cooler', 'BELONGINGS', 1, 0.32],
  ['poi-part.spilled-backpack', 'BELONGINGS', 1, 0.4],
  ['poi-part.supply-crate', 'LOOT', 1, 0.42],
] as const;

/** Room beside them that one walks through: measured from round things, so a bit more than it takes (m). */
const PASSES = 1.2;

const round = (v: number) => Math.round(v * 1000) / 1000 + 0;

/**
 * The trial's place as data a world can be made from (#315): its ground, all that is solid on it,
 * and things to gather and search along the way, put where nothing else stands.
 */
export function stampOf(
  posts: readonly Post[],
  slabs: readonly Slab[],
  standing: readonly Standing[],
  drawnAs: DrawnAs,
  seed: string,
): WorldStamp {
  const cols = (AREA.x1 - AREA.x0) / CELL + 1;
  const rows = (AREA.z1 - AREA.z0) / CELL + 1;
  const heights: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      heights.push(round(drawnHeight(AREA.x0 + c * CELL, AREA.z0 + r * CELL)));

  /** Free ground round a point, metres. */
  const taken: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number) => {
    let d = 9;
    for (const p of [...posts, ...taken]) d = Math.min(d, Math.hypot(p.x - x, p.z - z) - p.r);
    for (const p of slabs) d = Math.min(d, Math.hypot(p.x - x, p.z - z) - Math.hypot(p.w, p.d));
    return d;
  };
  const rng = createRng(`${seed}/finds`);
  const along = (z: number) =>
    TRAIL_LINE.reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a));
  /** A free spot beside the way about `z`, between `near` and `far` metres off it. */
  const spot = (z: number, near: number, far: number, r: number) => {
    for (let i = 0; i < 4000; i++) {
      // Further along the way the longer nothing is found.
      const reach = 5 + i / 150;
      const at = along(z + rng.float(-reach, reach));
      const a = rng.float(0, 6.283);
      const d = rng.float(near, far);
      const [x, y] = [round(at.x + Math.cos(a) * d), round(at.z + Math.sin(a) * d)];
      const off = Math.hypot(x - WOOD.x, ((y - WOOD.z) * WOOD.rx) / WOOD.rz);
      const camp = Math.hypot(x, y);
      // None in the first picture of the game, which looks from the fire down the way.
      if (y < 1 && camp < 14) continue;
      // Flat enough that nothing stands with a side in the air.
      const h = [0, 1.57, 3.14, 4.71].map((b) =>
        drawnHeight(x + r * Math.cos(b), y + r * Math.sin(b)),
      );
      if (Math.max(...h) - Math.min(...h) > 0.16) continue;
      if (trailDistance(x, y) < near || off > WOOD.rx - 3 || camp < 7 || free(x, y) < r + 0.45)
        continue;
      taken.push({ x, z: y, r: r + 1.5 });
      return { x, z: y, yaw: round(rng.float(0, 6.283)) };
    }
    throw new Error(`No free spot near z ${z}`);
  };
  /** Moved on a little from what stands beside it, if one would look past it there and not get past. */
  const passed = <T extends { x: number; z: number }>(at: T, r: number): T => {
    const mark = taken.at(-1)!;
    taken.pop();
    const wide = ({ x, z }: { x: number; z: number }) => free(x, z) - r;
    let best: { x: number; z: number } = at;
    for (let out = 0; out <= 0.5 && wide(best) < PASSES; out += 0.05)
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        const to = { x: round(at.x + Math.cos(a) * out), z: round(at.z + Math.sin(a) * out) };
        if (trailDistance(to.x, to.z) > 1.3 && wide(to) > wide(best)) best = to;
      }
    taken.push({ ...mark, x: best.x, z: best.z });
    return { ...at, x: best.x, z: best.z };
  };
  /** Spread from beside the camp to the foot of the tower. */
  const spread = (i: number, n: number, shift: number) => 4 - 68 * ((i + shift) / n);

  const sites = FINDS.map(([part, slot, loot, r], i) => ({
    poi: 'poi.hollowed-campsite',
    radius: 1,
    parts: [
      {
        part,
        slot,
        loot,
        // At the way's edge: whoever walks by has it before them.
        ...passed(spot(spread(i, FINDS.length, 0.3), 1.35, 1.9, r), r),
      },
    ],
  }));
  const nodes = NODES.flatMap(([kind, n], k) =>
    Array.from({ length: n }, (_, i) => ({
      node: `resource-node.${kind}`,
      ...spot(spread(i, n, 0.15 + 0.15 * k), 2, 8, 0.7),
      size: round(rng.float(0.95, 1.3)),
    })),
  );
  const near = (p: { x: number; z: number }) =>
    p.x > AREA.x0 && p.x < AREA.x1 && p.z > AREA.z0 && p.z < AREA.z1;
  return {
    ground: { x0: AREA.x0, z0: AREA.z0, cols, rows, cellSize: CELL, heights },
    blend: 24,
    bounds: { ...WOOD, rx: WOOD.rx - 1, rz: WOOD.rz - 1 },
    posts: posts
      .filter((p) => near(p) && !p.shaped)
      .map((p) => [round(p.x), round(p.z), round(p.bark ?? p.r), round(p.h)] as const),
    boxes: slabs
      .filter((p) => near(p) && !p.shaped)
      .map(
        (p) => [round(p.x), round(p.z), round(p.yaw), round(p.w), round(p.d), round(p.h)] as const,
      ),
    // Nothing of what stands inside a post: nobody gets to it.
    ...modelsOf(
      [
        ...standing,
        ...sites.flatMap(({ parts }) =>
          parts.map((at) => ({ shapes: [drawnAs(at.part)], at: [{ ...at, size: 1 }] })),
        ),
      ],
      (p) => near(p) && !posts.some((o) => !o.shaped && Math.hypot(p.x - o.x, p.z - o.z) < o.r / 2),
    ),
    nodes,
    sites,
  };
}
