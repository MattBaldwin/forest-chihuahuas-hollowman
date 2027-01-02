import LightType from '../../types/light';

/**
 * Every player's flashlight (#32): a narrow beam from the hand, on from the start (#375), except by day (#397). One
 * battery (`LIGHT_CHARGE` 100) lasts about 1111 s switched on: left on from the start, it lasts
 * past the first night's dawn in every preset (single player's day, dusk, night and dawn are
 * 1065 s). That is 3.7 to 6.2 nights of light per battery; scarcity is #99's to tune (supervisor
 * decision on #375). `tests/flashlight-battery.test.ts` keeps it past night one.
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
  // Off when a player starts out by day; switched on by hand, or lit when starting at dusk or
  // night (#397 blind review).
  offInDaylight: true,
  fuel: { capacity: 100, drainPerSecond: 0.09 },
  // The last minute falters before it dies (#380; agent's choice).
  low: { secondsLeft: 60 },
});
