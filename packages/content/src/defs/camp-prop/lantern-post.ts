import CampPropType from '../../types/camp-prop';

/**
 * The lantern post beside the fire. It stands 3.25 m out, clear of the player spawn ring (2 m)
 * and the fire. The collider is the post's foot (0.28 m out at the base); its arm and lantern
 * hang above head height.
 */
export default CampPropType.define({
  id: 'camp-prop.lantern-post',
  name: 'Lantern Post',
  offset: [2.3, -2.3],
  collider: { radius: 0.28, height: 3.1 },
  visual: { type: 'MODEL', model: 'models/lantern', scale: 0.12, lamp: [0, 2.2, 0.6] },
});
