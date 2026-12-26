import { ZoneType, loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import {
  DEEP_WATER_DEPTH,
  TerrainQueries,
  coverageGrid,
  generateWorld,
  routeVariety,
} from '../src';

const zones = loadGameContent().all(ZoneType);

describe('worldgen from the shipped zone content', () => {
  it('keeps fordable water shallower than DEEP_WATER_DEPTH and deep water deeper', () => {
    for (const zone of zones) {
      expect(zone.terrain.water.shallowDepth[1]).toBeLessThan(DEEP_WATER_DEPTH);
      expect(zone.terrain.water.deepDepth[0]).toBeGreaterThan(DEEP_WATER_DEPTH);
    }
  });

  // One test per seed, so each has the time limit to itself on a busy machine (#334).
  it.each(['content-1', 'content-2', 'content-3'])(
    'generates five rings whose routes out of camp cross at least two feature types (%s)',
    (seed) => {
      const world = generateWorld({ seed, zones, cellSize: 50 });
      expect(world.zones).toHaveLength(5);
      const grid = coverageGrid(new TerrainQueries(world));
      for (const zone of world.zones) {
        expect(routeVariety(grid, zone.ring, world.zones).fewestTypes).toBe(2);
      }
    },
  );
});
