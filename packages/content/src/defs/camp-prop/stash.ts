import CampPropType from '../../types/camp-prop';

/** Where the stash stands: beside the fire, behind the first spawn, clear of the spawn ring. */
const OFFSET: [number, number] = [-2.6, 2.4];

/**
 * The shared camp stash's crate (#38): a wooden crate, 1 m long, 0.5 m deep and 0.42 m tall,
 * turned so its front (the model's +Z) faces the fire. Too tall to step onto, so players walk
 * round it; the stash is reached from its collider's edge.
 */
export default CampPropType.define({
  id: 'camp-prop.stash',
  name: 'Camp Stash',
  offset: OFFSET,
  yaw: Math.atan2(-OFFSET[0], -OFFSET[1]),
  collider: { radius: 0.5, height: 0.42 },
  visual: { type: 'MODEL', model: 'models/camp-stash' },
  role: 'STASH',
});
