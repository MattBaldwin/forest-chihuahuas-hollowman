import { createRng } from '@fch/shared';
import { BaseTerrain } from './base-terrain';
import { FeatureIndex } from './feature-index';
import { generateFeatures, planBelts } from './features';
import { buildHeightmap } from './heightmap';
import { CAMP_CLEARING_RADIUS, RIM_WIDTH, RingMap, sortZones, toLayout } from './layout';
import { logCollider, placeLogs } from './logs';
import {
  WORLDGEN_VERSION,
  type Heightmap,
  type TerrainFeature,
  type WorldData,
  type WorldPrimitive,
  type ZoneLayout,
  type ZoneSpec,
} from './types';

/** Heightmap cell size in metres (agent's choice: detail vs. memory and generation time). */
export const DEFAULT_CELL_SIZE = 4;

export interface GenerateWorldOptions {
  seed: string;
  /** Zone content, any order (rings 1..N). */
  zones: readonly ZoneSpec[];
  cellSize?: number;
}

interface Plan {
  seed: string;
  zones: ZoneSpec[];
  layout: ZoneLayout[];
  base: BaseTerrain;
  features: TerrainFeature[];
  radius: number;
}

function plan({ seed, zones: input }: GenerateWorldOptions): Plan {
  const zones = sortZones(input);
  const layout = toLayout(zones);
  const rng = createRng(`worldgen:${seed}`);
  const rings = new RingMap(seed, layout);
  const belts = planBelts(zones, rng.fork('belts'));
  const valleys = belts.map((b) => ({ radius: b.waterRadius, halfWidth: b.amplitude + 30 }));
  const base = new BaseTerrain(seed, zones, rings, valleys);
  const features = generateFeatures(seed, zones, belts, base, rng.fork('features'));
  return { seed, zones, layout, base, features, radius: base.radius };
}

/**
 * Generate the world for a seed: the heightmap (rolling hills per zone, a flat camp clearing,
 * a steep rim at the edge), every terrain feature, and the deadfall logs. Deterministic and
 * bit-identical on every JS engine.
 */
export function generateWorld(options: GenerateWorldOptions): WorldData {
  const p = plan(options);
  const extent = p.radius + RIM_WIDTH + 10;
  const index = new FeatureIndex(p.features, extent + 60);
  const heightmap = buildHeightmap(p.base, index, extent, options.cellSize ?? DEFAULT_CELL_SIZE);
  const logs = placeLogs(p.features, heightmap, createRng(`worldgen:${p.seed}`).fork('logs'));
  return {
    version: WORLDGEN_VERSION,
    seed: p.seed,
    radius: p.radius,
    campClearingRadius: CAMP_CLEARING_RADIUS,
    zones: p.layout,
    heightmap,
    features: p.features,
    logs,
  };
}

/** Static collision for the sim: the terrain heightfield plus a capsule per log. */
export function worldColliders(world: WorldData): {
  heightfields: Heightmap[];
  primitives: WorldPrimitive[];
} {
  return { heightfields: [world.heightmap], primitives: world.logs.map(logCollider) };
}
