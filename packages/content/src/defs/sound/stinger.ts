import SoundType from '../../types/sound';

/**
 * The jump-scare hit: a pool of two recorded stingers (the slammed piano is the bigger scare),
 * never the same one twice running.
 */
export default SoundType.define({
  id: 'sound.stinger',
  bus: 'SFX',
  variations: [
    { asset: 'stinger/stinger-slam', weight: 2 },
    { asset: 'stinger/stinger-scrape', weight: 1, gainDb: -2 },
  ],
});
