import type { Rng } from '@fch/shared';
import { DET_TAU, detCos, detSin, len2 } from '../det-math';
import type { Thicket } from '../types';
import { CLEARING_MARGIN, inSite, type ScatterContext } from './vegetation';

/** Thickets of one world keep at least this much open forest between their edges, in metres. */
export const THICKET_GAP = 35;
/** A thicket's edge comes at least this close to a trail, so walkers pass it (metres). */
export const THICKET_TRAIL_REACH = 8;
/** Dark places at the edge of the camp clearing, spread round it: one is in sight from anywhere. */
export const CAMP_THICKETS = 4;
/** How far from the clearing's edge they stand, at most (metres). */
export const CAMP_THICKET_REACH = 9;
/** The first stands ahead of a player who has just arrived, who looks towards -Z. */
const CAMP_VIEW = 0.75 * DET_TAU;
const TRIES = 60;

/**
 * Place each zone's dark places (`zone.vegetation.thickets`): circles beside a trail, clear of the
 * camp, sites and each other, never centred on the trail itself so there is always a way past.
 */
export function placeThickets(ctx: ScatterContext, rng: Rng): Thicket[] {
  const out: Thicket[] = [];
  for (const zone of ctx.zones) {
    const spec = zone.vegetation?.thickets;
    if (!spec) continue;
    const r = rng.fork(zone.id);
    const { innerRadius: a, outerRadius: b } = zone;
    const area = (DET_TAU / 2) * (b * b - a * a);
    const want = Math.max(1, Math.round((spec.perKm2 * area) / 1e6));
    const near = ctx.q.world.campClearingRadius + CLEARING_MARGIN;
    let placed = 0;
    if (a < near)
      for (let k = 0; k < CAMP_THICKETS; k++)
        for (let i = 0; i < TRIES; i++) {
          // The first is the largest, and comes right up to the clearing.
          const first = k === 0;
          const radius = first ? (spec.radius[0] + spec.radius[1]) / 2 : spec.radius[0];
          const loose = first ? 0.2 : 0.3;
          const bearing = CAMP_VIEW + ((k + r.float(-loose, loose)) / CAMP_THICKETS) * DET_TAU;
          const d = near + radius + r.float(0, first ? 1 : CAMP_THICKET_REACH);
          const x = detCos(bearing) * d;
          const z = detSin(bearing) * d;
          if (ctx.q.ringAt(x, z) !== zone.ring || ctx.q.waterAt(x, z)) continue;
          if (ctx.trails.distance(x, z) < radius * 0.6 || inSite(ctx.sites, x, z, radius * 0.7))
            continue;
          if (out.some((t) => len2(t.x - x, t.z - z) < t.radius + radius + THICKET_GAP)) continue;
          out.push({ ring: zone.ring, x, z, radius });
          placed++;
          break;
        }
    for (let i = 0; i < want * TRIES && placed < want; i++) {
      const radius = r.float(spec.radius[0], spec.radius[1]);
      const bearing = r.float(0, DET_TAU);
      const d = Math.sqrt(a * a + (b * b - a * a) * r.next());
      const x = detCos(bearing) * d;
      const z = detSin(bearing) * d;
      if (len2(x, z) < near + radius || ctx.q.ringAt(x, z) !== zone.ring) continue;
      const trail = ctx.trails.distance(x, z);
      if (trail < radius * 0.6 || trail > radius + THICKET_TRAIL_REACH) continue;
      if (ctx.q.waterAt(x, z)) continue;
      if (inSite(ctx.sites, x, z, radius * 0.7)) continue;
      if (out.some((t) => len2(t.x - x, t.z - z) < t.radius + radius + THICKET_GAP)) continue;
      out.push({ ring: zone.ring, x, z, radius });
      placed++;
    }
  }
  return out;
}
