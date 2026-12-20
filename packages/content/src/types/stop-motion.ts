import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { AssetRef } from '../schema/primitives';

/** A `[min, max]` range of seconds or metres, min ≤ max. */
const Range = z
  .object({ min: z.number().nonnegative(), max: z.number().nonnegative() })
  .refine((r) => r.min <= r.max, 'min must not exceed max');

/**
 * One stop-motion channel: the value holds perfectly still for a random time in `hold`, then
 * snaps to its new target in `snapSeconds` (0 = within one tick).
 */
const Channel = z.object({
  hold: Range,
  snapSeconds: z.number().nonnegative(),
});

/**
 * How a creature moves in stop-motion (art direction → Cast: "hold for 2–6 frames, then snap").
 * Shared by the look-dev scene, the Scare Director (#76) and night stalking (#81), so every
 * timing number is data. `@fch/sim` steps it (`stop-motion.ts`); nothing branches on the ID.
 */
const StopMotionType = defineContentType(
  'stop-motion',
  z.object({
    /** Moving toward a goal: hold still, then jerk `step` metres closer. */
    travel: Channel.extend({
      /** Distance covered by one jerk. */
      step: Range,
      /**
       * Sometimes a jerk covers more ground than expected: with `chance` (0..1) the step is
       * multiplied by `factor`. The extra distance lands in the same snap, so it reads as a
       * skipped frame.
       */
      skipAhead: z.object({ chance: z.number().min(0).max(1), factor: z.number().min(1) }),
      /** Never jerks closer than this to the goal. */
      stopDistance: z.number().nonnegative(),
    }),
    /** The head turning toward the nearest player, in jerks of its own. */
    headTrack: Channel.extend({
      /** Largest head turn away from the body's facing, degrees. */
      maxYawDeg: z.number().min(0).max(180),
      maxPitchDeg: z.number().min(0).max(90),
      /** Each re-aim adds a sideways head tilt (roll) up to this many degrees, either way. */
      tiltDeg: z.number().min(0).max(90),
      /** Only players within this distance are tracked. */
      range: z.number().positive(),
    }),
    /** The eyes following the tracked player inside the head (degrees, 0 = fixed eyes). */
    eyeTrackDeg: z.number().min(0).max(45),
    /** Fingers flexing at rest: each finger curls to a random amount (0..1) in jerks. */
    fingerFlex: Channel.extend({ amount: Range }),
    /**
     * Played together on every travel jerk, from the recorded library (#138), e.g. a branch snap
     * and a wood creak.
     */
    snapSounds: z.array(AssetRef).default([]),
  }),
  {
    check: (defs: readonly { id: string; travel: { step: { max: number } } }[]) => {
      const out: RuleViolation[] = [];
      for (const d of defs) {
        if (d.travel.step.max <= 0) {
          out.push({ id: d.id, path: ['travel', 'step'], message: 'a jerk must move' });
        }
      }
      return out;
    },
  },
);
export default StopMotionType;
export type StopMotionDef = ContentOf<typeof StopMotionType>;
