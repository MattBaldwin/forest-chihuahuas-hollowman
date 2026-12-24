import CampPropType from '../../types/camp-prop';

/**
 * The lantern post (#280). It stands where the opening frame shows it best: 5.3 m ahead and right
 * of the first spawn (at +X, facing -Z), seen side-on with the arm against the trees, clear of
 * the player and the touch HUD in both orientations, and out of reach of the flashlight's
 * hot spot. The arm (the model's +X) points right, turned ~20° toward that view so the lantern
 * hangs a little in front of the post and lights its visible side. The collider is the post's
 * foot (0.28 m out at the base); the arm and lantern hang above head height. The lamp is the
 * hanging lantern's centre, so the light comes from it.
 */
export default CampPropType.define({
  id: 'camp-prop.lantern-post',
  name: 'Lantern Post',
  offset: [3.8, -5],
  yaw: -0.55,
  collider: { radius: 0.28, height: 3.1 },
  visual: { type: 'MODEL', model: 'models/lantern', scale: 0.12, lamp: [1.15, 2.16, 0] },
});
