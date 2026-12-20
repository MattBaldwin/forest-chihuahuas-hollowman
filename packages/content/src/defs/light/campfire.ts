import LightType from '../../types/light';

/**
 * The camp's fire (#32). Its fuel and how big it burns belong to the campfire issue, which makes
 * the fire a `LightSource`; until then it is an endless light of the starting camp's size.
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
