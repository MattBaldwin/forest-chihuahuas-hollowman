/**
 * How tall the things the player can use are drawn, about, metres: for the prompt's bounds, and
 * (#397 blind review, rule 4) for where a marker's stem ends, at the thing's top.
 */

/** How tall a resource node is drawn for its size (logs and stones are low, piles taller). */
const NODE_HEIGHT_FOR_SIZE = 0.7;

/**
 * Forms drawn taller than `NODE_HEIGHT_FOR_SIZE` for their size (#397 blind review of 6b8eaa8b,
 * point 9: the guide's dot sat on the reeds). Reeds: their cattails' seed heads stand to 1.28 of
 * the size, their bare spikes to 1.35. #397 blind review of 8bf8fb88, should 4: at 1.05 the dot
 * still lay on the brown heads the guide tells the player to look for; now it is over the spikes.
 */
const NODE_HEIGHT_BY_FORM: Readonly<Record<string, number>> = { FIBER_PATCH: 1.4 };

/**
 * A resource node of `size` (as its site gives it), drawn. With its `form`, that form's own height
 * (a marker's dot goes over its real top); without, the height the prompt's bounds have always used.
 */
export function nodeHeight(size: number, form?: string): number {
  const k = (form !== undefined ? NODE_HEIGHT_BY_FORM[form] : undefined) ?? NODE_HEIGHT_FOR_SIZE;
  return Math.max(0.3, size * k);
}

/**
 * How tall a container is drawn, at most: the crate is the tallest form. Its bounds keep the
 * prompt above it (#296), so they may run a little high, never low.
 */
export const CONTAINER_HEIGHT = 0.6;

/** How tall the fire's marker reaches (its logs and the flame). */
export const FIRE_HEIGHT = 0.6;

/**
 * The top of a burning fire's flame, about, metres: where a marker's dot goes over it (#397 blind
 * review of 6b8eaa8b, point 9: the dot sat in the flame). Its tongues' cards run to 1.15 m at
 * 0.8 to 1.1 of that with the fire's level (`campfire-view`); the tips fade out at the top.
 */
export const FIRE_FLAME_TOP = 1.1;

/**
 * How wide the things a marker points at are drawn on the ground, about, metres: the ring round
 * a marked thing in view (#397 rule 7). A node's is half its size, as Use's ring.
 */
export const CONTAINER_GROUND_RADIUS = 0.35;
export const PACK_GROUND_RADIUS = 0.35;
