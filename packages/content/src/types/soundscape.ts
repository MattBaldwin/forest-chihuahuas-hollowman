import { PHASES } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { ref } from '../schema/refs';

/** A looping bed in a soundscape, at a level. */
export const SoundscapeLayer = z.strictObject({
  sound: ref('sound'),
  gainDb: z.number().min(-60).max(12).default(0),
});
export type SoundscapeLayer = z.infer<typeof SoundscapeLayer>;

const Range = z
  .tuple([z.number().nonnegative(), z.number().nonnegative()])
  .refine(([lo, hi]) => hi >= lo, 'The range must be [min, max]');

/**
 * A positional one-shot scattered around the listener from time to time: the far owl, a branch
 * snapping out in the dark. Placed in a random direction at a random distance.
 */
export const SoundscapeScatter = z.strictObject({
  sound: ref('sound'),
  /** Phases it plays in. */
  phases: z.array(z.enum(PHASES)).min(1),
  /** Seconds between plays, [min, max]. */
  everySeconds: Range.refine(([lo]) => lo > 0, 'The interval must be positive'),
  /** Metres from the listener, [min, max]. */
  distance: Range,
  gainDb: z.number().min(-60).max(12).default(0),
});
export type SoundscapeScatter = z.infer<typeof SoundscapeScatter>;

/** Each zone has at most one soundscape. */
export function checkSoundscapes(defs: readonly { id: string; zone: string }[]): RuleViolation[] {
  const seen = new Map<string, string>();
  const out: RuleViolation[] = [];
  for (const d of defs) {
    const other = seen.get(d.zone);
    if (other) {
      out.push({ id: d.id, path: ['zone'], message: `${d.zone} already has soundscape ${other}` });
    } else seen.set(d.zone, d.id);
  }
  return out;
}

/**
 * The ambience of a zone ring (#75): looping beds per day/night phase, and scattered distant
 * one-shots. The client crossfades soundscapes as the listener crosses rings and as the phase
 * changes; a sound shared by neighbouring zones carries straight across the boundary.
 */
const SoundscapeType = defineContentType(
  'soundscape',
  z.object({
    zone: ref('zone'),
    /** Beds per phase. A phase with none is silent (silence is a sound). */
    phases: z.strictObject(
      Object.fromEntries(PHASES.map((p) => [p, z.array(SoundscapeLayer)])) as Record<
        (typeof PHASES)[number],
        z.ZodArray<typeof SoundscapeLayer>
      >,
    ),
    scatter: z.array(SoundscapeScatter).default([]),
  }),
  { check: checkSoundscapes },
);
export default SoundscapeType;
export type SoundscapeDef = ContentOf<typeof SoundscapeType>;
