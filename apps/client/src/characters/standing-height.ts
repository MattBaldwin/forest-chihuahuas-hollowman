/**
 * How far the simulation's round foot hangs above the ground on a slope (metres): its radius, and
 * the gap it keeps. What is more than that stands on something: a log, a stone, a crate (#483).
 */
const FOOT_ROUND = 0.35;
const FOOT_GAP = 0.02;
/**
 * Above this much more it stands on something, fully so from the second on (metres). Less may be the
 * drawn terrain lying a little lower than the simulation's: feet reach down for that.
 */
const STANDS_ON = [0.1, 0.18] as const;

/**
 * How much higher than the terrain someone stands whom the simulation has at `at` (metres). The
 * terrain is all `groundAt` knows: without this, whoever stands on a log is drawn sunk into it.
 */
export function standingHeight(
  at: { readonly x: number; readonly y: number; readonly z: number },
  groundAt: (x: number, z: number) => number,
): number {
  const { x, y, z } = at;
  let above = y - groundAt(x, z) - FOOT_GAP;
  // NaN: no ground there yet.
  if (!(above > STANDS_ON[0])) return 0;
  const r = FOOT_ROUND;
  const slope = Math.hypot(
    groundAt(x + r, z) - groundAt(x - r, z),
    groundAt(x, z + r) - groundAt(x, z - r),
  );
  above -= r * (Math.hypot(1, slope / (2 * r)) - 1);
  const t = Math.min(1, (above - STANDS_ON[0]) / (STANDS_ON[1] - STANDS_ON[0]));
  return t > 0 ? above * t * t * (3 - 2 * t) : 0;
}
