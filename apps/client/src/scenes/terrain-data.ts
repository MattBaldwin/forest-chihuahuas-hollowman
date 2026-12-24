import type { ZoneDef } from '@fch/content';
import { RingMap, TerrainQueries, createNoise, type WorldData } from '@fch/worldgen';
import { BufferAttribute, BufferGeometry, Color } from 'three';
import { DEPTH_TO_SHORE, SHORE_NOISE, shoreField } from '../water/shore-field';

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

/**
 * A water surface (#242): the mesh plus, per vertex, the water's depth there (metres; zero or
 * below on the dry corners at the bank, so the surface fades out at its edge) and its current
 * (x, z in m/s), which the water shader scrolls its ripples along.
 */
export interface WaterBuffers extends MeshBuffers {
  depth: Float32Array;
  flow: Float32Array;
  /**
   * Signed distance to the water's edge, metres (+ in the water): the nearer of the footprint's
   * edge (`shoreField`) and where the bank rises out of the water. The shader cuts the sheet
   * along it, so the water meets the bank on an irregular line, not on grid cells.
   */
  shore: Float32Array;
}

export interface TerrainChunkData extends MeshBuffers {
  uv: Float32Array;
  /** Bounding box: min x, y, z, max x, y, z. */
  box: Float32Array;
  /** The stream and bog surface over this chunk, if any. */
  water: WaterBuffers | null;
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
}

/** Worn earth on trails. */
const TRAIL_COLOR = new Color('#231b14');
/** Metres of darker, wet ground on the bank outside a stream or bog. */
const WET_MARGIN = 3;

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
  const shoreline = shoreField(world);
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
  const flowGrid = new Float32Array(w * w * 2);
  const normals = new Float32Array(w * w * 3);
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
      if (water) {
        surface[i] = water.surface;
        flowGrid[i * 2] = water.flowX;
        flowGrid[i * 2 + 1] = water.flowZ;
      }
      // Ground near water reads dark and wet: in it, on the bank within the footprint, and in a
      // margin a few metres out that fades to dry.
      const lvl = shoreline.level[i]!;
      const edge = Number.isNaN(lvl)
        ? -WET_MARGIN
        : Math.min(shoreline.dist[i]!, (lvl - hm.heights[i]!) * DEPTH_TO_SHORE);
      const damp = water
        ? 0.55
        : edge >= 0
          ? 0.55
          : 0.55 * Math.max(0, 1 + edge / WET_MARGIN) ** 1.5;
      if (damp > 0)
        ground.lerp(
          blend(rr, (p) => p.water, wet),
          damp,
        );
      // Trails: worn, darker earth through the leaves.
      const td = queries.trailDistance(x, z);
      if (td < 3) ground.lerp(TRAIL_COLOR, 0.75 * (1 - Math.max(0, td - 1) / 2));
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
          // Any cell the water's edge (with the shader's noise) can reach into.
          const near = [a, b, d, e].some((v) => {
            const rr = Math.floor(v / vw);
            const k = (r0 + rr) * w + c0 + (v - rr * vw);
            const lvl = shoreline.level[k]!;
            if (Number.isNaN(lvl)) return false;
            const shore = Math.min(shoreline.dist[k]!, (lvl - hm.heights[k]!) * DEPTH_TO_SHORE);
            return shore > -SHORE_NOISE;
          });
          if (near || corners.some((s) => !Number.isNaN(s))) waterIndex.push(a, d, b, b, d, e);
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

      let water: WaterBuffers | null = null;
      if (waterIndex.length) {
        // The water surface: wet corners at their surface; dry corners take a wet neighbour's
        // level, so the sheet meets the bank instead of floating over it.
        const wpos = pos.slice();
        const wcol = new Float32Array(n * 3);
        const wdepth = new Float32Array(n);
        const wflow = new Float32Array(n * 2);
        const wshore = new Float32Array(n);
        for (let r = 0; r <= rows; r++) {
          for (let c = 0; c <= cols; c++) {
            const src = (r0 + r) * w + (c0 + c);
            const dst = r * vw + c;
            let s = surface[src]!;
            let fx = flowGrid[src * 2]!;
            let fz = flowGrid[src * 2 + 1]!;
            if (Number.isNaN(s)) {
              let sum = 0;
              let count = 0;
              fx = 0;
              fz = 0;
              for (const [dr, dc] of [
                [-1, 0],
                [1, 0],
                [0, -1],
                [0, 1],
              ] as const) {
                const k =
                  Math.min(hm.rows, Math.max(0, r0 + r + dr)) * w +
                  Math.min(hm.cols, Math.max(0, c0 + c + dc));
                const v = surface[k]!;
                if (!Number.isNaN(v)) {
                  sum += v;
                  fx += flowGrid[k * 2]!;
                  fz += flowGrid[k * 2 + 1]!;
                  count++;
                }
              }
              // Prefer the level of the water whose edge this corner is near; else a neighbour's.
              const near = shoreline.level[src]!;
              s = !Number.isNaN(near) ? near : count ? sum / count : hm.heights[src]!;
              if (count) {
                fx /= count;
                fz /= count;
              }
            }
            wpos[dst * 3 + 1] = s;
            // Below zero on a dry corner whose ground stands above the water: the edge fades out.
            wdepth[dst] = s - hm.heights[src]!;
            wshore[dst] = Math.min(shoreline.dist[src]!, wdepth[dst]! * DEPTH_TO_SHORE);
            wflow[dst * 2] = fx;
            wflow[dst * 2 + 1] = fz;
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
          depth: wdepth,
          flow: wflow,
          shore: wshore,
        };
      }
      chunks.push({
        position: pos,
        normal: nor,
        color: col,
        uv,
        index: indexArray(index, n),
        sphere: chunkBounds.sphere,
        box: chunkBounds.box,
        water,
      });
    }
  }
  return { chunks };
}
