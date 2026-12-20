/**
 * Where a ping lands (#87): the first point a view ray meets the ground, kept within the ping
 * type's range of the player. Pure maths on plain vectors (the scene supplies the ray and the
 * terrain height); the authority checks the result again and decides.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Ray-march step, metres: fine enough not to tunnel through a ridge's crest. */
const STEP = 0.5;
/** Bisection rounds once the ray is under the ground (0.5 m / 2⁸ ≈ 2 mm). */
const REFINE = 8;
/** Stay a little inside the authority's range so rounding never tips a ping over it. */
export const RANGE_MARGIN = 0.98;

/**
 * The first point along `origin + t·dir` (t ≤ `maxDistance`, `dir` normalized) at or under the
 * ground, refined onto it. A ray that never meets the ground (aimed at the sky) lands under its
 * farthest point instead, so a ping always lands somewhere the player was looking.
 */
export function rayToGround(
  origin: Vec3,
  dir: Vec3,
  heightAt: (x: number, z: number) => number,
  maxDistance: number,
): Vec3 {
  const at = (t: number): Vec3 => ({
    x: origin.x + dir.x * t,
    y: origin.y + dir.y * t,
    z: origin.z + dir.z * t,
  });
  const below = (p: Vec3) => p.y <= heightAt(p.x, p.z);
  if (below(origin)) return { ...origin, y: heightAt(origin.x, origin.z) };
  let prev = 0;
  for (let t = STEP; t <= maxDistance + STEP; t += STEP) {
    const tt = Math.min(t, maxDistance);
    if (below(at(tt))) {
      let lo = prev;
      let hi = tt;
      for (let i = 0; i < REFINE; i++) {
        const mid = (lo + hi) / 2;
        if (below(at(mid))) hi = mid;
        else lo = mid;
      }
      const hit = at(hi);
      return { x: hit.x, y: heightAt(hit.x, hit.z), z: hit.z };
    }
    prev = tt;
    if (tt === maxDistance) break;
  }
  const far = at(maxDistance);
  return { x: far.x, y: heightAt(far.x, far.z), z: far.z };
}

/**
 * `point`, pulled back toward `player` (horizontally) to within `range` (less the margin), on the
 * ground.
 */
export function withinRange(
  player: Vec3,
  point: Vec3,
  range: number,
  heightAt: (x: number, z: number) => number,
): Vec3 {
  const dx = point.x - player.x;
  const dz = point.z - player.z;
  const d = Math.hypot(dx, dz);
  const max = range * RANGE_MARGIN;
  if (d <= max) return point;
  const x = player.x + (dx / d) * max;
  const z = player.z + (dz / d) * max;
  return { x, y: heightAt(x, z), z };
}

/** Horizontal distance, metres (what a marker shows). */
export function groundDistance(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}
