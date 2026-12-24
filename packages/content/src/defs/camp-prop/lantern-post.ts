import CampPropType from '../../types/camp-prop';

/**
 * The lantern post beside the fire. It stands 3.25 m out, front left of the fire as the first
 * player spawns (at +X, facing -Z), clear of the spawn ring (2 m) and out of that first view's
 * flashlight. It is turned so its arm reaches toward the fire (the arm runs along the model's +X).
 * The collider is the post's foot (0.28 m out at the base); the arm and lantern hang above head
 * height. The lamp is the hanging lantern's centre, so the light comes from it.
 */
export default CampPropType.define({
  id: 'camp-prop.lantern-post',
  name: 'Lantern Post',
  offset: [-2.3, -2.3],
  yaw: -Math.PI / 4,
  collider: { radius: 0.28, height: 3.1 },
  visual: { type: 'MODEL', model: 'models/lantern', scale: 0.12, lamp: [1.15, 2.16, 0] },
});
