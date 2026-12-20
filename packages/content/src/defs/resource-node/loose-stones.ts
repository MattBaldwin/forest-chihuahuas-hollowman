import ResourceNodeType from '../../types/resource-node';

/** Frost-heaved stones lying loose in the litter, easy to pry free. */
export default ResourceNodeType.define({
  id: 'resource-node.loose-stones',
  name: 'Loose Stones',
  verb: 'Gather',
  form: 'STONE_PILE',
  size: [1, 1.6],
  color: '#8f887c',
  colorAlt: '#6f6c65',
  colorAccent: '#a3a27c',
  gatherSeconds: 2,
  uses: 2,
  yields: [
    { item: 'item.stone', count: [1, 2] },
    { item: 'item.rock', count: [0, 1], chance: 0.6 },
  ],
  richness: 0.25,
  tool: { kind: 'PRYING', required: false, speed: 1.5 },
  respawn: { seconds: 420 },
  zones: [
    { zone: 'zone.campground-edge', weight: 0.6 },
    { zone: 'zone.whispering-pines', weight: 0.4 },
    { zone: 'zone.drowned-hollow', weight: 0.3 },
    { zone: 'zone.bone-orchard', weight: 0.3 },
    { zone: 'zone.hollowheart', weight: 0.25 },
  ],
});
