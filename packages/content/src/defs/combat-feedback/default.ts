import CombatFeedbackType from '../../types/combat-feedback';

/**
 * Agent's choice (#251), tuned on iPhone 13 landscape captures from the default follow camera.
 * The block flash is the flame-core warm white; the hit flash a small, quick bone white (any
 * background, no gore); the fade rim is the moonlight's cold rim.
 */
export default CombatFeedbackType.define({
  id: 'combat-feedback.default',
  sparkMinPx: 5,
  blockFlash: { px: 64, seconds: 0.16, color: '#ffd9a0', strength: 2 },
  hitFlash: { px: 26, seconds: 0.08, color: '#f3e9dc', strength: 1.1 },
  hurtFlash: { px: 18, seconds: 0.08, color: '#ff5a2a', strength: 1.1 },
  bloodMinPx: { MINIMAL: 3, LIGHT: 4, FULL: 5 },
  mistMinPx: { MINIMAL: 8, LIGHT: 12, FULL: 16 },
  adultDrops: {
    perDroplet: 3,
    smallMinPx: 1.5,
    smallMaxPx: 2,
    largeShare: 0.17,
    streakShare: 0.2,
    streakAspect: 3.2,
    shadeMin: 0.65,
  },
  fadeRim: { color: '#c9d8e6', strength: 0.7, power: 2.5, opacity: 0.7 },
  sounds: { swing: 'sound.weapon-whoosh', blow: 'sound.blow-body' },
  blockNudge: { shake: 0.35, hitStopMs: 60 },
});
