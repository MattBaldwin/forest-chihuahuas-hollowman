import { describe, expect, it } from 'vitest';
import { TerrainQueries, coverageGrid, generateWorld, routeVariety } from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

describe('route variety', () => {
  // Bible → Exploration variety: "a mix of feature types along any route out of camp".
  it('makes every route from camp to every ring cross at least two feature types (50 seeds)', () => {
    for (let s = 0; s < 50; s++) {
      // A coarse heightmap: routes depend on features only, which do not depend on cell size.
      const world = generateWorld({ seed: `route-${s}`, zones: FIXTURE_ZONES, cellSize: 50 });
      const grid = coverageGrid(new TerrainQueries(world), 4);
      for (const zone of world.zones) {
        expect(routeVariety(grid, zone.ring, world.zones), `seed ${s} ring ${zone.ring}`).toEqual({
          fewestTypes: 2,
        });
      }
    }
  }, 120_000);

  it('detects a route that crosses fewer types', () => {
    const world = generateWorld({ seed: 'route-x', zones: FIXTURE_ZONES, cellSize: 50 });
    // Without its belts, the world has open routes outwards.
    const open = { ...world, features: world.features.filter((f) => f.role === 'SCATTER') };
    const grid = coverageGrid(new TerrainQueries(open), 4);
    expect(routeVariety(grid, 5, open.zones).fewestTypes).toBeLessThan(2);
  });
});
