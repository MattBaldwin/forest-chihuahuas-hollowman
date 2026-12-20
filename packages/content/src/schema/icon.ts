import { z } from 'zod';

/*
 * Line icons drawn as data (#194). An icon is SVG path data on a 24×24 grid. Renderers stroke
 * every path the same way (1.5-unit round-capped lines, no fill: see the inventory's `Icon`),
 * so every icon in the game shares one line weight and stays sharp at any pixel ratio.
 */

/** The grid an icon is drawn on, in SVG user units. */
export const ICON_GRID = 24;

/** SVG path data: starts with a moveto and uses only path commands and numbers. */
export const SVG_PATH_DATA_PATTERN = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]*$/;

/** One stroked path of a line icon, e.g. `M5 20 15.5 9.5`. */
export const IconPath = z
  .string()
  .max(400)
  .regex(SVG_PATH_DATA_PATTERN, 'Icon paths are SVG path data starting with M, e.g. "M5 20 15 10"');
export type IconPath = z.infer<typeof IconPath>;

/** A line icon: one or more stroked paths on the 24×24 grid. */
export const LineIcon = z.object({
  paths: z.array(IconPath).min(1).max(16),
});
export type LineIcon = z.infer<typeof LineIcon>;

/** A stable key for comparing icons (two items share an icon only when this matches). */
export function iconKey(icon: LineIcon): string {
  return icon.paths.map((p) => p.replace(/\s+/g, ' ').trim()).join('|');
}
