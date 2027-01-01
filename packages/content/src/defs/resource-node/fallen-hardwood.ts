import ResourceNodeType from '../../types/resource-node';

/** A whole oak trunk down across the leaves: real firewood, if you brought something to cut it. */
export default ResourceNodeType.define({
  id: 'resource-node.fallen-hardwood',
  name: 'Fallen hardwood',
  verb: 'Chop',
  form: 'LOG',
  size: [3, 4.5],
  color: '#77624d',
  colorAlt: '#cfa775',
  colorAccent: '#4f5c30',
  body: { shape: 'LOG', length: 1, width: 0.17, height: 0.15 },
  gatherSeconds: 4,
  uses: 3,
  yields: [{ item: 'item.wood', count: [2, 3] }],
  richness: 0.3,
  tool: { kind: 'CHOPPING', required: true, speed: 1 },
  respawn: { seconds: 600 },
  zones: [
    { zone: 'zone.campground-edge', weight: 0.25 },
    { zone: 'zone.whispering-pines', weight: 0.2 },
    { zone: 'zone.drowned-hollow', weight: 0.15 },
    { zone: 'zone.bone-orchard', weight: 0.15 },
  ],
});
