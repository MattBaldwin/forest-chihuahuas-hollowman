import { PHASES } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { ref } from '../schema/refs';

/**
 * A weighted list of enemies that can spawn somewhere (a zone by day, a night convergence, an
 * encounter event). Zones point at their tables; the spawners that read them (enemy AI #44,
 * roaming encounters #107) pick with the seeded RNG. Tables start empty and gain entries as
 * each enemy is added.
 */
const EnemyTableType = defineContentType(
  'enemy-table',
  z.object({
    entries: z
      .array(
        z.object({
          enemy: ref('enemy'),
          weight: z.number().positive(),
          /** Phases it spawns in (#44); every phase if absent. */
          phases: z.array(z.enum(PHASES)).min(1).optional(),
          /** It comes in a pack of `min` to `max` (#49), together; one at a time if absent. */
          pack: z
            .object({ min: z.number().int().min(1).max(12), max: z.number().int().min(1).max(12) })
            .refine((p) => p.max >= p.min, 'pack.max must be at least pack.min')
            .optional(),
        }),
      )
      .default([]),
  }),
);
export default EnemyTableType;
export type EnemyTableDef = ContentOf<typeof EnemyTableType>;
