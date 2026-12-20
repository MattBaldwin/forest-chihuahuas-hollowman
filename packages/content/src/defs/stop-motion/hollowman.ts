import StopMotionType from '../../types/stop-motion';

/**
 * The Hollowman's stop-motion (#137). Agent's choice of numbers: he holds dead still for
 * 0.4–1.6 s, then covers 0.5–1.4 m in two frames at 30 fps. One jerk in four skips ahead
 * (×2.2), so he is closer than the last one promised.
 */
export default StopMotionType.define({
  id: 'stop-motion.hollowman',
  travel: {
    hold: { min: 0.4, max: 1.6 },
    snapSeconds: 0.066,
    step: { min: 0.5, max: 1.4 },
    skipAhead: { chance: 0.25, factor: 2.2 },
    stopDistance: 1.6,
  },
  headTrack: {
    hold: { min: 0.7, max: 2.4 },
    snapSeconds: 0.1,
    maxYawDeg: 110, // past a human neck (~80°): #137
    maxPitchDeg: 30,
    tiltDeg: 50, // past a human neck (~40°): #137
    range: 40,
  },
  eyeTrackDeg: 14,
  fingerFlex: {
    hold: { min: 0.25, max: 1.3 },
    snapSeconds: 0.05,
    amount: { min: 0.05, max: 0.85 },
  },
  snapSounds: ['audio/creature/branch-snap', 'audio/creature/wood-creak'],
});
