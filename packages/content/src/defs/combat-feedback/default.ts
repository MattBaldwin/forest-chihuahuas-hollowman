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
  sounds: {
    swing: 'sound.weapon-whoosh',
    blow: 'sound.blow-body',
    blows: [
      {
        strikes: ['WOOD'],
        struck: ['FLESH'],
        light: 'sound.blow-stick-body-light',
        chain: 'sound.blow-stick-body-chain',
        heavy: 'sound.blow-stick-body-heavy',
        kill: 'sound.blow-stick-body-kill',
      },
      {
        strikes: ['FIST', 'CLAWS'],
        struck: ['FLESH', 'WOOD', 'ARMS'],
        light: 'sound.blow-fist-body-light',
        chain: 'sound.blow-fist-body-chain',
        heavy: 'sound.blow-fist-body-heavy',
        kill: 'sound.blow-fist-body-kill',
      },
      {
        strikes: ['STONE'],
        struck: ['FLESH'],
        light: 'sound.blow-rock-body-light',
        chain: 'sound.blow-rock-body-chain',
        heavy: 'sound.blow-rock-body-heavy',
        kill: 'sound.blow-rock-body-kill',
      },
      {
        strikes: ['HEAVY'],
        struck: ['FLESH'],
        light: 'sound.blow-maul-body-light',
        chain: 'sound.blow-maul-body-chain',
        heavy: 'sound.blow-maul-body-heavy',
        kill: 'sound.blow-maul-body-kill',
      },
      {
        strikes: ['WOOD', 'STONE', 'HEAVY'],
        struck: ['WOOD'],
        light: 'sound.blow-stick-wood-light',
        chain: 'sound.blow-stick-wood-chain',
        heavy: 'sound.blow-stick-wood-heavy',
        kill: 'sound.blow-stick-wood-kill',
      },
      {
        strikes: ['FIST', 'WOOD', 'STONE', 'HEAVY', 'CLAWS'],
        struck: ['GUARD'],
        light: 'sound.blow-guard-wood-light',
        chain: 'sound.blow-guard-wood-chain',
        heavy: 'sound.blow-guard-wood-heavy',
        kill: 'sound.blow-guard-wood-kill',
      },
      {
        strikes: ['WOOD', 'STONE', 'HEAVY'],
        struck: ['ARMS'],
        light: 'sound.blow-fist-body-light',
        chain: 'sound.blow-fist-body-chain',
        heavy: 'sound.blow-fist-body-heavy',
        kill: 'sound.blow-fist-body-kill',
      },
      {
        strikes: ['FIST', 'WOOD', 'STONE', 'HEAVY', 'CLAWS'],
        struck: ['PLAYER'],
        light: 'sound.blow-claw-player-light',
        chain: 'sound.blow-claw-player-chain',
        heavy: 'sound.blow-claw-player-heavy',
        kill: 'sound.blow-claw-player-kill',
      },
      {
        strikes: ['TEETH'],
        struck: ['FLESH', 'WOOD', 'PLAYER', 'GUARD', 'ARMS'],
        light: 'sound.blow-bite-body-light',
        chain: 'sound.blow-bite-body-chain',
        heavy: 'sound.blow-bite-body-heavy',
        kill: 'sound.blow-bite-body-kill',
      },
    ],
    unarmed: { PLAYER: 'FIST', CHIHUAHUA: 'TEETH', ENEMY: 'CLAWS' },
    guards: ['WOOD', 'HEAVY'],
    fall: 'sound.body-falls',
    duck: { to: 0.5, seconds: 0.45 },
  },
  blockNudge: { shake: 0.35, hitStopMs: 60 },
});
