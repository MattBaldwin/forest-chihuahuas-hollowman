import ResourceNodeType from '../../types/resource-node';

/** A heap of rusted junk dumped in the woods: cans, a bed frame, a car door. Worth digging through. */
export default ResourceNodeType.define({
  id: 'resource-node.rusted-scrap',
  name: 'Rusted scrap',
  verb: 'Search',
  form: 'SCRAP_HEAP',
  size: [1.4, 2.2],
  color: '#a65a2a',
  colorAlt: '#6c6a63',
  colorAccent: '#56604a',
  body: { shape: 'MOUND', length: 0.85, width: 0.75, height: 0.27 },
  gatherSeconds: 3,
  uses: 2,
  yields: [
    { item: 'item.scrap-metal', count: [1, 2] },
    { item: 'item.cloth', count: [1, 1], chance: 0.4 },
    { item: 'item.flashlight-battery', count: [1, 1], chance: 0.25, minRing: 3 },
  ],
  richness: 0.35,
  tool: { kind: 'PRYING', required: false, speed: 1.5 },
  respawn: { seconds: 900 },
  zones: [
    { zone: 'zone.campground-edge', weight: 0.08 },
    { zone: 'zone.whispering-pines', weight: 0.15 },
    { zone: 'zone.drowned-hollow', weight: 0.2 },
    { zone: 'zone.bone-orchard', weight: 0.25 },
    { zone: 'zone.hollowheart', weight: 0.2 },
  ],
});
