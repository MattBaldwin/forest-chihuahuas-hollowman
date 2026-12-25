import type { Tree } from './grove';
import { groundHeight } from './layout';

/** A point on a tree a rope can be tied to, in the tree's own space (m). */
export interface Perch {
  x: number;
  y: number;
  z: number;
}

/**
 * Hangs something whose rope is `up` metres long at size 1 from a real branch of a tree: the first
 * perch it can reach by growing or shrinking within `sizes`. Null where the tree has none, so no
 * rope ever ends in the air.
 */
export function tie(
  tree: Pick<Tree, 'x' | 'z' | 'yaw' | 'size'>,
  perches: readonly Perch[],
  up: number,
  sizes: readonly [number, number],
  may: (x: number, z: number) => boolean,
  first = 0,
): { x: number; z: number; yaw: number; size: number } | null {
  const [sin, cos] = [Math.sin(tree.yaw), Math.cos(tree.yaw)];
  const foot = groundHeight(tree.x, tree.z);
  for (let i = 0; i < perches.length; i++) {
    const p = perches[(i + first) % perches.length]!;
    const x = tree.x + tree.size * (p.x * cos + p.z * sin);
    const z = tree.z + tree.size * (p.z * cos - p.x * sin);
    const size = (foot + tree.size * p.y - groundHeight(x, z)) / up;
    if (size < sizes[0] || size > sizes[1] || !may(x, z)) continue;
    return { x, z, yaw: Math.atan2(x - tree.x, z - tree.z), size };
  }
  return null;
}
