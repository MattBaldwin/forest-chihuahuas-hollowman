import type { Rng } from '@fch/shared';
import { DET_TAU, detCos, detSin, len2 } from '../det-math';
import type { TerrainQueries } from '../queries';
import type {
  Blocker,
  LandmarkSite,
  LandmarkSpec,
  PlacedPart,
  PoiPartSpec,
  PoiSite,
  PoiSpec,
  SiteHook,
  ZoneLayout,
  ZoneSpec,
} from '../types';
import { POI_VARIETY } from './config';
import type { SegmentGrid } from './segments';
import { TRAIL_HALF_WIDTH } from './trails';

/** Angular resolution of the "what did a route out of camp last pass?" map. */
export const ROUTE_BINS = 720;
/** Gap kept between any two sites, beyond their radii. */
const SITE_GAP = 12;
/** Gap kept between a site's footprint and the camp clearing. */
const CAMP_GAP = 15;
/** Candidate spots tried per point of interest. */
const POI_ATTEMPTS = 30;
/** Candidate spots tried per landmark. */
const LANDMARK_ATTEMPTS = 300;
/** Re-rolls of a modular site's parts to find a combination not seen this session. */
const VARIANT_REROLLS = 16;

/** Where a local point (lx, lz) of something turned by `yaw` lands, relative to its origin. */
export function turn(yaw: number, lx: number, lz: number): { x: number; z: number } {
  const c = detCos(yaw);
  const s = detSin(yaw);
  return { x: lx * c + lz * s, z: -lx * s + lz * c };
}

interface Occupied {
  x: number;
  z: number;
  radius: number;
}

export interface SiteContext {
  q: TerrainQueries;
  trails: SegmentGrid;
  occupied: Occupied[];
  blockers: Blocker[];
}

/** Whether a site of `radius` can stand at (x, z) in `ring`. */
function siteFits(
  ctx: SiteContext,
  x: number,
  z: number,
  radius: number,
  ring: number,
  rule: { setting: 'DRY' | 'WATERSIDE'; maxSlope: number },
): boolean {
  const { q } = ctx;
  const world = q.world;
  const d = len2(x, z);
  if (d < world.campClearingRadius + radius + CAMP_GAP) return false;
  if (d + radius > world.radius - 10) return false;
  if (q.ringAt(x, z) !== ring) return false;
  if (ctx.trails.distance(x, z) < radius + TRAIL_HALF_WIDTH + 1) return false;
  for (const o of ctx.occupied) {
    if (len2(x - o.x, z - o.z) < radius + o.radius + SITE_GAP) return false;
  }
  if (q.slopeAt(x, z) > rule.maxSlope) return false;
  if (q.gullyAt(x, z)) return false;
  if (q.waterAt(x, z)) return false;
  for (let i = 0; i < 8; i++) {
    const a = (i * DET_TAU) / 8;
    const c = detCos(a);
    const s = detSin(a);
    for (const f of [0.6, 1]) {
      const px = x + c * radius * f;
      const pz = z + s * radius * f;
      if (q.waterAt(px, pz)) return false;
      if (f < 1 && q.slopeAt(px, pz) > rule.maxSlope) return false;
    }
  }
  if (rule.setting === 'WATERSIDE') {
    for (let i = 0; i < 12; i++) {
      const a = (i * DET_TAU) / 12;
      for (const extra of [6, 14, 24]) {
        if (q.waterAt(x + detCos(a) * (radius + extra), z + detSin(a) * (radius + extra))) {
          return true;
        }
      }
    }
    return false;
  }
  return true;
}

export function hooksAt(
  q: TerrainQueries,
  hooks: readonly { tag: string; at: readonly [number, number, number] }[],
  x: number,
  y: number,
  z: number,
  yaw: number,
): SiteHook[] {
  return hooks.map((h) => {
    const o = turn(yaw, h.at[0], h.at[2]);
    const hx = x + o.x;
    const hz = z + o.z;
    return { tag: h.tag, x: hx, y: (h.at[1] === 0 ? q.heightAt(hx, hz) : y) + h.at[1], z: hz };
  });
}

function ringOf(zones: readonly ZoneLayout[], zoneId: string): number | undefined {
  return zones.find((z) => z.id === zoneId)?.ring;
}

/** Place every landmark (`count` of each) in an eligible ring, inside its radial band. */
export function placeLandmarks(
  ctx: SiteContext,
  landmarks: readonly LandmarkSpec[],
  rng: Rng,
): LandmarkSite[] {
  const { q } = ctx;
  const out: LandmarkSite[] = [];
  for (const def of landmarks) {
    const rings = def.zones
      .map((id) => ringOf(q.zones, id))
      .filter((r): r is number => r !== undefined);
    if (rings.length === 0) continue;
    const r = rng.fork(def.id);
    for (let c = 0; c < def.count; c++) {
      for (let a = 0; a < LANDMARK_ATTEMPTS; a++) {
        const ring = r.pick(rings);
        const zone = q.zones[ring - 1] as ZoneLayout;
        const t = r.float(def.band[0], def.band[1]);
        const dist = zone.innerRadius + (zone.outerRadius - zone.innerRadius) * t;
        const th = r.float(0, DET_TAU);
        const x = detCos(th) * dist;
        const z = detSin(th) * dist;
        if (!siteFits(ctx, x, z, def.radius, ring, def)) continue;
        const y = q.heightAt(x, z);
        const yaw = r.float(0, DET_TAU);
        out.push({
          id: out.length,
          landmark: def.id,
          ring,
          x,
          y,
          z,
          yaw,
          radius: def.radius,
          hooks: hooksAt(q, def.hooks, x, y, z, yaw),
        });
        ctx.occupied.push({ x, z, radius: def.radius });
        if (def.blocker) ctx.blockers.push({ x, y, z, ...def.blocker });
        break;
      }
    }
  }
  return out;
}

/** The parts of a modular site: one weighted, distinct pick per slot entry, filtered by ring. */
export function assemble(
  def: PoiSpec,
  parts: readonly PoiPartSpec[],
  ring: number,
  rng: Rng,
): { part: PoiPartSpec; loot: number }[] {
  const picked: { part: PoiPartSpec; loot: number }[] = [];
  for (const { slot, count } of def.parts.slots) {
    const pool = parts.filter(
      (p) =>
        p.slot === slot &&
        p.groups.includes(def.parts.group) &&
        (p.rings.length === 0 || p.rings.includes(ring)),
    );
    let n = rng.int(Math.floor(count[0]), Math.floor(count[1]));
    while (n-- > 0 && pool.length > 0) {
      const part = rng.weighted(pool.map((p) => ({ value: p, weight: p.weight })));
      pool.splice(pool.indexOf(part), 1);
      const loot = part.lootRolls
        ? rng.int(Math.floor(part.lootRolls[0]), Math.floor(part.lootRolls[1]))
        : 0;
      picked.push({ part, loot });
    }
  }
  return picked;
}

export function variantKey(def: PoiSpec, picked: readonly { part: PoiPartSpec }[]): string {
  return `${def.id}:${picked
    .map((p) => p.part.id)
    .sort()
    .join('+')}`;
}

/** Lay the picked parts out inside the site and collect their hooks and blockers. */
export function layOut(
  ctx: SiteContext,
  def: PoiSpec,
  picked: readonly { part: PoiPartSpec; loot: number }[],
  x: number,
  z: number,
  yaw: number,
  rng: Rng,
): { parts: PlacedPart[]; hooks: SiteHook[]; blockers: Blocker[] } {
  const { q } = ctx;
  const parts: PlacedPart[] = [];
  const hooks: SiteHook[] = [];
  const blockers: Blocker[] = [];
  const spots: { x: number; z: number }[] = [];
  let centred = 0;
  for (const { part, loot } of picked) {
    let px = x;
    let pz = z;
    let pyaw = yaw;
    if (part.placement === 'CENTRE' && centred++ === 0) {
      // The first centre piece stands in the middle, facing the site's way.
    } else {
      const [d0, d1] = part.placement === 'CENTRE' ? [0.4, 0.55] : part.distance;
      let best = { x, z, gap: -1 };
      for (let a = 0; a < 8; a++) {
        const th = rng.float(0, DET_TAU);
        const d = def.radius * rng.float(d0, Math.max(d0, d1));
        const cx = x + detCos(th) * d;
        const cz = z + detSin(th) * d;
        let gap = Infinity;
        for (const s of spots) gap = Math.min(gap, len2(cx - s.x, cz - s.z));
        if (gap > best.gap) best = { x: cx, z: cz, gap };
        if (gap > 2.5) break;
      }
      px = best.x;
      pz = best.z;
      pyaw = rng.float(0, DET_TAU);
    }
    spots.push({ x: px, z: pz });
    const py = q.heightAt(px, pz);
    parts.push({ part: part.id, slot: part.slot, x: px, y: py, z: pz, yaw: pyaw, loot });
    hooks.push(...hooksAt(q, part.hooks, px, py, pz, pyaw));
    if (part.blocker) blockers.push({ x: px, y: py, z: pz, ...part.blocker });
  }
  return { parts, hooks, blockers };
}

/** Angular distance between two bearings, as a fraction of a full turn (0..0.5). */
export function turnFraction(a: number, b: number): number {
  const t = (a - b) / DET_TAU;
  const f = t - Math.floor(t);
  return f > 0.5 ? 1 - f : f;
}

/** The bearing of bin `b` of the route map. */
export function binBearing(b: number): number {
  return ((b + 0.5) * DET_TAU) / ROUTE_BINS;
}

/** Sites stand this far (as a fraction of the sector) from the middle of their sector, at most. */
const SECTOR_JITTER = 0.15;

/**
 * Place points of interest ring by ring. Each ring is split into equal sectors (as many as its
 * `poiDensity` asks, at least three) with one site near the middle of each. A route out of
 * camp along any bearing meets, in each ring, the site nearest that bearing; a site's kind
 * must differ from the kinds a route through its sector met in the ring before, so no route
 * meets the same kind twice in a row. Kinds keep `minSpacing` apart, are spread by weight (a
 * kind already common in the ring is less likely), and kinds with `uniqueVariants` never repeat
 * a combination of parts in the world.
 */
export function placePois(
  ctx: SiteContext,
  zones: readonly ZoneSpec[],
  pois: readonly PoiSpec[],
  parts: readonly PoiPartSpec[],
  rng: Rng,
): PoiSite[] {
  const out: PoiSite[] = [];
  const variants = new Set<string>();
  /** For each bearing bin: the kind a route out of camp met last (in the latest ring so far). */
  const route: (string | null)[] = new Array<string | null>(ROUTE_BINS).fill(null);
  for (const zone of zones) {
    const density = zone.poiDensity ?? 0;
    const eligible = pois.filter(
      (p) => p.placement !== 'TRAILSIDE' && p.zones.includes(zone.id as never),
    );
    if (density <= 0 || eligible.length === 0) continue;
    const r = rng.fork(`ring-${zone.ring}`);
    const area =
      (DET_TAU / 2) *
      (zone.outerRadius * zone.outerRadius - zone.innerRadius * zone.innerRadius) *
      1e-6;
    const sectors = Math.max(3, Math.round(area * density));
    const width = DET_TAU / sectors;
    const offset = r.float(0, DET_TAU);
    const placed: { site: PoiSite; bearing: number }[] = [];
    // What a route through each sector met in the ring before: those kinds are banned there.
    const banned = Array.from({ length: sectors }, (_, s) => {
      const centre = offset + (s + 0.5) * width;
      const out = new Set<string>();
      for (let b = 0; b < ROUTE_BINS; b++) {
        const d = turnFraction(binBearing(b), centre) * DET_TAU;
        if (d <= width * (0.5 + SECTOR_JITTER) + DET_TAU / ROUTE_BINS) {
          const seen = route[b];
          if (seen) out.add(seen);
        }
      }
      return out;
    });
    const filled: boolean[] = new Array<boolean>(sectors).fill(false);
    const place = (s: number, found: { site: PoiSite; bearing: number }) => {
      found.site.id = out.length;
      out.push(found.site);
      placed.push(found);
      filled[s] = true;
    };
    // Kinds every ring must have (`minPerRing`) first, each in a random sector that allows it.
    for (const def of eligible) {
      for (let n = 0; n < def.minPerRing; n++) {
        for (const s of r.shuffle([...Array(sectors).keys()])) {
          if (filled[s] || banned[s]?.has(def.id)) continue;
          const start = offset + s * width;
          const found = tryPlace(ctx, def, parts, zone.ring, start, width, out, variants, r);
          if (found) {
            place(s, found);
            break;
          }
        }
      }
    }
    for (let s = 0; s < sectors; s++) {
      if (filled[s]) continue;
      const start = offset + s * width;
      const counts = new Map<string, number>();
      for (const p of placed) counts.set(p.site.poi, (counts.get(p.site.poi) ?? 0) + 1);
      const neighbours = new Set(
        placed
          .filter((p) => turnFraction(p.bearing, start + width / 2) * DET_TAU < width * 1.5)
          .map((p) => p.site.poi),
      );
      // No kind may take more than its share of the ring (POI_VARIETY.maxShareInRing).
      const cap = Math.max(1, Math.floor(sectors * POI_VARIETY.maxShareInRing));
      let candidates = eligible.filter(
        (p) => !banned[s]?.has(p.id) && (counts.get(p.id) ?? 0) < cap,
      );
      let found: { site: PoiSite; bearing: number } | null = null;
      while (!found && candidates.length > 0) {
        const def = r.weighted(
          candidates.map((p) => ({
            value: p,
            // Spread kinds out: rarer in the ring, and unlike the sectors either side.
            weight:
              (p.weight / (1 + 2 * (counts.get(p.id) ?? 0))) * (neighbours.has(p.id) ? 0.15 : 1),
          })),
        );
        candidates = candidates.filter((p) => p !== def);
        found = tryPlace(ctx, def, parts, zone.ring, start, width, out, variants, r);
      }
      if (found) place(s, found);
    }
    if (placed.length === 0) continue;
    for (let b = 0; b < ROUTE_BINS; b++) {
      const bearing = binBearing(b);
      let best = placed[0] as { site: PoiSite; bearing: number };
      for (const p of placed) {
        if (turnFraction(bearing, p.bearing) < turnFraction(bearing, best.bearing)) best = p;
      }
      route[b] = best.site.poi;
    }
  }
  return out;
}

function tryPlace(
  ctx: SiteContext,
  def: PoiSpec,
  parts: readonly PoiPartSpec[],
  ring: number,
  start: number,
  width: number,
  placed: readonly PoiSite[],
  variants: Set<string>,
  rng: Rng,
): { site: PoiSite; bearing: number } | null {
  const { q } = ctx;
  const zone = q.zones[ring - 1] as ZoneLayout;
  const inner = Math.max(zone.innerRadius, q.world.campClearingRadius) + def.radius + 8;
  const outer = zone.outerRadius - def.radius - 8;
  if (outer <= inner) return null;
  for (let a = 0; a < POI_ATTEMPTS; a++) {
    const th = start + width * rng.float(0.5 - SECTOR_JITTER, 0.5 + SECTOR_JITTER);
    const dist = inner + (outer - inner) * rng.next();
    const x = detCos(th) * dist;
    const z = detSin(th) * dist;
    if (placed.some((p) => p.poi === def.id && len2(p.x - x, p.z - z) < def.minSpacing)) continue;
    if (!siteFits(ctx, x, z, def.radius, ring, def)) continue;
    let picked = assemble(def, parts, ring, rng);
    if (def.uniqueVariants) {
      let tries = 0;
      while (variants.has(variantKey(def, picked)) && tries++ < VARIANT_REROLLS) {
        picked = assemble(def, parts, ring, rng);
      }
      if (variants.has(variantKey(def, picked))) return null;
    }
    if (picked.length === 0) return null;
    variants.add(variantKey(def, picked));
    const yaw = rng.float(0, DET_TAU);
    const y = q.heightAt(x, z);
    const laid = layOut(ctx, def, picked, x, z, yaw, rng);
    ctx.occupied.push({ x, z, radius: def.radius });
    ctx.blockers.push(...laid.blockers);
    const site: PoiSite = {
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
    };
    return { site, bearing: th };
  }
  return null;
}
