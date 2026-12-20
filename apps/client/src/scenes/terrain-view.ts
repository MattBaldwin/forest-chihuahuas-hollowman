import type { ZoneDef } from '@fch/content';
import { RingMap, TerrainQueries, createNoise, type WorldData } from '@fch/worldgen';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { createGroundMaterial, GROUND_TILE } from './flora/materials';
import { barkMaps } from './flora/textures';

/** Cells per side of one terrain chunk (one mesh, culled as a unit). */
const CHUNK = 63;
/** Zone colours blend over this distance either side of a ring boundary, in metres. */
const ZONE_BLEND = 30;

export interface TerrainView {
  root: Group;
  /** Meshes the camera must not clip into. */
  collidables: Object3D[];
  queries: TerrainQueries;
  heightAt(x: number, z: number): number;
  dispose(): void;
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

/**
 * Draws a generated world: the heightmap as chunked meshes whose colours blend between the
 * zones' palettes (rock on steep ground, dark wet earth by water), water surfaces for streams
 * and bogs, and the deadfall logs. Presentation only: every shape comes from `WorldData`, the
 * same data the sim collides with.
 */
export function createTerrainView(
  world: WorldData,
  zones: readonly ZoneDef[],
  renderer?: WebGLRenderer,
): TerrainView {
  const root = new Group();
  root.name = 'terrain';
  const collidables: Object3D[] = [];
  const disposables: { dispose(): void }[] = [];
  const queries = new TerrainQueries(world);
  const rings = new RingMap(world.seed, world.zones);
  const pal = palettes(world, zones);
  const patches = createNoise(`${world.seed}/render/patches`);
  const hm = world.heightmap;
  const w = hm.cols + 1;
  const half = hm.cols / 2;
  const groundMat = createGroundMaterial(renderer);
  const waterMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.86,
  });
  disposables.push(groundMat, waterMat);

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
      colors[i * 3] = ground.r;
      colors[i * 3 + 1] = ground.g;
      colors[i * 3 + 2] = ground.b;
    }
  }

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
          if (corners.some((s) => !Number.isNaN(s))) waterIndex.push(a, d, b, b, d, e);
        }
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pos, 3));
      geo.setAttribute('normal', new BufferAttribute(nor, 3));
      geo.setAttribute('color', new BufferAttribute(col, 3));
      // World-space UVs, so the forest-floor texture tiles seamlessly across chunks.
      const uv = new Float32Array((pos.length / 3) * 2);
      for (let v = 0; v < pos.length / 3; v++) {
        uv[v * 2] = pos[v * 3]! / GROUND_TILE;
        uv[v * 2 + 1] = pos[v * 3 + 2]! / GROUND_TILE;
      }
      geo.setAttribute('uv', new BufferAttribute(uv, 2));
      geo.setIndex(index);
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const mesh = new Mesh(geo, groundMat);
      mesh.name = 'terrain-chunk';
      root.add(mesh);
      collidables.push(mesh);
      disposables.push(geo);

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
        const wgeo = new BufferGeometry();
        wgeo.setAttribute('position', new BufferAttribute(wpos, 3));
        wgeo.setAttribute('color', new BufferAttribute(wcol, 3));
        wgeo.setIndex(waterIndex);
        wgeo.computeVertexNormals();
        wgeo.computeBoundingSphere();
        const water = new Mesh(wgeo, waterMat);
        water.name = 'water';
        water.renderOrder = 1;
        root.add(water);
        disposables.push(wgeo);
      }
    }
  }

  if (world.logs.length) {
    const logGeo = new CylinderGeometry(1, 1, 1, 7);
    const bark = barkMaps();
    const logMat = new MeshStandardMaterial({
      color: '#5a4636',
      map: bark.map,
      normalMap: bark.normalMap,
      roughness: 0.95,
    });
    disposables.push(logGeo, logMat);
    const logs = new InstancedMesh(logGeo, logMat, world.logs.length);
    logs.name = 'deadfall';
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();
    const s = new Vector3();
    const s2 = Math.SQRT1_2;
    world.logs.forEach((log, i) => {
      // Same orientation as the sim's capsule: the cylinder's Y axis along (cos yaw, 0, sin yaw).
      q.set(Math.sin(log.yaw) * s2, 0, -Math.cos(log.yaw) * s2, s2);
      m.compose(p.set(log.x, log.y, log.z), q, s.set(log.radius, log.length, log.radius));
      logs.setMatrixAt(i, m);
    });
    logs.computeBoundingSphere();
    root.add(logs);
    collidables.push(logs);
  }

  return {
    root,
    collidables,
    queries,
    heightAt: (x, z) => queries.heightAt(x, z),
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
