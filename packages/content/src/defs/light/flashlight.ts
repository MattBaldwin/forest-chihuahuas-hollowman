import LightType from '../../types/light';

/**
 * Every player's flashlight (#32): a narrow beam from the hand. One battery (`LIGHT_CHARGE` 100)
 * lasts 400 s switched on, about two thirds of a Standard night (agent's choice; balance pass).
 * The cone is the beam the client draws (`look.flashlight.angleDeg`, 16° each side; #44): what a
 * player sees lit is what the sim counts as lit, for creatures that answer light.
 */
export default LightType.define({
  id: 'light.flashlight',
  name: 'Flashlight',
  radius: 18,
  intensity: 1,
  coneDegrees: 32,
  height: 1.3,
  toggleable: true,
  startsOn: false,
  fuel: { capacity: 100, drainPerSecond: 0.25 },
});
