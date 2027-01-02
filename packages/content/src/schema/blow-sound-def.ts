import SoundType from '../types/sound';
import type { BlowStrength } from './blows';

/**
 * How loud blows are against the forest (#487): as in the film the owner chose them from, at the
 * default volumes (7), and what their files lie lower for the codecs' sake (3).
 */
export const BLOW_GAIN_DB = 10;

/**
 * The sound of a blow: the four takes of `foley/<family>-<strength>` the audio library makes, never
 * the same twice running, each a little higher or lower and louder or softer.
 */
export function blowSoundDef(family: string, strength: BlowStrength) {
  return SoundType.define({
    id: `sound.blow-${family}-${strength}`,
    bus: 'SFX',
    variations: ['a', 'b', 'c', 'd'].map((take) => ({
      asset: `foley/${family}-${strength}-${take}`,
    })),
    gainDb: BLOW_GAIN_DB,
    pitchJitter: 0.03,
    gainJitterDb: 1,
    spatial: { refDistance: 4, maxDistance: 60, rolloff: 1 },
  });
}
