/**
 * How tall the things the player can use are drawn, about, metres: for the prompt's bounds, and
 * (#397 blind review, rule 4) for where a marker's stem ends, at the thing's top.
 */

/** How tall a resource node is drawn for its size (logs and stones are low, piles taller). */
const NODE_HEIGHT_FOR_SIZE = 0.7;

/** A resource node of `size` (as its site gives it), drawn. */
export function nodeHeight(size: number): number {
  return Math.max(0.3, size * NODE_HEIGHT_FOR_SIZE);
}

/**
 * How tall a container is drawn, at most: the crate is the tallest form. Its bounds keep the
 * prompt above it (#296), so they may run a little high, never low.
 */
export const CONTAINER_HEIGHT = 0.6;

/** How tall the fire's marker reaches (its logs and the flame). */
export const FIRE_HEIGHT = 0.6;

/**
 * How wide the things a marker points at are drawn on the ground, about, metres: the ring round
 * a marked thing in view (#397 rule 7). A node's is half its size, as Use's ring.
 */
export const CONTAINER_GROUND_RADIUS = 0.35;
export const PACK_GROUND_RADIUS = 0.35;
