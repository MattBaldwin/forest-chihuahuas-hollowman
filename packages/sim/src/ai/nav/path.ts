import type { NavGrid } from './grid';

export interface PathPoint {
  x: number;
  z: number;
}

export interface PathResult {
  /** Waypoints after the start, smoothed; the last is the goal (or the closest reachable). */
  points: PathPoint[];
  /** Whether it reaches the goal (false: it ends at the closest cell the search got to). */
  complete: boolean;
  /** Cells expanded (cost reports). */
  expanded: number;
}

const SQRT2 = Math.SQRT2;
const DIRS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

function key(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}

/** Octile distance between cells. */
function octile(ax: number, az: number, bx: number, bz: number): number {
  const dx = Math.abs(ax - bx);
  const dz = Math.abs(az - bz);
  return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
}

/** A binary min-heap of (priority, node) pairs. */
class Heap {
  private readonly prio: number[] = [];
  private readonly node: number[] = [];

  get size(): number {
    return this.prio.length;
  }

  push(p: number, n: number): void {
    const { prio, node } = this;
    let i = prio.length;
    prio.push(p);
    node.push(n);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if ((prio[up] as number) <= p) break;
      prio[i] = prio[up] as number;
      node[i] = node[up] as number;
      i = up;
    }
    prio[i] = p;
    node[i] = n;
  }

  pop(): number {
    const { prio, node } = this;
    const top = node[0] as number;
    const lastP = prio.pop() as number;
    const lastN = node.pop() as number;
    const size = prio.length;
    if (size > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= size) break;
        const r = l + 1;
        const c = r < size && (prio[r] as number) < (prio[l] as number) ? r : l;
        if ((prio[c] as number) >= lastP) break;
        prio[i] = prio[c] as number;
        node[i] = node[c] as number;
        i = c;
      }
      prio[i] = lastP;
      node[i] = lastN;
    }
    return top;
  }
}

/** A circle a path may neither enter nor cut across (#52: the camp fire's safe zone). */
export interface KeepOut {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

/** Whether (x, z) is inside `out`. */
export function insideKeepOut(out: KeepOut | null | undefined, x: number, z: number): boolean {
  return !!out && Math.hypot(x - out.x, z - out.z) < out.r;
}

/** Whether the segment from a to b passes inside `out`. */
export function crossesKeepOut(
  out: KeepOut | null | undefined,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  if (!out) return false;
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((out.x - ax) * dx + (out.z - az) * dz) / len2)) : 0;
  return Math.hypot(ax + dx * t - out.x, az + dz * t - out.z) < out.r;
}

/** The walkable cell nearest (cx, cz) within `reach` cells, or null. */
function nearestWalkable(
  grid: NavGrid,
  cx: number,
  cz: number,
  maxDepth: number,
  reach: number,
): { cx: number; cz: number } | null {
  if (grid.walkable(cx, cz, maxDepth)) return { cx, cz };
  for (let r = 1; r <= reach; r++) {
    for (let i = -r; i <= r; i++) {
      for (const [x, z] of [
        [cx + i, cz - r],
        [cx + i, cz + r],
        [cx - r, cz + i],
        [cx + r, cz + i],
      ] as const) {
        if (grid.walkable(x, z, maxDepth)) return { cx: x, cz: z };
      }
    }
  }
  return null;
}

/**
 * The cell a path starts from: the body's own, or, when that is solid (pressed against a trunk,
 * inside its clearance), the walkable cell nearest where the body stands (#393). The first one
 * found round the ring could lie the far side of the trunk, and every path then began by walking
 * into it.
 */
function startCell(
  grid: NavGrid,
  from: PathPoint,
  cx: number,
  cz: number,
  maxDepth: number,
  reach: number,
): { cx: number; cz: number } | null {
  if (grid.walkable(cx, cz, maxDepth)) return { cx, cz };
  let best: { cx: number; cz: number } | null = null;
  let bestD = Infinity;
  for (let x = cx - reach; x <= cx + reach; x++) {
    for (let z = cz - reach; z <= cz + reach; z++) {
      if (!grid.walkable(x, z, maxDepth)) continue;
      const c = grid.centre(x, z);
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      if (d < bestD) {
        best = { cx: x, cz: z };
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * A* over the nav grid from `from` to `to` (#44), for an enemy wading at most `maxDepth`.
 * Expands at most `maxNodes` cells; past that it returns the way to the cell that got closest,
 * so a long or impossible trip still moves the enemy the right way. Diagonal steps may not cut
 * the corner of a blocked cell. The path is smoothed by skipping every waypoint the grid line
 * of sight allows. Null when the start has no walkable cell near it.
 */
export function findPath(
  grid: NavGrid,
  from: PathPoint,
  to: PathPoint,
  maxDepth: number,
  maxNodes: number,
  /** A circle the path keeps out of (#52); from a start inside it, the path only heads out. */
  avoid?: KeepOut | null,
): PathResult | null {
  const s0 = grid.cellOf(from.x, from.z);
  const start = startCell(grid, from, s0.cx, s0.cz, maxDepth, 3);
  if (!start) return null;
  const g0 = grid.cellOf(to.x, to.z);
  const goal = nearestWalkable(grid, g0.cx, g0.cz, maxDepth, 4) ?? g0;
  const goalKey = key(goal.cx, goal.cz);

  const cost = new Map<number, number>();
  const parent = new Map<number, number>();
  const coords = new Map<number, [number, number]>();
  const open = new Heap();
  const startKey = key(start.cx, start.cz);
  cost.set(startKey, 0);
  coords.set(startKey, [start.cx, start.cz]);
  open.push(octile(start.cx, start.cz, goal.cx, goal.cz), startKey);
  let best = startKey;
  let bestH = octile(start.cx, start.cz, goal.cx, goal.cz);
  let expanded = 0;
  const closed = new Set<number>();
  let reached = false;

  while (open.size > 0 && expanded < maxNodes) {
    const k = open.pop();
    if (closed.has(k)) continue;
    closed.add(k);
    expanded++;
    if (k === goalKey) {
      reached = true;
      best = k;
      break;
    }
    const [cx, cz] = coords.get(k) as [number, number];
    const h = octile(cx, cz, goal.cx, goal.cz);
    if (h < bestH) {
      bestH = h;
      best = k;
    }
    const base = cost.get(k) as number;
    for (const [dx, dz, step] of DIRS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (!grid.walkable(nx, nz, maxDepth)) continue;
      if (avoid) {
        // Inside the keep-out only on the way out of it (it started inside).
        const to = grid.centre(nx, nz);
        if (insideKeepOut(avoid, to.x, to.z)) {
          const here = grid.centre(cx, cz);
          const out = Math.hypot(to.x - avoid.x, to.z - avoid.z);
          if (out <= Math.hypot(here.x - avoid.x, here.z - avoid.z)) continue;
        }
      }
      if (
        dx !== 0 &&
        dz !== 0 &&
        (!grid.walkable(cx + dx, cz, maxDepth) || !grid.walkable(cx, cz + dz, maxDepth))
      ) {
        continue;
      }
      const nk = key(nx, nz);
      if (closed.has(nk)) continue;
      const g = base + step;
      const old = cost.get(nk);
      if (old !== undefined && old <= g) continue;
      cost.set(nk, g);
      parent.set(nk, k);
      coords.set(nk, [nx, nz]);
      open.push(g + octile(nx, nz, goal.cx, goal.cz), nk);
    }
  }

  // Walk back from the best cell, then smooth.
  const cells: PathPoint[] = [];
  for (let k: number | undefined = best; k !== undefined && k !== startKey; k = parent.get(k)) {
    const [cx, cz] = coords.get(k) as [number, number];
    cells.push(grid.centre(cx, cz));
  }
  cells.reverse();
  if (reached && cells.length > 0) cells[cells.length - 1] = { x: to.x, z: to.z };
  if (reached && cells.length === 0) cells.push({ x: to.x, z: to.z });
  return { points: smooth(grid, from, cells, maxDepth, avoid), complete: reached, expanded };
}

/** Drop every waypoint the one before it can see past (grid line of sight). */
function smooth(
  grid: NavGrid,
  from: PathPoint,
  points: PathPoint[],
  maxDepth: number,
  avoid?: KeepOut | null,
): PathPoint[] {
  const out: PathPoint[] = [];
  let anchor = from;
  let i = 0;
  while (i < points.length) {
    let j = points.length - 1;
    while (
      j > i &&
      (!grid.lineClear(anchor.x, anchor.z, points[j]!.x, points[j]!.z, maxDepth) ||
        crossesKeepOut(avoid, anchor.x, anchor.z, points[j]!.x, points[j]!.z))
    ) {
      j--;
    }
    out.push(points[j]!);
    anchor = points[j]!;
    i = j + 1;
  }
  return out;
}
