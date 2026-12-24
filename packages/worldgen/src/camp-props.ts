import type { CampPropDef } from '@fch/content';
import { sampleHeightmap } from './heightmap';
import type { CampProp, Heightmap, WorldPrimitive } from './types';

/**
 * The camp's fixed props (#280): the fire, the lantern post, the stash's crate, and later the tent and built
 * structures (#53, #55). Each stands on the ground at the camp centre (the world origin) plus its
 * offset, and has an upright cylinder collider in `worldColliders`, so the sim, the server,
 * prediction and the camera all see it.
 */

/** The fields worldgen reads (a `CampPropDef` satisfies this). */
export type CampPropSpec = Pick<
  CampPropDef,
  'id' | 'offset' | 'yaw' | 'minCampTier' | 'collider' | 'visual' | 'role'
>;

/** The camp tier a new world starts at. Higher tiers are built in play (#53). */
const STARTING_CAMP_TIER = 1;

/** The starting camp's props, in ID order (any input order gives the same world). */
export function placeCampProps(
  heightmap: Heightmap,
  specs: readonly CampPropSpec[] = [],
): CampProp[] {
  return specs
    .filter((s) => s.minCampTier <= STARTING_CAMP_TIER)
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((s) => {
      const [x, z] = s.offset;
      return {
        id: s.id,
        x,
        y: sampleHeightmap(heightmap, x, z),
        z,
        yaw: s.yaw,
        collider: s.collider,
        visual: s.visual,
        ...(s.role && { role: s.role }),
      };
    });
}

/** A camp prop as a static upright cylinder standing on the ground. */
export function campPropCollider(p: CampProp): WorldPrimitive {
  const { radius, height, standable } = p.collider;
  return {
    shape: { type: 'CYLINDER', halfHeight: height / 2, radius },
    position: { x: p.x, y: p.y + height / 2, z: p.z },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    ...(standable ? {} : { standable: false }),
  };
}
