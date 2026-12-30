import type { Rng } from '@fch/shared';
import { DET_PI, DET_TAU, detAtan, detCos, detSin, len2 } from '../det-math';
import type { PoiPartSpec, PoiSite, PoiSpec, Trail, ZoneSpec } from '../types';
import { assemble, hooksAt, layOut, variantKey, type SiteContext } from './sites';
import { TRAIL_HALF_WIDTH } from './trails';

/**
 * Trail length (metres) a walker may go with nothing to walk towards before a find is placed
 * (#442, agent's choice): each gap is drawn between these, so finds don't fall in step.
 */
export const FIND_SPACING: readonly [number, number] = [20, 27];
/** A site whose edge is this close to the trail serves the trail there (agent's choice). */
export const FIND_SERVED = 14;
/** Gap kept between a find and any other site, beyond their radii. */
const FIND_GAP = 3;
/** Gap kept between a find's footprint and the camp clearing. */
const FIND_CAMP_GAP = 3;
/** How far (metres) a find stands off the trail's clear edge, beyond its own radius. */
const FIND_OFFSET: readonly [number, number] = [0.8, 3];
/** A find is put early when the trail reaches water within this many metres (a ford). */
const FORD_LEAD = 6;
/** Where along the trail (metres either side of the spot due) a find is tried. */
const FIND_SLIDE = [0, -3, 3, -6, 6, -10, 10];

/** Sight lanes (#442): a site this far (edge) from a trail gets a lane cut to it. */
export const LANE_REACH = 90;
/** Half the width of a sight lane kept free of trunks (agent's choice). */
export const LANE_HALF_WIDTH = 2;

interface Sample {
  x: number;
  z: number;
  /** Distance along the trail from its start. */
  s: number;
  /** Unit normal (to the trail's left). */
  nx: number;
  nz: number;
}

/** A trail's centre line resampled every metre, with distance along it and the normal. */
export function sampleTrail(trail: Trail): Sample[] {
  const out: Sample[] = [];
  let s = 0;
  const pts = trail.points;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as { x: number; z: number };
    const b = pts[i + 1] as { x: number; z: number };
    const len = len2(b.x - a.x, b.z - a.z);
    if (len <= 0) continue;
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const n = Math.max(1, Math.ceil(len));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: s + len * t, nx, nz });
    }
    s += len;
  }
  return out;
}

interface Footprint {
  x: number;
  z: number;
  radius: number;
}

/** Whether a find of `radius` can stand at (x, z): dry, level enough, off every trail. */
function findFits(ctx: SiteContext, def: PoiSpec, x: number, z: number): boolean {
  const { q } = ctx;
  const world = q.world;
  const radius = def.radius;
  const d = len2(x, z);
  if (d < world.campClearingRadius + radius + FIND_CAMP_GAP) return false;
  if (d + radius > world.radius - 10) return false;
  if (ctx.trails.distance(x, z) < radius + TRAIL_HALF_WIDTH + 0.5) return false;
  for (const o of ctx.occupied) {
    if (len2(x - o.x, z - o.z) < radius + o.radius + FIND_GAP) return false;
  }
  for (const log of world.logs) {
    // A log as a segment: keep the find (and the step to it) clear of it.
    const reach = log.length / 2 + log.radius + radius + FIND_GAP;
    if (Math.abs(log.x - x) > reach || Math.abs(log.z - z) > reach) continue;
    const ex = (detCos(log.yaw) * log.length) / 2;
    const ez = (detSin(log.yaw) * log.length) / 2;
    const l2 = 4 * (ex * ex + ez * ez);
    let t = l2 > 0 ? ((x - log.x + ex) * 2 * ex + (z - log.z + ez) * 2 * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = len2(x - (log.x - ex + 2 * ex * t), z - (log.z - ez + 2 * ez * t));
    if (d < radius + log.radius + FIND_GAP) return false;
  }
  if (q.slopeAt(x, z) > def.maxSlope) return false;
  if (q.gullyAt(x, z) || q.waterAt(x, z)) return false;
  for (let i = 0; i < 6; i++) {
    const a = (i * DET_TAU) / 6;
    const px = x + detCos(a) * radius;
    const pz = z + detSin(a) * radius;
    if (q.waterAt(px, pz) || q.slopeAt(px, pz) > def.maxSlope) return false;
  }
  return true;
}

/**
 * Small finds beside the trails (#442): walking each trail out from camp, wherever it has gone
 * `FIND_SPACING` with no site within `FIND_SERVED` of it, a `TRAILSIDE` kind eligible in that
 * ring is put a few steps off the path (left or right), so the next thing worth walking to is
 * never far. Kinds keep their `minSpacing` apart. Returned with `trailside: true` and ids from
 * `firstId`; they join `ctx.occupied` and `ctx.blockers` like any site.
 */
export function placeTrailside(
  ctx: SiteContext,
  zones: readonly ZoneSpec[],
  trails: readonly Trail[],
  pois: readonly PoiSpec[],
  parts: readonly PoiPartSpec[],
  firstId: number,
  rng: Rng,
): PoiSite[] {
  const kinds = pois.filter((p) => p.placement === 'TRAILSIDE');
  const out: PoiSite[] = [];
  if (kinds.length === 0) return out;
  const { q } = ctx;
  const zoneOfRing = new Map(zones.map((z) => [z.ring, z.id]));
  for (const trail of trails) {
    const r = rng.fork(`trail-${trail.id}`);
    const samples = sampleTrail(trail);
    // Where along this trail a site already there is passed closest (if it is close enough to
    // be seen from the path): a walker has something to walk to up to that point.
    const served: number[] = [];
    for (const o of ctx.occupied) {
      let best = Infinity;
      let at = 0;
      for (const p of samples) {
        const d = len2(p.x - o.x, p.z - o.z);
        if (d < best) {
          best = d;
          at = p.s;
        }
      }
      if (best - o.radius <= FIND_SERVED) served.push(at);
    }
    served.sort((a, b) => a - b);
    // Where the trail is in water (a ford): nothing stands there, so a find goes before it.
    const wet = samples.map((p) => q.waterAt(p.x, p.z) !== null);
    let wetAhead = Infinity;
    const fordAhead: number[] = new Array<number>(samples.length);
    for (let i = samples.length - 1; i >= 0; i--) {
      if (wet[i]) wetAhead = (samples[i] as Sample).s;
      fordAhead[i] = wetAhead - (samples[i] as Sample).s;
    }
    let next = 0;
    let gap = r.float(FIND_SPACING[0], FIND_SPACING[1]);
    let last = -Infinity;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i] as Sample;
      if (len2(p.x, p.z) < q.world.campClearingRadius) continue;
      // Leaving camp, the first find goes as soon as one fits.
      if (last === -Infinity) last = p.s - gap;
      while (next < served.length && (served[next] as number) <= p.s) {
        last = Math.max(last, served[next++] as number);
      }
      const due = p.s - last >= gap || (p.s - last >= 8 && (fordAhead[i] as number) <= FORD_LEAD);
      if (!due) continue;
      const ring = q.ringAt(p.x, p.z);
      const zoneId = zoneOfRing.get(ring);
      const site =
        zoneId === undefined ? null : tryFind(ctx, kinds, parts, zoneId, ring, samples, i, out, r);
      if (site) {
        site.id = firstId + out.length;
        out.push(site);
        last = p.s;
        gap = r.float(FIND_SPACING[0], FIND_SPACING[1]);
      } else {
        // Nothing fits here: try again a little further on.
        last = p.s - gap + 3;
      }
    }
  }
  return out;
}

function tryFind(
  ctx: SiteContext,
  kinds: readonly PoiSpec[],
  parts: readonly PoiPartSpec[],
  zoneId: string,
  ring: number,
  samples: readonly Sample[],
  at: number,
  placed: readonly PoiSite[],
  rng: Rng,
): PoiSite | null {
  const { q } = ctx;
  let candidates = kinds.filter((k) => k.zones.includes(zoneId as never));
  while (candidates.length > 0) {
    const def = rng.weighted(candidates.map((k) => ({ value: k, weight: k.weight })));
    candidates = candidates.filter((k) => k !== def);
    const first = rng.next() < 0.5 ? 1 : -1;
    for (const slide of FIND_SLIDE) {
      const p = samples[at + slide];
      if (!p) continue;
      for (const side of [first, -first]) {
        const off = TRAIL_HALF_WIDTH + def.radius + rng.float(FIND_OFFSET[0], FIND_OFFSET[1]);
        const x = p.x + p.nx * side * off;
        const z = p.z + p.nz * side * off;
        if (q.ringAt(x, z) !== ring) continue;
        if (placed.some((o) => o.poi === def.id && len2(o.x - x, o.z - z) < def.minSpacing)) {
          continue;
        }
        if (!findFits(ctx, def, x, z)) continue;
        const picked = assemble(def, parts, ring, rng);
        if (picked.length === 0) continue;
        // Face the trail, so what is set out is seen from the path.
        const yaw = detAtan2(-p.nx * side, -p.nz * side);
        const y = q.heightAt(x, z);
        const laid = layOut(ctx, def, picked, x, z, yaw, rng);
        ctx.occupied.push({ x, z, radius: def.radius });
        ctx.blockers.push(...laid.blockers);
        return {
          id: -1,
          poi: def.id,
          ring,
          x,
          y,
          z,
          yaw,
          radius: def.radius,
          variant: variantKey(def, picked),
          parts: laid.parts,
          hooks: [...hooksAt(q, def.hooks, x, y, z, yaw), ...laid.hooks],
          trailside: true,
        };
      }
    }
  }
  return null;
}

/**
 * Sight lanes (#442): for each site whose edge is within `LANE_REACH` of a trail, the segment
 * from the trail's nearest point to the site's edge, along which trunks are kept clear, so the
 * site can be seen from the path.
 */
export function sightLanes(
  trails: readonly Trail[],
  sites: readonly Footprint[],
): { x: number; z: number }[][] {
  const lanes: { x: number; z: number }[][] = [];
  const all = trails.map(sampleTrail);
  for (const site of sites) {
    let best: Sample | null = null;
    let bestD = Infinity;
    for (const samples of all) {
      for (const p of samples) {
        const d = len2(p.x - site.x, p.z - site.z);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    if (!best || bestD - site.radius > LANE_REACH || bestD <= site.radius) continue;
    const f = (bestD - site.radius) / bestD;
    lanes.push([
      { x: best.x, z: best.z },
      { x: best.x + (site.x - best.x) * f, z: best.z + (site.z - best.z) * f },
    ]);
  }
  return lanes;
}

/** atan2(y, x) from the bit-identical arctangent. */
function detAtan2(y: number, x: number): number {
  if (Math.abs(x) < 1e-9 * Math.abs(y)) return y > 0 ? DET_PI / 2 : -DET_PI / 2;
  if (x > 0) return detAtan(y / x);
  if (x < 0) return detAtan(y / x) + (y >= 0 ? DET_PI : -DET_PI);
  return y > 0 ? DET_PI / 2 : y < 0 ? -DET_PI / 2 : 0;
}
