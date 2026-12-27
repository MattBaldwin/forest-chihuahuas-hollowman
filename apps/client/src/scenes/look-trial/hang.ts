import { createRng } from '@fch/shared';
import type { Tree } from './grove';
import { CAMP, clearing, darkness, groundHeight, trailDistance } from './layout';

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
): { x: number; z: number; yaw: number; size: number; tree: { x: number; z: number } } | null {
  const [sin, cos] = [Math.sin(tree.yaw), Math.cos(tree.yaw)];
  const foot = groundHeight(tree.x, tree.z);
  for (let i = 0; i < perches.length; i++) {
    const p = perches[(i + first) % perches.length]!;
    const x = tree.x + tree.size * (p.x * cos + p.z * sin);
    const z = tree.z + tree.size * (p.z * cos - p.x * sin);
    const size = (foot + tree.size * p.y - groundHeight(x, z)) / up;
    if (size < sizes[0] || size > sizes[1] || !may(x, z)) continue;
    return { x, z, yaw: Math.atan2(x - tree.x, z - tree.z), size, tree };
  }
  return null;
}

type Hung = NonNullable<ReturnType<typeof tie>>;
/** How long each sort is, foot of the tree to knot, at size 1 (m): see `hangings`. */
export const ROPES = { over: 6.4, low: 4.2, high: 6, rag: 6 } as const;
/** The room each needs to swing in, from the rope out, at its largest (m). */
const ROOM = { over: 2, low: 1.25, high: 1.25, rag: 1.25 } as const;

/**
 * Where things hang, by sort: some `over` the way, and round the dark places twig figures from
 * conifers (`low`) and broad trees (`high`), and now and then a `rag`. `gap` is how far a spot is
 * from anything that stands, whatever its height (m): nothing hangs into what people put there.
 */
export function hangings(
  trees: readonly Tree[],
  /** By kind of tree. */
  perches: readonly (readonly Perch[])[],
  gap: (x: number, z: number) => number,
): Record<keyof typeof ROPES, Hung[]> {
  const out = { over: [], low: [], high: [], rag: [] } as Record<keyof typeof ROPES, Hung[]>;
  const all = () => Object.values(out).flat();
  const apart = (from: readonly Hung[], x: number, z: number, d: number) =>
    from.every((o) => Math.hypot(o.x - x, o.z - z) > d);
  // Over the way: from a broad tree that reaches it, a few along its whole length.
  for (const t of trees) {
    if (t.r < 3 || trailDistance(t.x, t.z) > 9) continue;
    const may = (x: number, z: number) =>
      trailDistance(x, z) < 3.4 && apart(out.over, x, z, 24) && gap(x, z) > ROOM.over;
    const at = tie(t, perches[t.kind]!, ROPES.over, [0.94, 1.3], may);
    if (at) out.over.push(at);
  }
  // Round the dark places, and nowhere else, things hang from the boughs: seen everywhere they
  // would be wallpaper. None over camp or trail.
  const rng = createRng('look-trial/tied');
  for (const t of trees) {
    // Young trees are too short to hang anything from.
    if (t.r < 2 || trailDistance(t.x, t.z) > 26 || darkness(t.x, t.z) < 0.35) continue;
    // Sticks, and now and then a rag. Broad trees hang theirs from higher up.
    const kind = t.kind > 4 ? 'low' : rng.next() < 0.3 ? 'rag' : 'high';
    const may = (x: number, z: number) =>
      trailDistance(x, z) > 2.6 &&
      clearing(x, z, { ...CAMP, r: CAMP.r + 1 }, 1) === 0 &&
      apart(all(), x, z, 3) &&
      // No two of a sort side by side.
      apart(out[kind], x, z, 12) &&
      gap(x, z) > ROOM[kind];
    const at = tie(t, perches[t.kind]!, ROPES[kind], [0.84, 1.24], may, rng.int(0, 40));
    if (at) out[kind].push(at);
  }
  return out;
}
