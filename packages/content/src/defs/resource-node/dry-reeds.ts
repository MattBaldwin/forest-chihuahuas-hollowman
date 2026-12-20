import ResourceNodeType from '../../types/resource-node';

/** Dry reeds and split milkweed pods: strip them for fibre. */
export default ResourceNodeType.define({
  id: 'resource-node.dry-reeds',
  name: 'Dry Reeds',
  verb: 'Strip',
  form: 'FIBER_PATCH',
  size: [0.9, 1.4],
  color: '#b8a067',
  colorAlt: '#dccb98',
  colorAccent: '#5c3b22',
  gatherSeconds: 1.5,
  uses: 2,
  yields: [{ item: 'item.fiber', count: [2, 3] }],
  richness: 0.2,
  respawn: { seconds: 240 },
  zones: [
    { zone: 'zone.campground-edge', weight: 0.4 },
    { zone: 'zone.whispering-pines', weight: 0.35 },
    { zone: 'zone.drowned-hollow', weight: 0.5 },
    { zone: 'zone.bone-orchard', weight: 0.2 },
    { zone: 'zone.hollowheart', weight: 0.1 },
  ],
});
