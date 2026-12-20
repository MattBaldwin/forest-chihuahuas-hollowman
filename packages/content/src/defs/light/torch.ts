import LightType from '../../types/light';

/** A burning torch (#32): warm light all around, 240 s of pitch (the torch item's duration). */
export default LightType.define({
  id: 'light.torch',
  name: 'Torch',
  radius: 8,
  intensity: 1,
  coneDegrees: 360,
  height: 1.4,
  toggleable: false,
  startsOn: true,
  fuel: { capacity: 240, drainPerSecond: 1 },
});
