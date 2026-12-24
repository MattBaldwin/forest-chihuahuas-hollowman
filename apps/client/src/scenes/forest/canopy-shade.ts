import type { TreeSpeciesDef } from '@fch/content';
import type { TerrainQueries, WorldData } from '@fch/worldgen';
import { DataTexture, LinearFilter, RGFormat, UnsignedByteType } from 'three';

/** Metres per texel of the canopy-shade map. */
export const SHADE_CELL = 4;
/** How dark the middle of a thicket is, whatever stands in it (0..1). */
const THICKET_SHADE = 0.97;

/** Closed canopy per point of the world, and the ground's height there (see `HeightFog`). */
export interface CanopyShade {
  /** R = closed canopy overhead (0 open sky .. 1 none gets in), G = ground height. */
  texture: DataTexture;
  /** World x and z of the texture's corner, and 1 / its side in metres. */
  rect: [number, number, number];
  /** Ground height at G = 0 and the metres G spans. */
  heights: [number, number];
  /** The shade at a point (0..1), e.g. to hang sun shafts at a clearing's edge. */
  at(x: number, z: number): number;
}

export type ShadeSpecies = Pick<TreeSpeciesDef, 'id' | 'kind' | 'crown'>;

/**
 * How much canopy is over every point of the forest (#259): each tree closes a share of the sky
 * under its crown, thickets close nearly all of it, and so do narrow gullies. The renderer darkens
 * daylight by it, so the dark places are dark because the forest there is thick.
 */
export function buildCanopyShade(
  world: WorldData,
  q: Pick<TerrainQueries, 'heightAt' | 'featuresAt'>,
  species: readonly ShadeSpecies[],
  withered: (tree: number) => boolean,
): CanopyShade {
  const hm = world.heightmap;
  const side = hm.cols * hm.cellSize;
  const n = Math.ceil(side / SHADE_CELL);
  const x0 = -side / 2;
  const open = new Float32Array(n * n).fill(1);
  const stamp = (x: number, z: number, r: number, shade: (k: number) => number) => {
    const a = Math.max(0, Math.floor((x - r - x0) / SHADE_CELL));
    const b = Math.min(n - 1, Math.floor((x + r - x0) / SHADE_CELL));
    const c = Math.max(0, Math.floor((z - r - x0) / SHADE_CELL));
    const d = Math.min(n - 1, Math.floor((z + r - x0) / SHADE_CELL));
    for (let row = c; row <= d; row++)
      for (let col = a; col <= b; col++) {
        const dx = x0 + (col + 0.5) * SHADE_CELL - x;
        const dz = x0 + (row + 0.5) * SHADE_CELL - z;
        const k = 1 - Math.hypot(dx, dz) / r;
        if (k > 0) open[row * n + col]! *= 1 - shade(k);
      }
  };
  const t = world.trees;
  const defs = t.species.map((id) => species.find((s) => s.id === id));
  for (let i = 0; i < t.x.length; i++) {
    const def = defs[t.speciesIndex[i]!];
    if (!def || def.kind === 'SNAG') continue;
    const full = withered(i) ? 0.1 : def.kind === 'CONIFER' ? 0.62 : 0.5;
    const r = Math.max(SHADE_CELL * 0.8, def.crown.width * t.height[i]! * 1.25);
    stamp(t.x[i]!, t.z[i]!, r, (k) => full * Math.min(1, k * 1.8));
  }
  for (const k of world.thickets)
    // Reaching past its edge trees, so the whole stand is a dark gap in the treeline from afar.
    stamp(k.x, k.z, k.radius * 1.35, (d) => THICKET_SHADE * Math.min(1, d * 5));

  let lo = Infinity;
  let hi = -Infinity;
  for (const h of hm.heights) {
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  const span = Math.max(1, hi - lo);
  const data = new Uint8Array(n * n * 2);
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) {
      const i = row * n + col;
      const x = x0 + (col + 0.5) * SHADE_CELL;
      const z = x0 + (row + 0.5) * SHADE_CELL;
      if (q.featuresAt(x, z).some((f) => f === 'GULLY')) open[i]! *= 0.4;
      data[i * 2] = Math.round((1 - open[i]!) * 255);
      data[i * 2 + 1] = Math.round(((q.heightAt(x, z) - lo) / span) * 255);
    }
  const texture = new DataTexture(data, n, n, RGFormat, UnsignedByteType);
  texture.name = 'canopy-shade';
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return {
    texture,
    rect: [x0, x0, 1 / (n * SHADE_CELL)],
    heights: [lo, span],
    at(x, z) {
      const col = Math.floor((x - x0) / SHADE_CELL);
      const row = Math.floor((z - x0) / SHADE_CELL);
      return col < 0 || row < 0 || col >= n || row >= n ? 0 : 1 - open[row * n + col]!;
    },
  };
}
