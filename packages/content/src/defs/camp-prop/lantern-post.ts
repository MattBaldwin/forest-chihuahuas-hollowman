import CampPropType from '../../types/camp-prop';

/**
 * The lantern post beside the fire. It stands 3.25 m out, clear of the player spawn ring (2 m)
 * and the fire, turned so its arm reaches toward the fire (the arm runs along the model's +X).
 * The collider is the post's foot (0.28 m out at the base); the arm and lantern hang above head
 * height. The lamp is the hanging lantern's centre, so the light comes from it.
 */
export default CampPropType.define({
  id: 'camp-prop.lantern-post',
  name: 'Lantern Post',
  offset: [2.3, -2.3],
  yaw: (-3 * Math.PI) / 4,
  collider: { radius: 0.28, height: 3.1 },
  visual: { type: 'MODEL', model: 'models/lantern', scale: 0.12, lamp: [1.15, 2.16, 0] },
});
