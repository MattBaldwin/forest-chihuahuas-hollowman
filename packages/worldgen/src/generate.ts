import { createRng } from '@fch/shared';
import { detCos, detSin } from './det-math';
import { BaseTerrain } from './base-terrain';
import { FeatureIndex } from './feature-index';
import { generateFeatures, planBelts } from './features';
import { buildHeightmap } from './heightmap';
import { CAMP_CLEARING_RADIUS, RIM_WIDTH, RingMap, sortZones, toLayout } from './layout';
import { logCollider, placeLogs } from './logs';
import { TerrainQueries } from './queries';
import { scatterResourceNodes, type Circle } from './scenery/resource-nodes';
import { SegmentGrid } from './scenery/segments';
import { placeLandmarks, placePois, type SiteContext } from './scenery/sites';
import { TRAIL_HALF_WIDTH, planTrails } from './scenery/trails';
import { LANE_HALF_WIDTH, placeTrailside, sightLanes } from './scenery/trailside';
import { placeThickets } from './scenery/thickets';
import { TRAIL_MARGIN, scatterCover, scatterTrees } from './scenery/vegetation';
import {
  WORLDGEN_VERSION,
  type Blocker,
  type CoverSet,
  type GroundCoverSpec,
  type Heightmap,
  type LandmarkSpec,
  type Log,
  type PoiPartSpec,
  type PoiSpec,
  type ResourceNodeSpec,
  type TreeSet,
  type TreeSpeciesSpec,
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
  /** Tree species the zones' `vegetation.trees` mixes refer to (content ID order). */
  treeSpecies?: readonly TreeSpeciesSpec[];
  /** Rocks and undergrowth the zones' `vegetation.groundCover` mixes refer to. */
  groundCover?: readonly GroundCoverSpec[];
  /** Kinds of point of interest, and the parts they are assembled from. */
  pois?: readonly PoiSpec[];
  poiParts?: readonly PoiPartSpec[];
  landmarks?: readonly LandmarkSpec[];
  /** Kinds of gatherable resource node, and where each grows (#34). */
  resourceNodes?: readonly ResourceNodeSpec[];
  /** Skip trees, rocks and undergrowth (tests that only need sites and trails). */
  vegetation?: boolean;
  /**
   * Place the `TRAILSIDE` kinds of point of interest beside the trails (#442). Off unless a world
   * asks for them: the sight lanes, spacing and trodden ground apply either way, but the finds
   * wait for models that read from the path (#450) and the new look's larger map (#345).
   */
  trailsideFinds?: boolean;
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
  const rng = createRng(`worldgen:${p.seed}`);
  const logs = placeLogs(p.features, heightmap, rng.fork('logs'));
  const world: WorldData = {
    version: WORLDGEN_VERSION,
    seed: p.seed,
    radius: p.radius,
    campClearingRadius: CAMP_CLEARING_RADIUS,
    zones: p.layout,
    heightmap,
    features: p.features,
    logs,
    trails: [],
    landmarks: [],
    pois: [],
    trees: emptyTrees(),
    cover: emptyCover(),
    thickets: [],
    blockers: [],
    resourceNodes: [],
  };
  placeScenery(world, p.zones, options, rng.fork('scenery'));
  return world;
}

/**
 * Trails, landmarks, points of interest, then trees, rocks and undergrowth around them
 * (ADR 0017). Trails go first so everything else keeps off them; deadfall logs that would block
 * a trail are cleared.
 */
function placeScenery(
  world: WorldData,
  zones: readonly ZoneSpec[],
  options: GenerateWorldOptions,
  rng: ReturnType<typeof createRng>,
): void {
  const q = new TerrainQueries(world);
  world.trails = planTrails(world.seed, q, rng.fork('trails'));
  const trails = new SegmentGrid(
    world.trails.map((t) => t.points),
    80,
  );
  world.logs = world.logs.filter((log) => !logBlocksTrail(log, trails));
  const ctx: SiteContext = { q, trails, occupied: [], blockers: [] };
  world.landmarks = placeLandmarks(ctx, byId(options.landmarks), rng.fork('landmarks'));
  world.pois = placePois(ctx, zones, byId(options.pois), byId(options.poiParts), rng.fork('pois'));
  // Small finds beside the trails where the world asks for them, then sight lanes from the trails
  // to every site near one (#442): no trunk, big rock or big shrub stands in a lane.
  if (options.trailsideFinds) {
    world.pois.push(
      ...placeTrailside(
        ctx,
        zones,
        world.trails,
        byId(options.pois),
        byId(options.poiParts),
        world.pois.length,
        rng.fork('trailside'),
      ),
    );
  }
  const lanes = new SegmentGrid(sightLanes(world.trails, [...world.landmarks, ...world.pois]), 8);
  const blockers: Blocker[] = ctx.blockers;
  if (options.vegetation !== false) {
    const scatter = {
      seed: world.seed,
      q,
      zones,
      trails,
      trailHalfWidth: TRAIL_HALF_WIDTH,
      sites: ctx.occupied,
      extent: world.radius + RIM_WIDTH * 0.5,
      lanes,
      laneHalfWidth: LANE_HALF_WIDTH,
    };
    world.thickets = placeThickets(scatter, rng.fork('thickets'));
    world.trees = scatterTrees(
      { ...scatter, thickets: world.thickets },
      byId(options.treeSpecies),
      rng.fork('trees'),
    );
    world.cover = scatterCover(scatter, byId(options.groundCover), blockers, rng.fork('cover'));
  }
  world.blockers = blockers;
  world.resourceNodes = scatterResourceNodes(
    {
      ground: q,
      zones,
      extent: world.radius,
      campClearingRadius: world.campClearingRadius,
      trailDistance: (x, z) => trails.distance(x, z),
      trailHalfWidth: TRAIL_HALF_WIDTH,
      sites: ctx.occupied,
      obstacles: obstaclesOf(world),
    },
    byId(options.resourceNodes),
    rng.fork('resource-nodes'),
  );
}

/** Every trunk, rock, site part and log as circles on the ground (logs as a row of them). */
function obstaclesOf(world: WorldData): Circle[] {
  const out: Circle[] = [];
  const t = world.trees;
  for (let i = 0; i < t.x.length; i++) {
    out.push({ x: t.x[i] as number, z: t.z[i] as number, radius: t.radius[i] as number });
  }
  for (const b of world.blockers) out.push({ x: b.x, z: b.z, radius: b.radius });
  for (const log of world.logs) {
    const steps = Math.max(1, Math.ceil(log.length / (2 * log.radius + 0.5)));
    const ex = detCos(log.yaw) * log.length;
    const ez = detSin(log.yaw) * log.length;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps - 0.5;
      out.push({ x: log.x + ex * f, z: log.z + ez * f, radius: log.radius + 0.2 });
    }
  }
  return out;
}

/** Content in ID order, so the same content in any order makes the same world. */
function byId<T extends { id: string }>(list: readonly T[] | undefined): T[] {
  return [...(list ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function logBlocksTrail(log: Log, trails: SegmentGrid): boolean {
  const ex = (detCos(log.yaw) * log.length) / 2;
  const ez = (detSin(log.yaw) * log.length) / 2;
  for (let i = 0; i <= 6; i++) {
    const t = i / 3 - 1;
    if (
      trails.distance(log.x + ex * t, log.z + ez * t) <
      TRAIL_HALF_WIDTH + TRAIL_MARGIN + log.radius
    ) {
      return true;
    }
  }
  return false;
}

export function emptyTrees(): TreeSet {
  return {
    species: [],
    kinds: [],
    perches: [],
    speciesIndex: new Uint8Array(0),
    x: new Float32Array(0),
    y: new Float32Array(0),
    z: new Float32Array(0),
    yaw: new Float32Array(0),
    height: new Float32Array(0),
    radius: new Float32Array(0),
  };
}

export function emptyCover(): CoverSet {
  return {
    kinds: [],
    kind: new Uint8Array(0),
    x: new Float32Array(0),
    y: new Float32Array(0),
    z: new Float32Array(0),
    yaw: new Float32Array(0),
    size: new Float32Array(0),
  };
}

/** Fraction of a tree's height its trunk collider covers (the rest is crown). */
export const TRUNK_COLLIDER_HEIGHT = 0.5;

/** A tree trunk as a static upright cylinder: base radius, half the tree's height. */
export function treeCollider(trees: TreeSet, i: number): WorldPrimitive {
  const h = (trees.height[i] as number) * TRUNK_COLLIDER_HEIGHT;
  return {
    shape: { type: 'CYLINDER', halfHeight: h / 2, radius: trees.radius[i] as number },
    position: {
      x: trees.x[i] as number,
      y: (trees.y[i] as number) + h / 2,
      z: trees.z[i] as number,
    },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  };
}

/** A blocker (big rock, solid part of a site) as a static upright cylinder. */
export function blockerCollider(b: Blocker): WorldPrimitive {
  return {
    shape: { type: 'CYLINDER', halfHeight: b.height / 2, radius: b.radius },
    position: { x: b.x, y: b.y + b.height / 2, z: b.z },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  };
}

/**
 * Static collision for the sim: the terrain heightfield, a capsule per log, a cylinder per tree
 * trunk, and a cylinder per blocker (big rocks, the solid parts of sites).
 */
export function worldColliders(world: WorldData): {
  heightfields: Heightmap[];
  primitives: WorldPrimitive[];
} {
  const primitives = world.logs.map(logCollider);
  for (let i = 0; i < world.trees.x.length; i++) primitives.push(treeCollider(world.trees, i));
  for (const b of world.blockers) primitives.push(blockerCollider(b));
  if (world.solids) primitives.push(...world.solids);
  return { heightfields: [world.heightmap], primitives };
}
