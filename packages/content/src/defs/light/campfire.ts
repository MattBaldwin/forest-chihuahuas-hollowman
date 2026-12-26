import LightType from '../../types/light';

/**
 * The camp's fire (#32). Where the sim simulates the fire (#52, `campfire.camp`), its fuel and
 * radius come from the campfire content and change as it burns; these are its brightness, cone
 * and height.
 */
export default LightType.define({
  id: 'light.campfire',
  name: 'Campfire',
  radius: 10,
  intensity: 1.5,
  coneDegrees: 360,
  height: 0.6,
  toggleable: false,
  startsOn: true,
});
