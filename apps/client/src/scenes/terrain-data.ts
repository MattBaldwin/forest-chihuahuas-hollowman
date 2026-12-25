import type { ZoneDef } from '@fch/content';
import { RingMap, TerrainQueries, createNoise, type WorldData } from '@fch/worldgen';
import { BufferAttribute, BufferGeometry, Color } from 'three';

/**
 * The terrain's mesh data, built from `WorldData` with no renderer: the world worker builds it off
 * the main thread and transfers it (#161), and `createTerrainView` only wraps the buffers in
 * geometries. Every array is a typed array, so it packs and transfers with no copy.
 */

/** Cells per side of one terrain chunk (one mesh, culled as a unit). */
export const CHUNK = 63;
/** Zone colours blend over this distance either side of a ring boundary, in metres. */
const ZONE_BLEND = 30;
/** Metres per repeat of the forest-floor texture (UVs are world metres / this). */
export const GROUND_TILE = 3;

export interface MeshBuffers {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  index: Uint16Array | Uint32Array;
  /** Bounding sphere: centre x, y, z and radius. */
  sphere: Float32Array;
}

export interface TerrainChunkData extends MeshBuffers {
  uv: Float32Array;
  /** Floor weights per vertex, 0..255: moss, leaf litter, ash, bare ground (`forest-materials`). */
  splat: Uint8Array;
  /** Bounding box: min x, y, z, max x, y, z. */
  box: Float32Array;
  /** The stream and bog surface over this chunk, if any. */
  water: MeshBuffers | null;
}

export interface TerrainMeshData {
  chunks: TerrainChunkData[];
}

interface Palette {
  ground: Color;
  groundAlt: Color;
  rock: Color;
  water: Color;
  /** Fallen leaves (late autumn), and how much of the floor they cover (0..1). */
  litter: Color;
  litterAmount: Color;
  /** How alive the ring is (0..1), as a grey colour. */
  vitality: Color;
}

/** Worn earth on trails. */
const TRAIL_COLOR = new Color('#231b14');

function palettes(world: WorldData, zones: readonly ZoneDef[]): Palette[] {
  return world.zones.map((layout) => {
    const def = zones.find((z) => z.id === layout.id);
    const p = def?.palette ?? { ground: '#222', groundAlt: '#222', rock: '#444', water: '#111' };
    const amount = def?.vegetation?.leafLitter ?? 0;
    return {
      ground: new Color(p.ground),
      groundAlt: new Color(p.groundAlt),
      rock: new Color(p.rock),
      water: new Color(p.water),
      litter: new Color(def?.vegetation?.litterColor ?? p.ground),
      // Carried as a grey colour so it blends across ring boundaries like the others.
      litterAmount: new Color(amount, amount, amount),
      vitality: new Color().setScalar(def?.vegetation?.vitality ?? 0.7),
    };
  });
}

function indexArray(values: number[], vertices: number): Uint16Array | Uint32Array {
  return vertices > 65535 ? Uint32Array.from(values) : Uint16Array.from(values);
}

function bounds(
  geo: BufferGeometry,
  withBox: boolean,
): { sphere: Float32Array; box: Float32Array } {
  geo.computeBoundingSphere();
  const s = geo.boundingSphere!;
  const sphere = Float32Array.of(s.center.x, s.center.y, s.center.z, s.radius);
  let box = new Float32Array(0);
  if (withBox) {
    geo.computeBoundingBox();
    const b = geo.boundingBox!;
    box = Float32Array.of(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
  }
  return { sphere, box };
}

/**
 * The heightmap as chunked meshes whose colours blend between the zones' palettes (rock on steep
 * ground, dark wet earth by water, worn trails, drifts of leaves), plus the water surfaces of
 * streams and bogs. Pure: the same world gives the same buffers on any thread.
 */
export function buildTerrainMeshData(world: WorldData, zones: readonly ZoneDef[]): TerrainMeshData {
  const queries = new TerrainQueries(world);
  const rings = new RingMap(world.seed, world.zones);
  const pal = palettes(world, zones);
  const patches = createNoise(`${world.seed}/render/patches`);
  const hm = world.heightmap;
  const w = hm.cols + 1;
  const half = hm.cols / 2;

  const blend = (rr: number, get: (p: Palette) => Color, out: Color) => {
    out.copy(get(pal[0] as Palette));
    for (let i = 0; i < world.zones.length - 1; i++) {
      const b = world.zones[i]!.outerRadius;
      if (rr < b - ZONE_BLEND) break;
      const t = Math.min(1, Math.max(0, (rr - (b - ZONE_BLEND)) / (2 * ZONE_BLEND)));
      out.lerp(get(pal[i + 1] as Palette), t * t * (3 - 2 * t));
    }
    return out;
  };

  // Per-vertex colour and water surface over the whole grid (shared by neighbouring chunks).
  const colors = new Float32Array(w * w * 3);
  const surface = new Float32Array(w * w).fill(Number.NaN);
  const normals = new Float32Array(w * w * 3);
  const splats = new Uint8Array(w * w * 4);
  const vital = new Color();
  const clumps = createNoise(`${world.seed}/render/moss`);
  const ground = new Color();
  const alt = new Color();
  const rock = new Color();
  const wet = new Color();
  const litter = new Color();
  const litterAmount = new Color();
  const drifts = createNoise(`${world.seed}/render/litter`);
  const h = (row: number, col: number) =>
    hm.heights[Math.min(hm.rows, Math.max(0, row)) * w + Math.min(hm.cols, Math.max(0, col))]!;
  for (let row = 0; row <= hm.rows; row++) {
    const z = (row - half) * hm.cellSize;
    for (let col = 0; col <= hm.cols; col++) {
      const x = (col - half) * hm.cellSize;
      const i = row * w + col;
      const nx = h(row, col - 1) - h(row, col + 1);
      const nz = h(row - 1, col) - h(row + 1, col);
      const ny = 2 * hm.cellSize;
      const nl = Math.hypot(nx, ny, nz);
      normals[i * 3] = nx / nl;
      normals[i * 3 + 1] = ny / nl;
      normals[i * 3 + 2] = nz / nl;
      const rr = rings.ringRadius(x, z);
      blend(rr, (p) => p.ground, ground);
      blend(rr, (p) => p.groundAlt, alt);
      ground.lerp(alt, 0.5 + 0.5 * patches.fbm(x / 24, z / 24, 3));
      // Late autumn: a thick floor of fallen leaves, in drifts.
      blend(rr, (p) => p.litterAmount, litterAmount);
      blend(rr, (p) => p.litter, litter);
      const drift = 0.55 + 0.45 * drifts.fbm(x / 9, z / 9, 3);
      ground.lerp(litter, Math.min(1, Math.max(0, litterAmount.r * drift * 1.1)));
      const steep = 1 - ny / nl;
      ground.lerp(
        blend(rr, (p) => p.rock, rock),
        Math.min(1, Math.max(0, (steep - 0.12) / 0.25)),
      );
      const water = queries.waterAt(x, z);
      if (water) surface[i] = water.surface;
      // Ground near water reads dark and wet.
      const damp = water ? 1 : queries.featuresAt(x, z).some((t) => t === 'STREAM' || t === 'BOG');
      if (damp)
        ground.lerp(
          blend(rr, (p) => p.water, wet),
          water ? 0.55 : 0.3,
        );
      // Trails: worn, darker earth through the leaves.
      const td = queries.trailDistance(x, z);
      if (td < 3) ground.lerp(TRAIL_COLOR, 0.75 * (1 - Math.max(0, td - 1) / 2));
      // Which floor shows: moss and litter where the forest lives, ash where it is dead.
      const v = blend(rr, (p) => p.vitality, vital).r;
      const dead = Math.min(1, Math.max(0, (0.5 - v) / 0.4));
      const clump = 0.5 + 0.5 * clumps.fbm(x / 7, z / 7, 3) + 0.25 * patches.fbm(x / 24, z / 24, 2);
      // Trails, and the earth round the fire that everyone walks on, broken up at its edge.
      const camp = Math.hypot(x, z);
      const hearth = 0.75 - (camp - world.campClearingRadius * (0.05 + 0.13 * clump)) / 5;
      // Feet have worn bare patches in the clearing; moss and grass hold the ground between.
      const scuffed =
        camp < world.campClearingRadius ? Math.min(0.7, Math.max(0, (clump - 0.68) / 0.22)) : 0;
      const worn = Math.max(
        scuffed,
        td < 3.4 ? 1 - Math.max(0, td - 0.9) / 2.5 : 0,
        Math.min(1, Math.max(0, hearth)),
      );
      if (camp < world.campClearingRadius) ground.lerp(TRAIL_COLOR, 0.6 * worn);
      const moss = (1 - dead) * Math.min(1, Math.max(0, (clump - 0.66 + v * 0.5) / 0.3));
      const mossy = moss * (1 - worn);
      splats[i * 4] = Math.round(255 * mossy);
      splats[i * 4 + 1] = Math.round(255 * (1 - dead) * (1 - mossy * 0.8));
      splats[i * 4 + 2] = Math.round(255 * dead);
      const rocky = Math.min(1, Math.max(0, (steep - 0.12) / 0.25));
      splats[i * 4 + 3] = Math.round(
        255 * Math.min(1, Math.max(rocky * 0.9, water ? 0.9 : damp ? 0.35 : 0, worn * 0.55)),
      );
      colors[i * 3] = ground.r;
      colors[i * 3 + 1] = ground.g;
      colors[i * 3 + 2] = ground.b;
    }
  }

  const chunks: TerrainChunkData[] = [];
  for (let r0 = 0; r0 < hm.rows; r0 += CHUNK) {
    for (let c0 = 0; c0 < hm.cols; c0 += CHUNK) {
      const rows = Math.min(CHUNK, hm.rows - r0);
      const cols = Math.min(CHUNK, hm.cols - c0);
      const vw = cols + 1;
      const n = (rows + 1) * vw;
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      const splat = new Uint8Array(n * 4);
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c <= cols; c++) {
          const src = (r0 + r) * w + (c0 + c);
          const dst = r * vw + c;
          pos[dst * 3] = (c0 + c - half) * hm.cellSize;
          pos[dst * 3 + 1] = hm.heights[src]!;
          pos[dst * 3 + 2] = (r0 + r - half) * hm.cellSize;
          for (let k = 0; k < 3; k++) {
            nor[dst * 3 + k] = normals[src * 3 + k]!;
            col[dst * 3 + k] = colors[src * 3 + k]!;
          }
          for (let k = 0; k < 4; k++) splat[dst * 4 + k] = splats[src * 4 + k]!;
        }
      }
      const index: number[] = [];
      const waterIndex: number[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = r * vw + c;
          const b = a + 1;
          const d = a + vw;
          const e = d + 1;
          index.push(a, d, b, b, d, e);
          const corners = [a, b, d, e].map((v) => {
            const rr = Math.floor(v / vw);
            return surface[(r0 + rr) * w + c0 + (v - rr * vw)]!;
          });
          if (corners.some((s) => !Number.isNaN(s))) waterIndex.push(a, d, b, b, d, e);
        }
      }
      // World-space UVs, so the forest-floor texture tiles seamlessly across chunks.
      const uv = new Float32Array(n * 2);
      for (let v = 0; v < n; v++) {
        uv[v * 2] = pos[v * 3]! / GROUND_TILE;
        uv[v * 2 + 1] = pos[v * 3 + 2]! / GROUND_TILE;
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pos, 3));
      const chunkBounds = bounds(geo, true);

      let water: MeshBuffers | null = null;
      if (waterIndex.length) {
        // The water surface: wet corners at their surface; dry corners take a wet neighbour's
        // level, so the sheet meets the bank instead of floating over it.
        const wpos = pos.slice();
        const wcol = new Float32Array(n * 3);
        for (let r = 0; r <= rows; r++) {
          for (let c = 0; c <= cols; c++) {
            const src = (r0 + r) * w + (c0 + c);
            const dst = r * vw + c;
            let s = surface[src]!;
            if (Number.isNaN(s)) {
              let sum = 0;
              let count = 0;
              for (const [dr, dc] of [
                [-1, 0],
                [1, 0],
                [0, -1],
                [0, 1],
              ] as const) {
                const v =
                  surface[
                    Math.min(hm.rows, Math.max(0, r0 + r + dr)) * w +
                      Math.min(hm.cols, Math.max(0, c0 + c + dc))
                  ]!;
                if (!Number.isNaN(v)) {
                  sum += v;
                  count++;
                }
              }
              s = count ? sum / count : hm.heights[src]!;
            }
            wpos[dst * 3 + 1] = s;
            const x = pos[dst * 3]!;
            const z = pos[dst * 3 + 2]!;
            blend(rings.ringRadius(x, z), (p) => p.water, wet);
            wcol[dst * 3] = wet.r;
            wcol[dst * 3 + 1] = wet.g;
            wcol[dst * 3 + 2] = wet.b;
          }
        }
        const windex = indexArray(waterIndex, n);
        const wgeo = new BufferGeometry();
        wgeo.setAttribute('position', new BufferAttribute(wpos, 3));
        wgeo.setIndex(new BufferAttribute(windex, 1));
        wgeo.computeVertexNormals();
        water = {
          position: wpos,
          normal: wgeo.getAttribute('normal').array as Float32Array,
          color: wcol,
          index: windex,
          sphere: bounds(wgeo, false).sphere,
        };
      }
      chunks.push({
        position: pos,
        normal: nor,
        color: col,
        uv,
        splat,
        index: indexArray(index, n),
        sphere: chunkBounds.sphere,
        box: chunkBounds.box,
        water,
      });
    }
  }
  return { chunks };
}
