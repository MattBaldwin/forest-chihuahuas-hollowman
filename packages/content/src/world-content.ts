import type { ContentRegistry } from './registry';
import CampPropType from './types/camp-prop';
import GroundCoverType from './types/ground-cover';
import LandmarkType from './types/landmark';
import PoiType from './types/poi';
import PoiPartType from './types/poi-part';
import ResourceNodeType from './types/resource-node';
import TreeSpeciesType from './types/tree-species';
import ZoneType from './types/zone';

/**
 * Everything worldgen reads, from a registry: pass it to `generateWorld({ seed, ...content })`
 * in `@fch/worldgen`. Every list is in ID order, so every machine generates the same world.
 */
export function worldContent(registry: ContentRegistry) {
  return {
    zones: registry.all(ZoneType),
    treeSpecies: registry.all(TreeSpeciesType),
    groundCover: registry.all(GroundCoverType),
    pois: registry.all(PoiType),
    poiParts: registry.all(PoiPartType),
    landmarks: registry.all(LandmarkType),
    resourceNodes: registry.all(ResourceNodeType),
    campProps: registry.all(CampPropType),
  };
}
export type WorldContent = ReturnType<typeof worldContent>;
