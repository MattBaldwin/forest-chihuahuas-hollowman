import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';

/**
 * What raises a player's Mark (#51; bible: "hostile daytime encounters raise a player's Mark; at
 * night, marked enemies converge on camp"). Kills add nothing: only what a player leaves behind.
 */
export const MARK_SOURCE_KINDS = ['FLED', 'LEFT_ALIVE', 'NEST', 'POI'] as const;
export type MarkSourceKind = (typeof MARK_SOURCE_KINDS)[number];

/**
 * One kind of Mark source and how much it adds. `POI` carries no amount: each POI definition
 * gives its own (`poi.mark`), and most have none, so exploring is never punished. `NEST` waits
 * for nests to exist.
 */
const MarkSourceType = defineContentType(
  'mark-source',
  z
    .object({
      kind: z.enum(MARK_SOURCE_KINDS),
      /** Mark it adds, once per enemy (or POI) per player per day. */
      amount: z.number().positive().max(100).optional(),
    })
    .refine((d) => (d.kind === 'POI') === (d.amount === undefined), {
      message: 'A POI source takes its amount from each POI; every other kind needs an amount',
    }),
);
export default MarkSourceType;
export type MarkSourceDef = ContentOf<typeof MarkSourceType>;
