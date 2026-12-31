import type { Rng } from '@fch/shared';
import { DET_TAU, len2 } from '../det-math';
import { createNoise, type Noise2D } from '../noise';
import type { TerrainQueries } from '../queries';
import { featureBit } from '../queries';
import type {
  Blocker,
  CoverSet,
  GroundCoverSpec,
  TreeSet,
  Thicket,
  TreeSpeciesSpec,
  ZoneSpec,
} from '../types';
import { poissonDisc, spacingFor } from './poisson';
import type { SegmentGrid } from './segments';

/** Trees keep this far beyond the camp clearing's edge (the clearing stays open). */
export const CLEARING_MARGIN = 4;
/** Extra gap between a trail's clear width and any collider. */
export const TRAIL_MARGIN = 0.6;
/** Cover bigger than this (metres across) is kept out of sight lanes, like rocks that block. */
export const LANE_COVER_SIZE = 1;
/** Stands of one species: noise features about this far apart. */
const STAND_SCALE = 70;
/** Spacing varies by up to this fraction (glades and thickets). */
const SPACING_WOBBLE = 0.25;
/** Plants that like wet ground at least this much may stand in shallow water. */
const WADER = 2;

const WET = featureBit('STREAM') | featureBit('BOG');

export interface Footprint {
  x: number;
  z: number;
  radius: number;
}

export interface ScatterContext {
  seed: string;
  q: TerrainQueries;
  zones: readonly ZoneSpec[];
  trails: SegmentGrid;
  trailHalfWidth: number;
  /** Sites (landmarks, points of interest) to keep clear. */
  sites: readonly Footprint[];
  /** How far beyond the playable radius to keep scattering (the rim's treeline). */
  extent: number;
  /** Dark places, filled with their own close-grown trees instead of the zone's mix. */
  thickets?: readonly Thicket[];
  /** Sight lanes from the trails towards sites (#442): no trunk stands in one. */
  lanes?: SegmentGrid;
  laneHalfWidth?: number;
}

/** Whether `(x, z)` is inside a site's footprint (plus `pad`). */
export function inSite(sites: readonly Footprint[], x: number, z: number, pad: number): boolean {
  for (const s of sites) {
    const dx = x - s.x;
    const dz = z - s.z;
    const r = s.radius + pad;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

/** Spacing by zone density, wobbled by noise. Returns min/max for the sampler, too. */
function spacingField(
  ctx: ScatterContext,
  key: string,
  density: (z: ZoneSpec) => number,
): { at: (x: number, z: number) => number; min: number; max: number } {
  const wobble = createNoise(`${ctx.seed}/scatter/${key}/wobble`);
  const per = ctx.zones.map((z) => spacingFor(density(z)));
  const live = per.filter((s) => s > 0);
  const lo = live.length ? Math.min(...live) : 1;
  const hi = live.length ? Math.max(...live) : 1;
  return {
    at: (x, z) => {
      const s = per[ctx.q.ringAt(x, z) - 1] ?? 0;
      return s > 0 ? s * (1 + SPACING_WOBBLE * wobble.fbm(x / 60, z / 60, 2)) : 0;
    },
    min: lo * (1 - SPACING_WOBBLE),
    max: hi * (1 + SPACING_WOBBLE),
  };
}

export interface Weighted<T> {
  def: T;
  index: number;
  weight: number;
  stand: Noise2D;
}

/** Pick by zone weight × stand noise × liking for wet ground. */
export function choose<T extends { wetland: number }>(
  options: readonly Weighted<T>[],
  x: number,
  z: number,
  wet: boolean,
  inWater: boolean,
  rng: Rng,
): Weighted<T> | null {
  let total = 0;
  const weights: number[] = [];
  for (const o of options) {
    let w =
      o.weight * (0.25 + 1.5 * (0.5 + 0.5 * o.stand.fbm(x / STAND_SCALE, z / STAND_SCALE, 2)));
    if (wet) w *= o.def.wetland;
    if (inWater && o.def.wetland < WADER) w = 0;
    if (!(w > 0)) w = 0;
    weights.push(w);
    total += w;
  }
  if (!(total > 0)) return null;
  let t = rng.next() * total;
  for (let i = 0; i < options.length; i++) {
    t -= weights[i] as number;
    if (t < 0) return options[i] as Weighted<T>;
  }
  return options[options.length - 1] as Weighted<T>;
}

/** Ground at a trunk: the lowest of the centre and four points around it, so it never floats. */
function footHeight(q: TerrainQueries, x: number, z: number, r: number): number {
  return Math.min(
    q.heightAt(x, z),
    q.heightAt(x + r, z),
    q.heightAt(x - r, z),
    q.heightAt(x, z + r),
    q.heightAt(x, z - r),
  );
}

/**
 * Scatter trees by each zone's density and species mix, with Poisson-disc spacing. Species grow
 * in stands (noise per species), and wet-ground species crowd streams and bogs, standing in
 * shallow water if they like it enough. Nothing grows in deep water, in the camp clearing, on
 * trails or inside sites.
 */
export function scatterTrees(
  ctx: ScatterContext,
  species: readonly TreeSpeciesSpec[],
  rng: Rng,
): TreeSet {
  const { q, zones } = ctx;
  const index = new Map(species.map((s, i) => [s.id, i]));
  const weigh = (list: readonly { species: string; weight: number }[]) =>
    list
      .filter((t) => index.has(t.species) && t.weight > 0)
      .map((t) => {
        const i = index.get(t.species) as number;
        return {
          def: species[i] as TreeSpeciesSpec,
          index: i,
          weight: t.weight,
          stand: createNoise(`${ctx.seed}/stands/${t.species}`),
        };
      });
  const mixes = zones.map((zone) => weigh(zone.vegetation?.trees ?? []));
  const field = spacingField(ctx, 'trees', (z) =>
    mixes[z.ring - 1]?.length ? (z.vegetation?.treeDensity ?? 0) : 0,
  );
  const pts = poissonDisc(rng.fork('points'), ctx.extent, field.min, field.max, field.at);
  const pick = rng.fork('species');
  const out = {
    s: [] as number[],
    x: [] as number[],
    y: [] as number[],
    z: [] as number[],
    yaw: [] as number[],
    h: [] as number[],
    r: [] as number[],
  };
  const clearing = q.world.campClearingRadius + CLEARING_MARGIN;
  const plant = (x: number, z: number, pick: Rng, own?: Weighted<TreeSpeciesSpec>[]) => {
    if (len2(x, z) < clearing) return;
    const water = q.waterAt(x, z);
    if (water?.deep) return;
    if (inSite(ctx.sites, x, z, 1)) return;
    const wet = water !== null || (q.coverageMask(x, z) & WET) !== 0;
    const mix = own ?? mixes[q.ringAt(x, z) - 1];
    if (!mix?.length) return;
    const o = choose(mix, x, z, wet, water !== null, pick);
    if (!o) return;
    const t = pick.next();
    const height = o.def.height[0] + (o.def.height[1] - o.def.height[0]) * t;
    const mid = (o.def.height[0] + o.def.height[1]) / 2;
    const radius = (o.def.trunkRadius * height) / mid;
    const yaw = pick.float(0, DET_TAU);
    if (ctx.trails.distance(x, z) < ctx.trailHalfWidth + TRAIL_MARGIN + radius) return;
    if (ctx.lanes && ctx.lanes.distance(x, z) < (ctx.laneHalfWidth ?? 0) + radius) return;
    if (len2(x, z) < clearing + radius) return;
    out.s.push(o.index);
    out.x.push(x);
    out.y.push(footHeight(q, x, z, radius));
    out.z.push(z);
    out.yaw.push(yaw);
    out.h.push(height);
    out.r.push(radius);
  };
  const thickets = ctx.thickets ?? [];
  for (let i = 0; i < pts.x.length; i++) {
    const x = pts.x[i] as number;
    const z = pts.z[i] as number;
    if (!inSite(thickets, x, z, 1)) plant(x, z, pick);
  }
  thickets.forEach((t, i) => {
    const spec = zones.find((z) => z.ring === t.ring)?.vegetation?.thickets;
    if (!spec) return;
    const r = rng.fork(`thicket-${i}`);
    const gap = spec.spacing;
    const inner = poissonDisc(r.fork('points'), t.radius, gap, gap, () => gap);
    const mix = weigh(spec.trees);
    const kind = r.fork('species');
    for (let k = 0; k < inner.x.length; k++)
      plant(t.x + (inner.x[k] as number), t.z + (inner.z[k] as number), kind, mix);
  });
  return {
    species: species.map((s) => s.id),
    kinds: species.map((s) => s.kind),
    perches: species.map((s) => s.perches.map((p) => ({ at: p.at, tags: p.tags }))),
    speciesIndex: Uint8Array.from(out.s),
    x: Float32Array.from(out.x),
    y: Float32Array.from(out.y),
    z: Float32Array.from(out.z),
    yaw: Float32Array.from(out.yaw),
    height: Float32Array.from(out.h),
    radius: Float32Array.from(out.r),
  };
}

/**
 * Scatter rocks and undergrowth by each zone's densities and ground-cover mix (rocks and
 * undergrowth are sampled separately). Rocks with a `blocker` become obstacles. Undergrowth
 * that likes wet ground (reeds) may stand in shallow water.
 */
export function scatterCover(
  ctx: ScatterContext,
  cover: readonly GroundCoverSpec[],
  blockers: Blocker[],
  rng: Rng,
): CoverSet {
  const { q, zones } = ctx;
  const index = new Map(cover.map((c, i) => [c.id, i]));
  const out = {
    k: [] as number[],
    x: [] as number[],
    y: [] as number[],
    z: [] as number[],
    yaw: [] as number[],
    size: [] as number[],
  };
  const clearing = q.world.campClearingRadius + CLEARING_MARGIN;
  for (const cls of ['ROCK', 'FOLIAGE'] as const) {
    const mixes = zones.map((zone) =>
      (zone.vegetation?.groundCover ?? [])
        .filter((g) => {
          const i = index.get(g.cover);
          return i !== undefined && cover[i]?.class === cls && g.weight > 0;
        })
        .map((g) => {
          const i = index.get(g.cover) as number;
          return {
            def: cover[i] as GroundCoverSpec,
            index: i,
            weight: g.weight,
            stand: createNoise(`${ctx.seed}/stands/${g.cover}`),
          };
        }),
    );
    const density = (z: ZoneSpec) =>
      mixes[z.ring - 1]?.length
        ? ((cls === 'ROCK' ? z.vegetation?.rockDensity : z.vegetation?.foliageDensity) ?? 0)
        : 0;
    const field = spacingField(ctx, cls, density);
    const r = rng.fork(cls);
    const pts = poissonDisc(r.fork('points'), ctx.extent, field.min, field.max, field.at);
    const pick = r.fork('kind');
    for (let i = 0; i < pts.x.length; i++) {
      const x = pts.x[i] as number;
      const z = pts.z[i] as number;
      if (len2(x, z) < clearing) continue;
      const water = q.waterAt(x, z);
      if (water?.deep || (water && cls === 'ROCK')) continue;
      const mix = mixes[q.ringAt(x, z) - 1];
      if (!mix?.length) continue;
      const wet = water !== null || (q.coverageMask(x, z) & WET) !== 0;
      const o = choose(mix, x, z, wet, water !== null, pick);
      if (!o) continue;
      const size = pick.float(o.def.size[0], o.def.size[1]);
      const yaw = pick.float(0, DET_TAU);
      const half = size / 2;
      if (ctx.trails.distance(x, z) < ctx.trailHalfWidth + TRAIL_MARGIN + half) continue;
      if (inSite(ctx.sites, x, z, half)) continue;
      // Nothing that blocks the way or the view stands in a sight lane (#442).
      if (
        ctx.lanes &&
        (o.def.blocker || size > LANE_COVER_SIZE) &&
        ctx.lanes.distance(x, z) < (ctx.laneHalfWidth ?? 0) + half
      ) {
        continue;
      }
      const y = footHeight(q, x, z, half * 0.5);
      out.k.push(o.index);
      out.x.push(x);
      out.y.push(y);
      out.z.push(z);
      out.yaw.push(yaw);
      out.size.push(size);
      const b = o.def.blocker;
      if (b) {
        const k = size / o.def.size[1];
        blockers.push({ x, y, z, radius: b.radius * k, height: b.height * k });
      }
    }
  }
  return {
    kinds: cover.map((c) => c.id),
    kind: Uint8Array.from(out.k),
    x: Float32Array.from(out.x),
    y: Float32Array.from(out.y),
    z: Float32Array.from(out.z),
    yaw: Float32Array.from(out.yaw),
    size: Float32Array.from(out.size),
  };
}
