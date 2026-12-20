import type { Rng } from '@fch/shared';
import { DET_TAU, len2 } from '../det-math';
import type { ResourceNodeSite, ResourceNodeSpec, ZoneSpec } from '../types';
import { poissonDisc, spacingFor } from './poisson';

/** Nodes keep this far beyond the camp clearing's edge. */
export const NODE_CLEARING_MARGIN = 6;
/** Nodes stand on ground no steeper than this (rise over run). */
export const NODE_MAX_SLOPE = 0.45;
/** Gap kept between a node and any trunk, rock or log. */
export const NODE_OBSTACLE_GAP = 0.4;

/** An upright obstacle footprint (a trunk, a rock, a slice of a log). */
export interface Circle {
  x: number;
  z: number;
  radius: number;
}

/** The ground questions node placement asks (a `TerrainQueries` answers them all). */
export interface NodeGround {
  heightAt(x: number, z: number): number;
  slopeAt(x: number, z: number): number;
  ringAt(x: number, z: number): number;
  /** Any water here (null when dry). */
  waterAt(x: number, z: number): object | null;
}

export interface NodeScatterContext {
  ground: NodeGround;
  zones: readonly ZoneSpec[];
  /** Scatter within this distance of the camp (the playable radius). */
  extent: number;
  campClearingRadius: number;
  /** Distance to the nearest trail centre line. */
  trailDistance(x: number, z: number): number;
  trailHalfWidth: number;
  /** Site footprints (landmarks, points of interest) to keep clear. */
  sites: readonly Circle[];
  /** Trunks, rocks and logs to keep clear of. */
  obstacles: readonly Circle[];
}

/** A bucket grid over circles, for "does anything overlap this disc" checks. */
class CircleGrid {
  private readonly cells = new Map<number, Circle[]>();
  private readonly reach: number;
  private readonly bucket: number;

  constructor(circles: readonly Circle[], bucket = 8) {
    this.bucket = bucket;
    let biggest = 0;
    for (const c of circles) {
      biggest = Math.max(biggest, c.radius);
      const key = this.key(Math.floor(c.x / bucket), Math.floor(c.z / bucket));
      let list = this.cells.get(key);
      if (!list) this.cells.set(key, (list = []));
      list.push(c);
    }
    this.reach = biggest;
  }

  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  overlaps(x: number, z: number, radius: number): boolean {
    const r = radius + this.reach;
    const x0 = Math.floor((x - r) / this.bucket);
    const x1 = Math.floor((x + r) / this.bucket);
    const z0 = Math.floor((z - r) / this.bucket);
    const z1 = Math.floor((z + r) / this.bucket);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const c of this.cells.get(this.key(cx, cz)) ?? []) {
          const d = radius + c.radius;
          const dx = c.x - x;
          const dz = c.z - z;
          if (dx * dx + dz * dz < d * d) return true;
        }
      }
    }
    return false;
  }
}

/**
 * Scatter resource nodes (#34). Each zone's node density is the sum of the `weight`s its node
 * kinds give it (nodes per hectare); Poisson-disc sampling spaces them, and each sample picks a
 * kind by those weights. Nothing goes in the camp clearing, in water, on steep ground, on a
 * trail, inside a site, or against a trunk, rock or log. Each node records its ring, so the sim
 * can make yields richer further out. Deterministic: content in ID order and seeded draws only.
 */
export function scatterResourceNodes(
  ctx: NodeScatterContext,
  specs: readonly ResourceNodeSpec[],
  rng: Rng,
): ResourceNodeSite[] {
  const mixes = ctx.zones.map((zone) =>
    specs
      .map((spec) => ({
        spec,
        weight: spec.zones.find((z) => z.zone === zone.id)?.weight ?? 0,
      }))
      .filter((o) => o.weight > 0),
  );
  const density = mixes.map((mix) => mix.reduce((sum, o) => sum + o.weight, 0));
  const spacing = density.map(spacingFor);
  const live = spacing.filter((s) => s > 0);
  if (live.length === 0) return [];
  const points = poissonDisc(
    rng.fork('points'),
    ctx.extent,
    Math.min(...live),
    Math.max(...live),
    (x, z) => spacing[ctx.ground.ringAt(x, z) - 1] ?? 0,
  );
  const obstacles = new CircleGrid(ctx.obstacles);
  const sites = new CircleGrid(ctx.sites, 32);
  const pick = rng.fork('kind');
  const clearing = ctx.campClearingRadius + NODE_CLEARING_MARGIN;
  const out: ResourceNodeSite[] = [];
  for (let i = 0; i < points.x.length; i++) {
    const x = points.x[i] as number;
    const z = points.z[i] as number;
    if (len2(x, z) < clearing || len2(x, z) > ctx.extent) continue;
    const ring = ctx.ground.ringAt(x, z);
    const mix = mixes[ring - 1];
    const total = density[ring - 1] ?? 0;
    if (!mix?.length || !(total > 0)) continue;
    // Draw the kind, size and turn before any check, so a rejected sample never shifts the
    // draws of the samples after it differently from one engine to another.
    let t = pick.next() * total;
    let chosen = mix[mix.length - 1]!.spec;
    for (const o of mix) {
      t -= o.weight;
      if (t < 0) {
        chosen = o.spec;
        break;
      }
    }
    const size = pick.float(chosen.size[0], chosen.size[1]);
    const yaw = pick.float(0, DET_TAU);
    const half = size / 2;
    if (ctx.ground.waterAt(x, z) || ctx.ground.slopeAt(x, z) > NODE_MAX_SLOPE) continue;
    if (ctx.trailDistance(x, z) < ctx.trailHalfWidth + half + 0.5) continue;
    if (sites.overlaps(x, z, half)) continue;
    if (obstacles.overlaps(x, z, half + NODE_OBSTACLE_GAP)) continue;
    const r = half * 0.6;
    const y = Math.min(
      ctx.ground.heightAt(x, z),
      ctx.ground.heightAt(x + r, z),
      ctx.ground.heightAt(x - r, z),
      ctx.ground.heightAt(x, z + r),
      ctx.ground.heightAt(x, z - r),
    );
    out.push({ id: out.length, node: chosen.id, ring, x, y, z, yaw, size });
  }
  return out;
}
