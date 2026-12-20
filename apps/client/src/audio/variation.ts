/**
 * Picks a variation from a sound's pool (#75): weighted, and never the one that played last
 * time (unless the pool has only one).
 */
export interface Weighted {
  weight: number;
}

/** Index of the variation to play. `random` returns [0, 1). */
export function pickVariation(
  pool: readonly Weighted[],
  last: number,
  random: () => number,
): number {
  if (pool.length <= 1) return 0;
  let total = 0;
  for (let i = 0; i < pool.length; i++) if (i !== last) total += pool[i]!.weight;
  let r = random() * total;
  for (let i = 0; i < pool.length; i++) {
    if (i === last) continue;
    r -= pool[i]!.weight;
    if (r < 0) return i;
  }
  // Floating-point remainder: the last eligible one.
  return last === pool.length - 1 ? pool.length - 2 : pool.length - 1;
}
