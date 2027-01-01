import { detCos, detSin } from './det-math';
import { emptyCover, emptyTrees } from './generate';
import { sampleHeightmap } from './heightmap';
import type { CoverSet, Heightmap, PlacedPart, TreeSet, WorldData, WorldPrimitive } from './types';

/**
 * A place made elsewhere, by hand or by another generator, laid into a generated world: its
 * ground, everything solid on it and what can be taken there (#315). Plain data, so that every
 * peer that builds the world from its seed can lay the same place into it, and the simulation,
 * the prediction, the enemies' paths and the renderer all read one world.
 */
export interface WorldStamp {
  /** Its ground: `cols` × `rows` heights, one per point of the world's own height grid, row by row. */
  ground: {
    x0: number;
    z0: number;
    cols: number;
    rows: number;
    cellSize: number;
    heights: number[];
  };
  /** Over this many metres in from its border the ground passes into the world's own. */
  blend: number;
  /** Round things: x, z, radius, height. */
  posts: readonly (readonly [x: number, z: number, radius: number, height: number])[];
  /** Things with corners: x, z, turn (as `PlacedPart.yaw`), half width, half depth, height. */
  boxes: readonly (readonly [
    x: number,
    z: number,
    yaw: number,
    halfWidth: number,
    halfDepth: number,
    height: number,
  ])[];
  /**
   * Things with a shape of their own (#483). A model is one or more convex pieces, each a list of
   * points: x, y and z in turn, metres from where it stands. `placed` puts models up: which one,
   * x, z, turn and size; and, for what leans with the ground, which way its top then points (x and z
   * of a direction one metre long).
   */
  models?: readonly (readonly (readonly number[])[])[];
  placed?: readonly (
    | readonly [model: number, x: number, z: number, yaw: number, size: number]
    | readonly [
        model: number,
        x: number,
        z: number,
        yaw: number,
        size: number,
        leanX: number,
        leanZ: number,
      ]
  )[];
  /** The part of it that can be reached (`WorldData.bounds`): all else is out of bounds. */
  bounds?: { x: number; z: number; rx: number; rz: number };
  /** Resource nodes. */
  nodes: readonly { node: string; x: number; z: number; yaw: number; size: number }[];
  /** Sites with parts to search, made of point-of-interest parts. */
  sites: readonly {
    poi: string;
    radius: number;
    parts: readonly (Pick<PlacedPart, 'part' | 'slot' | 'x' | 'z' | 'yaw' | 'loot'> & {
      /** What it blocks, metres. */
      solid?: { radius: number; height: number };
    })[];
  }[];
}

/** Turned by `yaw`, and then tipped until its top points along (`x`, up, `z`). */
function turned(yaw: number, x = 0, z = 0): { x: number; y: number; z: number; w: number } {
  const [s, c] = [detSin(yaw / 2), detCos(yaw / 2)];
  const w = 1 + Math.sqrt(Math.max(0, 1 - x * x - z * z));
  const k = 1 / Math.sqrt(x * x + z * z + w * w);
  return { x: (z * c + x * s) * k, y: w * s * k, z: (z * s - x * c) * k, w: w * c * k };
}

/** Solid things start this far under the ground, so that no gap opens on a slope. */
const SUNK = 0.5;

/** Every column of `set` that belongs to one of its members, cut down to the members kept. */
function pick<T extends object>(set: T, count: number, keep: (i: number) => boolean): T {
  const kept: number[] = [];
  for (let i = 0; i < count; i++) if (keep(i)) kept.push(i);
  const out: Record<string, unknown> = {};
  for (const [name, column] of Object.entries(set))
    out[name] =
      column instanceof Float32Array
        ? Float32Array.from(kept, (i) => column[i]!)
        : column instanceof Uint8Array
          ? Uint8Array.from(kept, (i) => column[i]!)
          : column;
  return out as T;
}

/**
 * `world` with `stamp` laid into it: the place's ground, and none of the trees, rocks, logs and
 * sites the generator had put there. The world given is left as it is.
 */
export function stampWorld(world: WorldData, stamp: WorldStamp): WorldData {
  const { x0, z0, cols, rows, cellSize, heights } = stamp.ground;
  const old = world.heightmap;
  const x1 = x0 + (cols - 1) * cellSize;
  const z1 = z0 + (rows - 1) * cellSize;
  const col0 = (x0 - old.centerX) / old.cellSize + old.cols / 2;
  const row0 = (z0 - old.centerZ) / old.cellSize + old.rows / 2;
  if (
    cellSize !== old.cellSize ||
    !Number.isInteger(col0) ||
    !Number.isInteger(row0) ||
    col0 < 0 ||
    row0 < 0 ||
    col0 + cols > old.cols + 1 ||
    row0 + rows > old.rows + 1 ||
    heights.length !== cols * rows
  )
    throw new Error('The stamp does not lie on the world’s height grid');

  const heightmap: Heightmap = { ...old, heights: old.heights.slice() };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = (row0 + r) * (old.cols + 1) + col0 + c;
      const border = Math.min(r, c, rows - 1 - r, cols - 1 - c) * cellSize;
      const t = Math.min(1, border / Math.max(stamp.blend, 1e-6));
      const k = t * t * (3 - 2 * t);
      heightmap.heights[i] = old.heights[i]! + (heights[r * cols + c]! - old.heights[i]!) * k;
    }
  const ground = (x: number, z: number) => sampleHeightmap(heightmap, x, z);
  const inside = (p: { x: number; z: number }) => p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1;
  const outside = (p: { x: number; z: number }) => !inside(p);
  const ring = world.zones[0]?.ring ?? 1;

  const { trees, cover } = world;
  const at = (set: TreeSet | CoverSet) => (i: number) => outside({ x: set.x[i]!, z: set.z[i]! });
  const solids: WorldPrimitive[] = stamp.boxes.map(([x, z, yaw, w, d, h]) => ({
    shape: { type: 'BOX', halfExtents: { x: w, y: (h + SUNK) / 2, z: d } },
    position: { x, y: ground(x, z) + (h - SUNK) / 2, z },
    rotation: { x: 0, y: detSin(yaw / 2), z: 0, w: detCos(yaw / 2) },
  }));
  for (const [model, x, z, yaw, size, ...lean] of stamp.placed ?? [])
    for (const piece of stamp.models?.[model] ?? [])
      solids.push({
        shape: { type: 'HULL', points: piece.map((v) => v * size) },
        position: { x, y: ground(x, z), z },
        rotation: turned(yaw, ...lean),
      });
  const post = (x: number, z: number, radius: number, height: number) => ({
    x,
    y: ground(x, z) - SUNK,
    z,
    radius,
    height: height + SUNK,
  });
  const blockers = world.blockers.filter(outside);
  for (const [x, z, r, h] of stamp.posts) blockers.push(post(x, z, r, h));

  // A site's and a node's id is its place in the list, so what goes leaves no hole behind.
  const pois = world.pois.filter(outside);
  for (const s of stamp.sites) {
    const parts = s.parts.map(({ solid, ...p }) => {
      if (solid) blockers.push(post(p.x, p.z, solid.radius, solid.height));
      return { ...p, y: ground(p.x, p.z) };
    });
    const [x, z] = [parts[0]?.x ?? 0, parts[0]?.z ?? 0];
    pois.push({
      id: 0,
      poi: s.poi,
      ring,
      x,
      y: ground(x, z),
      z,
      yaw: 0,
      radius: s.radius,
      variant: `${s.poi}:stamp`,
      parts,
      hooks: [],
    });
  }
  const resourceNodes = world.resourceNodes.filter(outside);
  for (const n of stamp.nodes) resourceNodes.push({ ...n, id: 0, ring, y: ground(n.x, n.z) });

  return {
    ...world,
    heightmap,
    logs: world.logs.filter(outside),
    trees: trees.x.length ? pick(trees, trees.x.length, at(trees)) : emptyTrees(),
    cover: cover.x.length ? pick(cover, cover.x.length, at(cover)) : emptyCover(),
    thickets: world.thickets.filter(outside),
    landmarks: world.landmarks.filter(outside).map((l, id) => ({ ...l, id })),
    pois: pois.map((p, id) => ({ ...p, id })),
    blockers,
    resourceNodes: resourceNodes.map((n, id) => ({ ...n, id })),
    ...(stamp.bounds ? { bounds: stamp.bounds } : {}),
    solids: [...(world.solids ?? []).filter((s) => outside(s.position)), ...solids],
  };
}
