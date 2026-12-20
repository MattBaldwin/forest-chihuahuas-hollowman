import LightType from '../../types/light';

/** An oil lantern (#32): a soft pool of light, ten minutes of oil, and it can be shuttered. */
export default LightType.define({
  id: 'light.lantern',
  name: 'Lantern',
  radius: 6,
  intensity: 1,
  coneDegrees: 360,
  height: 1.1,
  toggleable: true,
  startsOn: true,
  fuel: { capacity: 600, drainPerSecond: 1 },
});
