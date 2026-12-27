import SoundType from '../../types/sound';

/**
 * Snot Meat got something (#50): a dissonant stab, the scraped stinger pitched about, played to
 * everyone unpanned (the camp was robbed, wherever you are). The recording is the stinger's
 * (`ASSETS.md`); no new asset.
 */
export default SoundType.define({
  id: 'sound.theft-stab',
  bus: 'SFX',
  variations: [{ asset: 'stinger/stinger-scrape' }],
  gainDb: -4,
  pitchJitter: 0.15,
});
