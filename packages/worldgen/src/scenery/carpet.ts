import { createRng } from '@fch/shared';
import { DET_TAU, len2 } from '../det-math';
import { createNoise } from '../noise';
import { featureBit, type TerrainQueries } from '../queries';
import type { GroundCoverSpec, ZoneSpec } from '../types';
import { choose, inSite, type Weighted } from './vegetation';

/** Side of one carpet cell, in metres. */
export const CARPET_CELL = 12;
/** Drifts of undergrowth are about this wide, in metres. */
const DRIFT = 11;
/** Breadth of the clumps left standing in the camp clearing (metres). */
const CLUMP = 5;
/** How thick a clump may grow at the edge of the camp clearing (0..1). */
const TRODDEN = 0.9;
/** Plants that can grow taller than this (metres) keep `TALL_CLEAR` metres from a trail. */
const TALL = 1.8;
const TALL_CLEAR = 3.5;
/** How far past a trailside find's footprint its ground is trodden (metres, #442). */
const FIND_TRODDEN = 0.6;
const WET = featureBit('STREAM') | featureBit('BOG');

/** The plants of one cell, as columns; `kind` indexes `Carpet.kinds`. */
export interface CarpetPlants {
  kind: number[];
  x: number[];
  y: number[];
  z: number[];
  yaw: number[];
  size: number[];
}

export interface Carpet {
  /** Ground-cover content IDs. */
  readonly kinds: readonly string[];
  /** The plants of cell (cx, cz), which spans `CARPET_CELL` metres from (cx, cz) × `CARPET_CELL`. */
  cell(cx: number, cz: number): CarpetPlants;
}

/**
 * The small undergrowth (`zone.vegetation.carpet`), grown a cell at a time (#259). A world of it
 * would be hundreds of thousands of plants, so it is not in `WorldData`: a cell is a pure function
 * of the seed and its coordinates, so every client sees the same ferns in the same places, in any
 * order. Scenery only: nothing here collides or can be gathered.
 */
export function createCarpet(
  q: TerrainQueries,
  zones: readonly ZoneSpec[],
  cover: readonly GroundCoverSpec[],
): Carpet {
  const seed = q.world.seed;
  const kinds = [...cover].sort((a, b) => (a.id < b.id ? -1 : 1));
  const byRing = new Map(
    zones.map((zone) => {
      const spec = zone.vegetation?.carpet;
      const plants = (spec?.plants ?? []).flatMap((p): Weighted<GroundCoverSpec>[] => {
        const index = kinds.findIndex((k) => k.id === p.cover);
        const def = kinds[index];
        if (!def || !(p.weight > 0)) return [];
        return [{ def, index, weight: p.weight, stand: createNoise(`${seed}/carpet/${p.cover}`) }];
      });
      return [zone.ring, spec && plants.length ? { spec, plants } : null] as const;
    }),
  );
  const drifts = createNoise(`${seed}/carpet/drifts`);
  const clearing = q.world.campClearingRadius;
  // What survives the feet at camp grows in clumps with bare ground between, never sprinkled.
  const clumps = createNoise(`${seed}/carpet/clumps`);
  const patch = (x: number, z: number) => {
    const k = Math.min(1, Math.max(0, (clumps.fbm(x / CLUMP, z / CLUMP, 2) + 0.02) / 0.16));
    return k * k;
  };
  const sites = [...q.world.pois, ...q.world.landmarks];
  // A find beside a trail is small and low (#442): its whole footprint is trodden, or the
  // ferns hide what it is from the path.
  const finds = q.world.pois.filter((p) => p.trailside);

  return {
    kinds: kinds.map((k) => k.id),
    cell(cx, cz) {
      const out: CarpetPlants = { kind: [], x: [], y: [], z: [], yaw: [], size: [] };
      const mid = CARPET_CELL / 2;
      const ring = byRing.get(q.ringAt(cx * CARPET_CELL + mid, cz * CARPET_CELL + mid));
      if (!ring) return out;
      const { spec, plants } = ring;
      const rng = createRng(`${seed}/carpet/${cx}/${cz}`);
      // Only the sites and finds that reach this cell: a world has hundreds of them.
      const x0 = cx * CARPET_CELL;
      const z0 = cz * CARPET_CELL;
      const reach = (s: { x: number; z: number; radius: number }, pad: number) =>
        s.x + s.radius + pad > x0 &&
        s.x - s.radius - pad < x0 + CARPET_CELL &&
        s.z + s.radius + pad > z0 &&
        s.z - s.radius - pad < z0 + CARPET_CELL;
      const cellSites = sites.filter((s) => reach(s, 0));
      const cellFinds = finds.filter((s) => reach(s, FIND_TRODDEN));
      const step = 1 / Math.sqrt(Math.max(1e-3, spec.density));
      const n = Math.max(1, Math.round(CARPET_CELL / step));
      const gap = CARPET_CELL / n;
      for (let i = 0; i < n * n; i++) {
        const x = cx * CARPET_CELL + ((i % n) + rng.next()) * gap;
        const z = cz * CARPET_CELL + (Math.floor(i / n) + rng.next()) * gap;
        const roll = rng.next();
        const drift = 0.5 + 0.5 * drifts.fbm(x / DRIFT, z / DRIFT, 2);
        // Patchy cover: thick inside a drift, thin outside it.
        const t = Math.min(1, Math.max(0, (drift - 0.36) / 0.22));
        let chance = 1 - spec.patchiness * (1 - t);
        const camp = len2(x, z);
        // The camp's own ground is trodden bare round the fire; tufts grow in towards the trees.
        const trodden = camp < clearing;
        if (trodden && camp < clearing * 0.2) continue;
        // Trodden ground: trails stay bare, their edges and the camp's fill in.
        const trail = q.trailDistance(x, z);
        if (trail < 1.1) continue;
        chance *=
          Math.min(1, (trail - 0.9) / 1.8) *
          (trodden
            ? TRODDEN * patch(x, z) * (0.3 + (0.7 * camp) / clearing)
            : Math.min(1, 0.7 + (camp - clearing) / 8));
        if (inSite(cellSites, x, z, -1.5) || inSite(cellFinds, x, z, FIND_TRODDEN)) chance *= 0.16;
        if (roll > chance) continue;
        const mask = q.coverageMask(x, z);
        const wet = (mask & WET) !== 0;
        if (wet && q.waterAt(x, z)) continue;
        if (q.slopeAt(x, z) > 1.1) continue;
        const o = choose(plants, x * 3, z * 3, wet, false, rng);
        if (!o) continue;
        // Nothing tall beside a path, where it would stand between the walker and the camera.
        if (o.def.size[1] > TALL && (trail < TALL_CLEAR || trodden)) continue;
        out.kind.push(o.index);
        out.x.push(x);
        out.y.push(q.heightAt(x, z));
        out.z.push(z);
        out.yaw.push(rng.float(0, DET_TAU));
        out.size.push(
          rng.float(o.def.size[0], o.def.size[1]) * (trodden ? 0.45 + 0.4 * (camp / clearing) : 1),
        );
      }
      return out;
    },
  };
}
