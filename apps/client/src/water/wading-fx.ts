/**
 * What the water shows around players in it (#242): expanding rings at every foot plant (bent
 * into the water's own normals by `WaterSurface`), and droplets thrown up on a running step or a
 * landing. Driven by the drawn players' positions and their movement mode from sim state; no game
 * rules. Droplets are tiny lit spheres (they catch the flashlight and the moon), stretched along
 * their velocity, in one instanced draw that draws nothing when none fly.
 */
import type { MovementMode } from '@fch/protocol';
import type { TerrainQueries } from '@fch/worldgen';
import {
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { FEET_IN_WATER_DEPTH } from './active-terrain';
import {
  createWadeTracker,
  isTeleport,
  stepWade,
  type WadeEvent,
  type WadeTracker,
} from './wading';
import { WATER_WADERS, type WaterSurface } from './water-surface';

/** The water under a figure, as last looked up. */
interface WaterUnder {
  known: boolean;
  x: number;
  z: number;
  depth: number;
  surface: number;
  flowX: number;
  flowZ: number;
}

const DRY: WaterUnder = { known: false, x: 0, z: 0, depth: 0, surface: 0, flowX: 0, flowZ: 0 };
/** A figure moves this far before the water under it is looked up again (metres). */
const REQUERY_METRES = 0.2;
/**
 * A figure that moved further than this in one frame (a slow frame on a phone) is followed along
 * its path in steps of at most this many metres, up to `MAX_SUBSTEPS`, so a ford it crossed
 * between two frames still rings and splashes.
 */
const SUBSTEP_METRES = 0.5;
const MAX_SUBSTEPS = 24;

/** Droplets in flight at once. */
export const MAX_DROPLETS = 160;
const GRAVITY = 9.8;
/** The longest first step of a droplet thrown this frame (s). */
const FIRST_STEP = 0.05;

export interface WadingStats {
  rings: number;
  splashes: number;
  droplets: number;
  /** Players standing in water last frame. */
  waders: number;
}

export class WadingFx {
  readonly mesh: InstancedMesh;
  readonly stats: WadingStats = { rings: 0, splashes: 0, droplets: 0, waders: 0 };
  private readonly trackers = new Map<number, WadeTracker & { water: WaterUnder }>();
  private readonly events: WadeEvent[] = [];
  // Droplets, structure of arrays.
  private readonly px = new Float32Array(MAX_DROPLETS);
  private readonly py = new Float32Array(MAX_DROPLETS);
  private readonly pz = new Float32Array(MAX_DROPLETS);
  private readonly vx = new Float32Array(MAX_DROPLETS);
  private readonly vy = new Float32Array(MAX_DROPLETS);
  private readonly vz = new Float32Array(MAX_DROPLETS);
  private readonly size = new Float32Array(MAX_DROPLETS);
  private readonly floor = new Float32Array(MAX_DROPLETS);
  /** Thrown this frame: their first step is short, so a slow frame never lands them unseen. */
  private readonly fresh = new Uint8Array(MAX_DROPLETS);
  private live = 0;
  /** Wading players this frame (their foam collars), as x, z, strength triples. */
  private readonly waders = new Float32Array(WATER_WADERS * 3);
  private waderCount = 0;
  private seed = 0x51f15e;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly dir = new Vector3();

  private readonly water: WaterSurface;
  private readonly terrain: TerrainQueries;

  constructor(water: WaterSurface, terrain: TerrainQueries) {
    this.water = water;
    this.terrain = terrain;
    const geo = new IcosahedronGeometry(1, 1);
    const mat = new MeshStandardMaterial({
      color: '#e4ecee',
      // A little of the sky's light, so drops never read as dark grit at night.
      emissive: '#1d2326',
      roughness: 0.12,
      metalness: 0,
      transparent: true,
      opacity: 0.6,
    });
    mat.name = 'water-droplet';
    this.mesh = new InstancedMesh(geo, mat, MAX_DROPLETS);
    this.mesh.name = 'water-droplets';
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    // Always visible, so the shader warm-up compiles it; with no droplets it draws nothing (an
    // instanced draw of zero instances is skipped).
    this.mesh.count = 0;
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /**
   * One drawn figure this frame: its id, where it stands and how it moves (from sim state).
   * Rings and splashes start here; call `update` once after every figure.
   */
  track(id: number, x: number, z: number, movement: MovementMode, dt: number): void {
    let tr = this.trackers.get(id);
    if (!tr) this.trackers.set(id, (tr = { ...createWadeTracker(), water: { ...DRY } }));
    const x0 = tr.x;
    const z0 = tr.z;
    const moved = tr.placed ? Math.hypot(x - x0, z - z0) : 0;
    const n =
      moved > SUBSTEP_METRES && !isTeleport(moved)
        ? Math.min(MAX_SUBSTEPS, Math.ceil(moved / SUBSTEP_METRES))
        : 1;
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      this.stepAt(tr, x0 + (x - x0) * f, z0 + (z - z0) * f, movement, dt / n);
    }
    const w = tr.water;
    if (
      w.depth > FEET_IN_WATER_DEPTH &&
      movement !== 'AIRBORNE' &&
      this.waderCount < WATER_WADERS
    ) {
      const k = this.waderCount++ * 3;
      this.waders[k] = x;
      this.waders[k + 1] = z;
      this.waders[k + 2] = Math.min(1, 0.45 + w.depth);
    }
  }

  /** Advance a figure's tracker to one point of its path, starting its rings and splashes. */
  private stepAt(
    tr: WadeTracker & { water: WaterUnder },
    x: number,
    z: number,
    movement: MovementMode,
    dt: number,
  ): void {
    // The water under the figure, looked up again only once it has moved a little (the query
    // allocates, and the frame should not).
    const w = tr.water;
    if (!w.known || Math.hypot(x - w.x, z - w.z) > REQUERY_METRES) {
      const at = this.terrain.waterAt(x, z);
      w.known = true;
      w.x = x;
      w.z = z;
      w.depth = at?.depth ?? 0;
      w.surface = at?.surface ?? 0;
      w.flowX = at?.flowX ?? 0;
      w.flowZ = at?.flowZ ?? 0;
    }
    const events = this.events;
    events.length = 0;
    if (!stepWade(tr, x, z, movement, w.depth, FEET_IN_WATER_DEPTH, dt, events)) return;
    // Rings drift with the current (a little slower than it, as the wake trails the legs).
    const fx = w.flowX * 0.8;
    const fz = w.flowZ * 0.8;
    for (let i = 0; i < events.length; i++) {
      const e = events[i]!;
      if (e.kind === 'SPLASH' || e.kind === 'LAND') {
        this.splash(e.x, w.surface, e.z, e.strength, e.kind === 'LAND' ? 44 : 20);
        this.stats.splashes++;
      }
      this.water.addRipple(e.x, e.z, e.strength, fx, fz);
      this.stats.rings++;
    }
  }

  /** A figure has gone. */
  forget(id: number): void {
    this.trackers.delete(id);
  }

  private splash(x: number, y: number, z: number, strength: number, count: number): void {
    for (let i = 0; i < count; i++) {
      // Reuse the oldest slot when full (droplets are short-lived).
      const k = this.live < MAX_DROPLETS ? this.live++ : Math.floor(this.rand() * MAX_DROPLETS);
      const a = this.rand() * Math.PI * 2;
      const out = (0.35 + this.rand() * 0.9) * strength;
      this.px[k] = x + Math.cos(a) * 0.08;
      this.pz[k] = z + Math.sin(a) * 0.08;
      this.py[k] = y + 0.02;
      this.vx[k] = Math.cos(a) * out;
      this.vz[k] = Math.sin(a) * out;
      this.vy[k] = (1.3 + this.rand() * 1.9) * Math.sqrt(strength);
      // Mostly small drops, a few big ones.
      this.size[k] = 0.006 + this.rand() ** 3 * 0.016;
      this.floor[k] = y;
      this.fresh[k] = 1;
    }
  }

  /** Advance the droplets, write their matrices and hand the waders to the water. */
  update(dt: number): void {
    for (let i = 0; i < WATER_WADERS; i++) {
      const k = i * 3;
      if (i < this.waderCount)
        this.water.setWader(i, this.waders[k]!, this.waders[k + 1]!, this.waders[k + 2]!);
      else this.water.setWader(i, 0, 0, 0);
    }
    this.stats.waders = this.waderCount;
    this.waderCount = 0;
    let n = 0;
    const firstStep = Math.min(dt, FIRST_STEP);
    for (let i = 0; i < this.live; i++) {
      const step = this.fresh[i] ? firstStep * this.rand() : dt;
      this.fresh[i] = 0;
      this.vy[i] = this.vy[i]! - GRAVITY * step;
      this.px[i] = this.px[i]! + this.vx[i]! * step;
      this.py[i] = this.py[i]! + this.vy[i]! * step;
      this.pz[i] = this.pz[i]! + this.vz[i]! * step;
      if (this.py[i]! < this.floor[i]! && this.vy[i]! < 0) continue; // back in the water
      // Compact the survivors to the front.
      if (n !== i) {
        this.px[n] = this.px[i]!;
        this.py[n] = this.py[i]!;
        this.pz[n] = this.pz[i]!;
        this.vx[n] = this.vx[i]!;
        this.vy[n] = this.vy[i]!;
        this.vz[n] = this.vz[i]!;
        this.size[n] = this.size[i]!;
        this.floor[n] = this.floor[i]!;
      }
      n++;
    }
    this.live = n;
    for (let i = 0; i < n; i++) {
      const speed = Math.hypot(this.vx[i]!, this.vy[i]!, this.vz[i]!);
      this.dir.set(this.vx[i]!, this.vy[i]!, this.vz[i]!).divideScalar(speed || 1);
      this.q.setFromUnitVectors(this.up, speed > 0 ? this.dir : this.up);
      const r = this.size[i]!;
      // Stretched along the motion, as the eye blurs a fast drop.
      this.s.set(r, r * (1 + Math.min(2, speed * 0.6)), r);
      this.m.compose(this.p.set(this.px[i]!, this.py[i]!, this.pz[i]!), this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = n;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = true;
    this.stats.droplets = n;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshStandardMaterial).dispose();
    this.mesh.dispose();
  }
}
