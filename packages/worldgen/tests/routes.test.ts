import { ZoneType, loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { TerrainQueries, coverageGrid, generateWorld, routeVariety, type ZoneSpec } from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

const ZONE_SETS: [string, readonly ZoneSpec[]][] = [
  ['the frozen fixture zones', FIXTURE_ZONES],
  // The zones the game ships (#149), so tuning them cannot quietly open a featureless route.
  ['the shipped zones', loadGameContent().all(ZoneType)],
];

describe('route variety', () => {
  // Bible → Exploration variety: "a mix of feature types along any route out of camp".
  it.each(ZONE_SETS)(
    'makes every route from camp to every ring cross at least two feature types (50 seeds, %s)',
    (_name, zones) => {
      for (let s = 0; s < 50; s++) {
        // A coarse heightmap and no vegetation: routes depend on terrain features only, which
        // depend on neither.
        const world = generateWorld({ seed: `route-${s}`, zones, cellSize: 50, vegetation: false });
        const grid = coverageGrid(new TerrainQueries(world), 4);
        for (const zone of world.zones) {
          expect(routeVariety(grid, zone.ring, world.zones), `seed ${s} ring ${zone.ring}`).toEqual(
            { fewestTypes: 2 },
          );
        }
      }
    },
    120_000,
  );

  it('detects a route that crosses fewer types', () => {
    const world = generateWorld({
      seed: 'route-x',
      zones: FIXTURE_ZONES,
      cellSize: 50,
      vegetation: false,
    });
    // Without its belts, the world has open routes outwards.
    const open = { ...world, features: world.features.filter((f) => f.role === 'SCATTER') };
    const grid = coverageGrid(new TerrainQueries(open), 4);
    expect(routeVariety(grid, 5, open.zones).fewestTypes).toBeLessThan(2);
  });
});
