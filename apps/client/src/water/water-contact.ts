/**
 * Contact shadows in water (#242): the blob under a character is drawn on the ground, which in a
 * stream lies under the water, where it read as a land shadow with the feet hovering over the
 * surface. In water the footprint is treated as standing that much higher (scaled), so the blob
 * fades out with depth: gone by a shin's depth, where the water's own collar and ankle darkening
 * show where the legs meet the surface instead.
 */
import type { TerrainQueries } from '@fch/worldgen';
import type { Footprint } from '../engine/contact-shadows';
import { FEET_IN_WATER_DEPTH } from './active-terrain';

/** Metres of fade height per metre of water depth (the blob is gone at about 0.25 m deep). */
export const SHADOW_SINK = 5;

/** Fade `fp`'s contact shadow by the water depth at its centre, if any. Returns `fp`. */
export function sinkInWater(fp: Footprint, terrain: TerrainQueries | null): Footprint {
  if (!terrain || !Number.isFinite(fp.height)) return fp;
  const depth = terrain.waterAt(fp.x, fp.z)?.depth ?? 0;
  if (depth > FEET_IN_WATER_DEPTH) fp.height = Math.max(fp.height, depth * SHADOW_SINK);
  return fp;
}
