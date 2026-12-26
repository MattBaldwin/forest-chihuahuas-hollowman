import LightType from '../../types/light';

/**
 * Every player's flashlight (#32): a narrow beam from the hand, on from the start (#375). One
 * battery (`LIGHT_CHARGE` 100) lasts 400 s switched on, about one and two thirds of a Standard
 * night (agent's choice; balance pass).
 * The cone is the widest beam the client draws: 19° each side on a phone held upright
 * (`look.flashlight.upright.angleDeg`), 16° otherwise (`look.flashlight.angleDeg`; #44). Whatever a
 * player sees lit counts as lit for creatures that answer light; a sideways beam errs a few degrees
 * in the player's favour.
 */
export default LightType.define({
  id: 'light.flashlight',
  name: 'Flashlight',
  radius: 18,
  intensity: 1,
  coneDegrees: 38,
  height: 1.3,
  toggleable: true,
  startsOn: true,
  fuel: { capacity: 100, drainPerSecond: 0.25 },
});
