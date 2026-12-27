import type { TerrainQueries, WorldData } from '@fch/worldgen';
import type { StartPlaceSpec } from './start-state';

/** A place to put a starting player: on the ground at (x, z), facing `yaw`. */
export interface StartSpot {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

/** What the search needs from the static world: the top of whatever stands at (x, z). */
export interface StaticGround {
  groundHeightAt(x: number, z: number): number | null;
}

/** Steepest ground a start may be on (rise over run, about 22°): well under the climb limit. */
const MAX_START_SLOPE = 0.4;
/** Sample spacing along each trail (metres). */
const STEP = 1;
/** How far round a spot must be clear of logs and rocks (metres; a capsule is 0.35 m). */
const CLEARANCE = 0.6;
/** Least gap between two players' starts (metres). */
const SPACING = 1.5;
/** A landmark start keeps out of the landmark's own footprint by this much (metres). */
const LANDMARK_MARGIN = 2;

interface Candidate extends StartSpot {
  score: number;
}

/**
 * Where a player starting at `place` stands, or null to start at camp as a new game does.
 *
 * Only trails are searched: worldgen runs them from the camp clearing out through every ring and
 * keeps them clear of trees, rocks and sites, so a spot on one can be walked to and from camp.
 * A spot must also be dry, gently sloped, inside the playable radius, and have no log or rock on
 * it. `ZONE` takes the spot nearest the middle of the zone's ring; `LANDMARK` the spot nearest
 * the landmark (null if this world has no such landmark). The player faces along the trail, away
 * from camp. `slot` spreads several players along the trail, each `SPACING` from the others.
 *
 * Deterministic: it depends only on the world and the arguments, never on a random draw.
 */
export function startSpot(
  world: WorldData,
  terrain: TerrainQueries,
  ground: StaticGround,
  place: StartPlaceSpec | undefined,
  slot = 0,
): StartSpot | null {
  if (!place || place.type === 'CAMP') return null;
  let ring: number;
  let score: (x: number, z: number) => number;
  let keepOut: (x: number, z: number) => boolean = () => false;
  if (place.type === 'ZONE') {
    const zone = world.zones.find((z) => z.id === place.zone);
    if (!zone) return null;
    ring = zone.ring;
    const middle = (zone.innerRadius + zone.outerRadius) / 2;
    score = (x, z) => Math.abs(Math.hypot(x, z) - middle);
  } else {
    const site = world.landmarks.find((l) => l.landmark === place.landmark);
    if (!site) return null;
    ring = site.ring;
    score = (x, z) => Math.hypot(x - site.x, z - site.z);
    keepOut = (x, z) => Math.hypot(x - site.x, z - site.z) < site.radius + LANDMARK_MARGIN;
  }

  const candidates: Candidate[] = [];
  const trails = [...world.trails].sort((a, b) => a.id - b.id);
  for (const trail of trails) {
    for (let i = 1; i < trail.points.length; i++) {
      const a = trail.points[i - 1]!;
      const b = trail.points[i]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (!(length > 0)) continue;
      // Outward along the trail: the end further from camp is ahead.
      const outward = Math.hypot(b.x, b.z) >= Math.hypot(a.x, a.z) ? 1 : -1;
      const yaw = Math.atan2(-(b.x - a.x) * outward, -(b.z - a.z) * outward);
      for (let d = 0; d < length; d += STEP) {
        const x = a.x + ((b.x - a.x) * d) / length;
        const z = a.z + ((b.z - a.z) * d) / length;
        if (terrain.ringAt(x, z) !== ring || keepOut(x, z)) continue;
        if (!usable(terrain, ground, x, z)) continue;
        candidates.push({ x, z, yaw, score: score(x, z) });
      }
    }
  }
  // Best first; ties keep trail and distance order (the sort is stable).
  candidates.sort((p, q) => p.score - q.score);

  const picked: Candidate[] = [];
  for (const c of candidates) {
    if (picked.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < SPACING)) continue;
    picked.push(c);
    if (picked.length > slot) return { x: c.x, z: c.z, yaw: c.yaw };
  }
  return null;
}

/** Dry, gentle, in bounds, and nothing standing on it within `CLEARANCE`. */
function usable(terrain: TerrainQueries, ground: StaticGround, x: number, z: number): boolean {
  if (!terrain.isInBounds(x, z)) return false;
  if (terrain.slopeAt(x, z) > MAX_START_SLOPE) return false;
  for (const [ox, oz] of [
    [0, 0],
    [CLEARANCE, 0],
    [-CLEARANCE, 0],
    [0, CLEARANCE],
    [0, -CLEARANCE],
  ] as const) {
    if (terrain.waterAt(x + ox, z + oz)) return false;
    const top = ground.groundHeightAt(x + ox, z + oz);
    if (top === null || top > terrain.heightAt(x + ox, z + oz) + 0.05) return false;
  }
  return true;
}
