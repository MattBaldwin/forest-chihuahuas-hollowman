/**
 * What a blow is made of, for how it sounds (#487): what strikes, what it strikes, and how hard.
 * Movesets and gore profiles say which they are; `combat-feedback` has a sound for every pair.
 */
import { z } from 'zod';
import { ref } from './refs';

/** What strikes. `HEAVY`: a big weapon swung with both hands. */
export const STRIKES = ['FIST', 'WOOD', 'STONE', 'HEAVY', 'CLAWS', 'TEETH'] as const;
export const Strikes = z.enum(STRIKES);
export type Strikes = z.infer<typeof Strikes>;

/** What a creature is made of. */
export const BODIES = ['FLESH', 'WOOD'] as const;
/**
 * What is struck: a creature; a player (being hit sounds unlike hitting); a weapon held against the
 * blow; or the bare arms held against it.
 */
export const STRUCK = [...BODIES, 'PLAYER', 'GUARD', 'ARMS'] as const;
export const Struck = z.enum(STRUCK);
export type Struck = z.infer<typeof Struck>;

/** How hard, in rising order: a light blow, the last of a light chain, a heavy one, the one that kills. */
export const BLOW_STRENGTHS = ['light', 'chain', 'heavy', 'kill'] as const;
export type BlowStrength = (typeof BLOW_STRENGTHS)[number];

/** The sounds of one or several pairs. */
export const BlowSounds = z.object({
  strikes: z.array(Strikes).min(1),
  struck: z.array(Struck).min(1),
  light: ref('sound'),
  chain: ref('sound'),
  heavy: ref('sound'),
  kill: ref('sound'),
});
export type BlowSounds = z.infer<typeof BlowSounds>;

/** The sound of `strikes` on `struck`; undefined when nothing is said of the pair. */
export function blowSound(
  blows: readonly BlowSounds[] | undefined,
  strikes: Strikes,
  struck: Struck,
  strength: BlowStrength,
): string | undefined {
  return blows?.find((b) => b.strikes.includes(strikes) && b.struck.includes(struck))?.[strength];
}
