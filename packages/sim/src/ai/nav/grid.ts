import type { FootprintIndex } from './obstacles';

/** A cell nothing walks through (an obstacle, or ground too steep). */
export const SOLID = 255;
/** Water depth is stored in steps of this many metres (0–254 steps). */
export const DEPTH_STEP = 0.05;

/** What the ground is like beyond the colliders: water and slope (worldgen queries). */
export interface GroundQueries {
  waterDepthAt(x: number, z: number): number;
  /** Rise over run. */
  slopeAt(x: number, z: number): number;
  isInBounds(x: number, z: number): boolean;
}

export interface NavGridOptions {
  obstacles: FootprintIndex;
  ground: GroundQueries | null;
  cell: number;
  chunkCells: number;
  clearance: number;
  maxSlope: number;
}

/**
 * The walkable ground, as a grid built lazily in square chunks (#44): a chunk is filled the first
 * time an enemy asks about a cell in it, so only the forest around enemies is ever built. Each
 * cell holds `SOLID`, or the water depth there in `DEPTH_STEP`s (0 on dry ground); who may walk a
 * cell depends on how deep they wade, so one grid serves every enemy.
 */
export class NavGrid {
  readonly cell: number;
  private readonly chunks = new Map<number, Uint8Array>();
  private readonly n: number;
  private readonly o: NavGridOptions;

  constructor(o: NavGridOptions) {
    this.o = o;
    this.cell = o.cell;
    this.n = o.chunkCells;
  }

  /** Chunks built so far (tests, cost reports). */
  get builtChunks(): number {
    return this.chunks.size;
  }

  /** Whether the chunk holding world point (x, z) is built (tests, cost reports). */
  builtAt(x: number, z: number): boolean {
    const { cx, cz } = this.cellOf(x, z);
    return this.chunks.has(this.keyOf(Math.floor(cx / this.n), Math.floor(cz / this.n)));
  }

  /**
   * Build every chunk that reaches within `radius` metres of (x, z), one per `next()`, nearest
   * first, and return how many it built (#377). Chunks already built are skipped. A chunk is a
   * pure function of the world, so one built here is exactly the one `value` would build lazily;
   * the grid stays lazy beyond. Loading drives it, so the first enemies' tick builds none.
   */
  *buildAround(x: number, z: number, radius: number): Generator<void, number, undefined> {
    const size = this.n * this.cell;
    const k0x = Math.floor((x - radius) / size);
    const k1x = Math.floor((x + radius) / size);
    const k0z = Math.floor((z - radius) / size);
    const k1z = Math.floor((z + radius) / size);
    const todo: { kx: number; kz: number; d: number }[] = [];
    for (let kz = k0z; kz <= k1z; kz++) {
      for (let kx = k0x; kx <= k1x; kx++) {
        // The chunk's nearest point to (x, z).
        const nx = Math.max(kx * size, Math.min(x, (kx + 1) * size));
        const nz = Math.max(kz * size, Math.min(z, (kz + 1) * size));
        const d = Math.hypot(nx - x, nz - z);
        if (d <= radius) todo.push({ kx, kz, d });
      }
    }
    todo.sort((a, b) => a.d - b.d || a.kz - b.kz || a.kx - b.kx);
    let built = 0;
    for (const { kx, kz } of todo) {
      const key = this.keyOf(kx, kz);
      if (this.chunks.has(key)) continue;
      this.chunks.set(key, this.build(kx, kz));
      built++;
      yield;
    }
    return built;
  }

  /** The cell holding world point (x, z). */
  cellOf(x: number, z: number): { cx: number; cz: number } {
    return { cx: Math.floor(x / this.cell), cz: Math.floor(z / this.cell) };
  }

  /** The centre of cell (cx, cz), world metres. */
  centre(cx: number, cz: number): { x: number; z: number } {
    return { x: (cx + 0.5) * this.cell, z: (cz + 0.5) * this.cell };
  }

  /** The cell's value: `SOLID`, or water depth in `DEPTH_STEP`s. */
  value(cx: number, cz: number): number {
    const n = this.n;
    const kx = Math.floor(cx / n);
    const kz = Math.floor(cz / n);
    const key = this.keyOf(kx, kz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = this.build(kx, kz);
      this.chunks.set(key, chunk);
    }
    return chunk[(cz - kz * n) * n + (cx - kx * n)] as number;
  }

  /** Whether an enemy wading at most `maxDepth` metres may stand in cell (cx, cz). */
  walkable(cx: number, cz: number, maxDepth: number): boolean {
    const v = this.value(cx, cz);
    return v !== SOLID && v * DEPTH_STEP <= maxDepth + 1e-9;
  }

  /** `walkable` at a world point. */
  walkableAt(x: number, z: number, maxDepth: number): boolean {
    const { cx, cz } = this.cellOf(x, z);
    return this.walkable(cx, cz, maxDepth);
  }

  /**
   * Whether a straight walk from (ax, az) to (bx, bz) stays on walkable cells: every cell the
   * segment touches (a supercover walk, so it cannot slip between two diagonal obstacles).
   */
  lineClear(ax: number, az: number, bx: number, bz: number, maxDepth: number): boolean {
    const c = this.cell;
    let cx = Math.floor(ax / c);
    let cz = Math.floor(az / c);
    const ex = Math.floor(bx / c);
    const ez = Math.floor(bz / c);
    const dx = bx - ax;
    const dz = bz - az;
    const sx = dx > 0 ? 1 : -1;
    const sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(c / dx) : Infinity;
    const tdz = dz !== 0 ? Math.abs(c / dz) : Infinity;
    let tx = dx !== 0 ? ((sx > 0 ? (cx + 1) * c : cx * c) - ax) / dx : Infinity;
    let tz = dz !== 0 ? ((sz > 0 ? (cz + 1) * c : cz * c) - az) / dz : Infinity;
    // At most this many steps: the cells between the two ends.
    for (let i = Math.abs(ex - cx) + Math.abs(ez - cz) + 1; i > 0; i--) {
      if (!this.walkable(cx, cz, maxDepth)) return false;
      if (cx === ex && cz === ez) return true;
      if (tx < tz) {
        cx += sx;
        tx += tdx;
      } else {
        cz += sz;
        tz += tdz;
      }
    }
    return true;
  }

  private keyOf(kx: number, kz: number): number {
    return (kx + 32768) * 65536 + (kz + 32768);
  }

  private build(kx: number, kz: number): Uint8Array {
    const { obstacles, ground, clearance, maxSlope } = this.o;
    const n = this.n;
    const out = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = (kx * n + i + 0.5) * this.cell;
        const z = (kz * n + j + 0.5) * this.cell;
        let v = 0;
        if (obstacles.blocked(x, z, clearance)) v = SOLID;
        else if (ground) {
          if (!ground.isInBounds(x, z) || ground.slopeAt(x, z) > maxSlope) v = SOLID;
          else v = Math.min(SOLID - 1, Math.round(ground.waterDepthAt(x, z) / DEPTH_STEP));
        }
        out[j * n + i] = v;
      }
    }
    return out;
  }
}
