import ResourceNodeType from '../../types/resource-node';

/** Dry branches and a few split rounds someone stacked and never came back for. */
export default ResourceNodeType.define({
  id: 'resource-node.deadfall-pile',
  name: 'Deadfall pile',
  verb: 'Gather',
  form: 'WOOD_PILE',
  size: [1.2, 1.8],
  color: '#7a6852',
  colorAlt: '#d4bb92',
  colorAccent: '#56603a',
  body: { shape: 'MOUND', length: 0.8, width: 0.7, height: 0.26 },
  gatherSeconds: 2.5,
  uses: 2,
  yields: [
    { item: 'item.stick', count: [1, 2] },
    { item: 'item.wood', count: [1, 2] },
  ],
  richness: 0.25,
  tool: { kind: 'CHOPPING', required: false, speed: 1.6 },
  respawn: { seconds: 300 },
  zones: [
    { zone: 'zone.campground-edge', weight: 0.9 },
    { zone: 'zone.whispering-pines', weight: 0.5 },
    { zone: 'zone.drowned-hollow', weight: 0.35 },
    { zone: 'zone.bone-orchard', weight: 0.3 },
    { zone: 'zone.hollowheart', weight: 0.2 },
  ],
});
