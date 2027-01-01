import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';

/**
 * Holding a task's control (#485: cranking the generator). The hold is a channel; stopping keeps
 * what is done, so pausing to hide is a real choice. It is loud: the stalker hears it.
 */
export const TaskHold = z.object({
  /** The prompt's verb ("Crank"). */
  verb: LocalizableText.default('Hold'),
  /** Seconds of holding in all. */
  seconds: z.number().positive().max(300),
  /** Each stretch of holding is a channel of at most this long, seconds (progress is kept). */
  stretchSeconds: z.number().positive().max(60).default(4),
  /**
   * The hold comes in this many equal stretches (#485: three 20 s stretches of cranking). Each
   * ends in a clunk and a light coming on (`BUILDING_TASK_STAGE`); a channel never runs past the
   * end of its stretch.
   */
  stages: z.number().int().min(1).max(10).default(1),
  /** A noise this far round the control while held, at the end of a stretch, metres. */
  noiseRadius: z.number().min(0).max(60).default(14),
  /** The noise starts each stretch at this share of `noiseRadius` and rises to all of it, 0–1. */
  noiseStartShare: z.number().min(0).max(1).default(1),
  /** How often that noise is made while held, seconds. */
  noiseEverySeconds: z.number().positive().max(10).default(1),
});
export type TaskHold = z.infer<typeof TaskHold>;

/**
 * The kinds of task (#485). `FETCH_AND_PLACE`: find the items in the building's rooms and set
 * them in the socket, then hold if there is a hold. `HOLD`: hold the control until done.
 * `SET_IN_ORDER`: set the items in the order given (a wrong one is refused), then hold.
 */
export const BUILDING_TASK_KINDS = ['FETCH_AND_PLACE', 'HOLD', 'SET_IN_ORDER'] as const;
export const BuildingTaskKind = z.enum(BUILDING_TASK_KINDS);

type TaskFields = {
  id: string;
  kind: (typeof BUILDING_TASK_KINDS)[number];
  place: readonly string[];
  hold?: unknown;
};

/** Each kind has what it needs: items to place (two or more in order), or a hold. */
export function checkBuildingTasks(defs: readonly TaskFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const def of defs) {
    const need =
      def.kind === 'HOLD'
        ? def.place.length === 0 && def.hold !== undefined
          ? null
          : 'a HOLD task places nothing and has a hold'
        : def.kind === 'SET_IN_ORDER'
          ? def.place.length >= 2
            ? null
            : 'a SET_IN_ORDER task places two items or more'
          : def.place.length >= 1
            ? null
            : 'a FETCH_AND_PLACE task places at least one item';
    if (need) out.push({ id: def.id, path: ['kind'], message: need });
  }
  return out;
}

/**
 * A building's one task (#485): each building names exactly one. The sim reads `place` (one entry
 * a unit: two fuses are two entries), `kind` and `hold`, and nothing else.
 */
const BuildingTaskType = defineContentType(
  'building-task',
  z.object({
    kind: BuildingTaskKind,
    /** What the socket is called ("Generator"). */
    name: LocalizableText,
    /** The prompt's verb to set an item ("Set"). */
    placeVerb: LocalizableText.default('Set'),
    /** Seconds to set one item. */
    placeSeconds: z.number().positive().max(10).default(1.2),
    /** The items to set, one entry a unit, in order for `SET_IN_ORDER`. */
    place: z.array(ref('item')).max(8).default([]),
    hold: TaskHold.optional(),
  }),
  { check: checkBuildingTasks },
);
export default BuildingTaskType;
export type BuildingTaskDef = ContentOf<typeof BuildingTaskType>;
