import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { SoundscapeLayer } from './soundscape';

/**
 * The adaptive music states (#75). The client picks one from game state: `SAFE_AT_FIRE` inside
 * the camp's light, `COMBAT` while fighting, `TENSION` out in the dark or near enemies, `CALM`
 * otherwise.
 */
export const MUSIC_STATES = ['CALM', 'TENSION', 'COMBAT', 'SAFE_AT_FIRE'] as const;
export const MusicState = z.enum(MUSIC_STATES);
export type MusicState = z.infer<typeof MusicState>;

/** Exactly one cue per music state. */
export function checkMusicCues(
  defs: readonly { id: string; state: MusicState }[],
): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const state of MUSIC_STATES) {
    const n = defs.filter((d) => d.state === state).length;
    if (n !== 1) out.push({ message: `Need exactly one music-cue for ${state}, found ${n}` });
  }
  return out;
}

/** What plays in one music state: looping stems, and how fast it comes and goes. */
const MusicCueType = defineContentType(
  'music-cue',
  z.object({
    state: MusicState,
    /** Looping stems, all started together. None: the state is silence. */
    layers: z.array(SoundscapeLayer),
    /** Seconds to fade in when the state starts. */
    fadeInSeconds: z.number().nonnegative().max(60),
    /** Seconds to fade out when another state takes over. */
    fadeOutSeconds: z.number().nonnegative().max(60),
    /** Seconds the state holds at least once entered, so the music doesn't flicker. */
    holdSeconds: z.number().nonnegative().max(120).default(0),
  }),
  { check: checkMusicCues },
);
export default MusicCueType;
export type MusicCueDef = ContentOf<typeof MusicCueType>;
