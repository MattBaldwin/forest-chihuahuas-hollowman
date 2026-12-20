import { z } from 'zod';

/**
 * Where a point of interest or landmark may stand: `DRY` ground away from water, or
 * `WATERSIDE`, on dry ground with water close by (a sunken cabin, a mill).
 */
export const SITE_SETTINGS = ['DRY', 'WATERSIDE'] as const;
export const SiteSetting = z.enum(SITE_SETTINGS);
export type SiteSetting = z.infer<typeof SiteSetting>;

/** Steepest ground (rise over run) a site may stand on, by default. */
export const DEFAULT_MAX_SITE_SLOPE = 0.35;

/** `[min, max]` fraction of a ring's width, measured outwards from its inner edge. */
export const RadialBand = z
  .tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
  .refine(([min, max]) => min <= max, 'Band must be [min, max] with min ≤ max');
