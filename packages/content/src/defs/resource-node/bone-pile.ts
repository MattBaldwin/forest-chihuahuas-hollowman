import ResourceNodeType from '../../types/resource-node';

/** Bones half sunk in the leaves, too many and too long to be a deer's. */
export default ResourceNodeType.define({
  id: 'resource-node.bone-pile',
  name: 'Bone pile',
  verb: 'Search',
  form: 'BONE_PILE',
  size: [1.2, 1.8],
  color: '#f0e9d8',
  colorAlt: '#b9a988',
  colorAccent: '#6e5a44',
  body: { shape: 'MOUND', length: 0.7, width: 0.45, height: 0.12 },
  gatherSeconds: 2.5,
  uses: 2,
  yields: [
    { item: 'item.bone', count: [1, 3] },
    { item: 'item.lucky-acorn', count: [1, 1], chance: 0.05, minRing: 4 },
  ],
  richness: 0.3,
  respawn: { seconds: 900 },
  zones: [
    { zone: 'zone.drowned-hollow', weight: 0.1 },
    { zone: 'zone.bone-orchard', weight: 0.35 },
    { zone: 'zone.hollowheart', weight: 0.35 },
  ],
});
